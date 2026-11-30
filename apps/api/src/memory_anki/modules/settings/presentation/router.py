import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from memory_anki.core.config import DEFAULTS
from memory_anki.core.local_config import save_local_app_home
from memory_anki.core.runtime import build_runtime_health, build_runtime_info
from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.infrastructure.llm.external_ai_call_logs import (
    get_external_ai_call_log,
    list_external_ai_call_logs,
    resolve_external_ai_call_log_artifact,
)
from memory_anki.modules.session.public import notify_client_preferences_updated
from memory_anki.modules.settings.application.ai_model_registry import (
    AiModelRegistryError,
    delete_ai_model_catalog_item,
    get_ai_model_impact,
    list_model_scenarios,
    save_ai_model_settings,
    test_model_connection,
    test_provider_connection,
    upsert_ai_model_catalog_item,
)
from memory_anki.modules.settings.application.ai_model_registry_catalog import (
    normalize_provider_key,
)
from memory_anki.modules.settings.application.ai_prompt_composition import (
    activate_block_version,
    activate_scene_version,
    compile_prompt,
    list_block_versions,
    list_prompt_blocks,
    list_scene_defaults,
    list_scene_versions,
    save_prompt_block,
    save_scene_default,
)
from memory_anki.modules.settings.application.ai_prompts import AiPromptValidationError
from memory_anki.modules.settings.application.ai_quality import build_ai_quality_summary
from memory_anki.modules.settings.application.metrics_service import build_metrics
from memory_anki.modules.settings.presentation.response_models import (
    RuntimeHealthResponse,
    RuntimeInfoResponse,
    SettingsResponse,
)
from memory_anki.platform.application import UnitOfWork
from memory_anki.platform.persistence import SqlAlchemyUnitOfWork

router = APIRouter(tags=["settings"])

FSRS_SETTINGS_KEYS = {
    "desired_retention",
    "maximum_interval",
    "learning_steps",
    "relearning_steps",
    "enable_fuzzing",
    "daily_new_limit",
}

CLIENT_PREFERENCE_GROUPS = {
    "freestyle_wrong_priority",
    "freestyle_quiz_rating_settings",
    "freestyle_quiz_batch_scope",
    "memory_anki_shortcuts",
    "review_feedback_settings",
    "english_practice_settings",
    "break_guard_config",
    "dashboard_duration_filter",
    "study_goals",
    "palace_list_view_settings",
    "palace_shelf_view_settings",
    "freestyle_feed_config",
    "freestyle_display_settings",
    "mark_color_labels",
    "flip_card_reveal_config",
    "quiz_answer_mode",
    "quiz_font_scale",
    "quiz_shortcuts",
    "window_layouts",
    "growth_state",
    "english_cloze_marks",
    "ai_remediation_prefs",
    "attack_pack_config",
    "theme_preference",
    "english_dictation_masks",
}

CLIENT_PREFERENCE_KEY_PREFIX = "client_preferences."
_SETTINGS_EXCLUDED_PREFIXES = (
    "api_mutation.",
    CLIENT_PREFERENCE_KEY_PREFIX,
    "ai_provider_private.",
    "ai_model_private.",
)


def _prefix_upper_bound(prefix: str) -> str:
    return prefix[:-1] + chr(ord(prefix[-1]) + 1)


def _key_ranges_outside_excluded_prefixes() -> list[tuple[str | None, str | None]]:
    """Half-open ``[lower, upper)`` key ranges that skip the excluded prefixes.

    ``NOT LIKE 'prefix%'`` and a single OR of ranges both make SQLite scan every
    row, including the tens of thousands of idempotency receipts. One query per
    range gets an index SEARCH that never touches the receipt rows.
    """
    bounds = sorted(_SETTINGS_EXCLUDED_PREFIXES)
    ranges: list[tuple[str | None, str | None]] = [(None, bounds[0])]
    for lower, upper in zip(bounds, bounds[1:], strict=False):
        ranges.append((_prefix_upper_bound(lower), upper))
    ranges.append((_prefix_upper_bound(bounds[-1]), None))
    return ranges


def _range_query(session: Session, lower: str | None, upper: str | None):
    query = session.query(Config.key, Config.value)
    if lower is not None:
        query = query.filter(Config.key >= lower)
    if upper is not None:
        query = query.filter(Config.key < upper)
    return query


def read_settings(session: Session) -> dict:
    result = dict(DEFAULTS)
    for lower, upper in _key_ranges_outside_excluded_prefixes():
        for key, value in _range_query(session, lower, upper).all():
            result[key] = value
    return result


def write_settings(
    data: dict, session: Session, *, uow: UnitOfWork
) -> dict:
    before_settings = read_settings(session)

    keys = [key for key in data if key in DEFAULTS]
    existing_by_key: dict[str, Config] = {}
    if keys:
        existing_by_key = {
            row.key: row
            for row in session.query(Config).filter(Config.key.in_(keys)).all()
        }
    for key in keys:
        next_value = str(data[key])
        row = existing_by_key.get(key)
        if row is not None:
            row.value = next_value
            row.updated_at = utc_now_naive()
        else:
            session.add(Config(key=key, value=next_value))
    next_settings = read_settings(session)
    # FSRS settings apply to future ratings immediately; no legacy stage rebuild.
    del before_settings

    uow.commit()
    return next_settings


def _client_preference_key(group: str) -> str:
    return f"{CLIENT_PREFERENCE_KEY_PREFIX}{group}"


def read_client_preferences(session: Session) -> dict:
    result: dict[str, object | None] = {}
    keys = [_client_preference_key(group) for group in CLIENT_PREFERENCE_GROUPS]
    rows_by_key = {
        row.key: row
        for row in session.query(Config).filter(Config.key.in_(keys)).all()
    }
    for group in CLIENT_PREFERENCE_GROUPS:
        row = rows_by_key.get(_client_preference_key(group))
        if not row or not row.value:
            result[group] = None
            continue
        try:
            result[group] = json.loads(row.value)
        except Exception:
            result[group] = None
    return result


def write_client_preferences(data: dict, session: Session) -> dict:
    """Merge the supplied preference groups and persist them in one transaction.

    The lookup is wrapped in ``no_autoflush``, which here is a correctness *and* a
    locking fix (docs/incidents/0001):

    * Locking: each loop iteration stages a ``Config`` row when the key is new. A
      bare query on the next iteration autoflushes that staged row, so the SQLite
      write transaction opens inside the loop instead of at the commit. SQLite
      permits one writer, so the whole read-modify-write then blocks every other
      write for ``busy_timeout``. This function alone accounts for 46
      ``Query-invoked autoflush`` entries in the 2026-10-07 log.
    * Correctness: the question "does this key already exist?" is about *committed*
      state. Flushing the row this same call just staged would make the second
      iteration see its own pending insert, and the branch that updates an existing
      row would then be taken for a key that does not exist yet.
    """
    next_preferences = read_client_preferences(session)
    with session.no_autoflush:
        for group in CLIENT_PREFERENCE_GROUPS:
            if group not in data:
                continue
            value = data.get(group)
            payload = "" if value is None else json.dumps(value, ensure_ascii=False)
            row = session.query(Config).filter_by(key=_client_preference_key(group)).first()
            if row:
                row.value = payload
                row.updated_at = utc_now_naive()
            else:
                session.add(Config(key=_client_preference_key(group), value=payload))
            next_preferences[group] = value
    session.commit()
    notify_client_preferences_updated(next_preferences)
    return next_preferences


@router.get("/settings", response_model=SettingsResponse)
def api_settings(s: Session = Depends(session_dep)):
    return read_settings(s)


@router.put("/settings", response_model=SettingsResponse)
def api_settings_update(data: dict, s: Session = Depends(session_dep)):
    return write_settings(data, s, uow=SqlAlchemyUnitOfWork(s))


@router.get("/settings/review", response_model=SettingsResponse)
def api_review_settings(s: Session = Depends(session_dep)):
    return read_settings(s)


@router.put("/settings/review", response_model=SettingsResponse)
def api_review_settings_update(data: dict, s: Session = Depends(session_dep)):
    return write_settings(data, s, uow=SqlAlchemyUnitOfWork(s))


@router.get("/runtime-info", response_model=RuntimeInfoResponse)
def api_runtime_info():
    return build_runtime_info()


@router.put("/runtime-config")
def api_runtime_config_update(data: dict[str, Any]):
    raw_home = str(data.get("local_app_home") or "").strip()
    config = save_local_app_home(raw_home)
    return {"local_app_home": str(config.local_app_home), "restart_required": True}


@router.get("/runtime-health", response_model=RuntimeHealthResponse)
def api_runtime_health():
    return build_runtime_health(
        startup_mode=str(os.environ.get("MEMORY_ANKI_STARTUP_MODE") or "serve"),
    )


@router.get("/metrics")
def api_metrics(s: Session = Depends(session_dep)):
    return build_metrics(s)


@router.get("/profile/client-preferences")
def api_get_client_preferences(s: Session = Depends(session_dep)):
    return {"items": read_client_preferences(s)}


@router.put("/profile/client-preferences")
def api_update_client_preferences(data: dict, s: Session = Depends(session_dep)):
    return {"items": write_client_preferences(data if isinstance(data, dict) else {}, s)}


@router.get("/settings/ai-prompt-blocks")
def api_ai_prompt_blocks(s: Session = Depends(session_dep)):
    return {"items": list_prompt_blocks(s)}


@router.put("/settings/ai-prompt-blocks/{block_key}")
def api_ai_prompt_block_update(block_key: str, data: dict, s: Session = Depends(session_dep)):
    try:
        return save_prompt_block(s, block_key, data)
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/settings/ai-prompt-blocks/{block_key}/versions")
def api_ai_prompt_block_versions(block_key: str, s: Session = Depends(session_dep)):
    try:
        return {"items": list_block_versions(s, block_key)}
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/settings/ai-prompt-blocks/{block_key}/versions/{version_id}/activate")
def api_ai_prompt_block_version_activate(
    block_key: str,
    version_id: str,
    s: Session = Depends(session_dep),
):
    try:
        return activate_block_version(s, block_key, version_id)
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/settings/ai-prompt-scenes")
def api_ai_prompt_scenes(s: Session = Depends(session_dep)):
    return {"items": list_scene_defaults(s)}


@router.put("/settings/ai-prompt-scenes/{scene_key}/default")
def api_ai_prompt_scene_default_update(
    scene_key: str,
    data: dict,
    s: Session = Depends(session_dep),
):
    try:
        return save_scene_default(s, scene_key, data)
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/settings/ai-prompt-scenes/{scene_key}/versions")
def api_ai_prompt_scene_versions(scene_key: str, s: Session = Depends(session_dep)):
    try:
        return {"items": list_scene_versions(s, scene_key)}
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/settings/ai-prompt-scenes/{scene_key}/versions/{version_id}/activate")
def api_ai_prompt_scene_version_activate(
    scene_key: str,
    version_id: str,
    s: Session = Depends(session_dep),
):
    try:
        return activate_scene_version(s, scene_key, version_id)
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/settings/ai-prompt-compose/preview")
def api_ai_prompt_compose_preview(data: dict, s: Session = Depends(session_dep)):
    try:
        scene_key = str(data.get("scene_key") or "")
        variables = data.get("variables") if isinstance(data.get("variables"), dict) else {}
        selection = data.get("selection") if isinstance(data.get("selection"), dict) else None
        return compile_prompt(scene_key, variables, session=s, selection=selection)
    except AiPromptValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/settings/ai-quality/summary")
def api_ai_quality_summary(
    days: int = 7,
    scene: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    s: Session = Depends(session_dep),
):
    return build_ai_quality_summary(
        s,
        days=days,
        scene=scene,
        provider=provider,
        model=model,
    )


@router.get("/settings/ai-models")
def api_ai_model_scenarios(s: Session = Depends(session_dep)):
    return list_model_scenarios(s)


@router.put("/settings/ai-models")
def api_ai_model_scenarios_update(data: dict, s: Session = Depends(session_dep)):
    scene_updates = data.get("scene_updates") if isinstance(data.get("scene_updates"), dict) else None
    scenario_updates = data.get("scenario_updates") if isinstance(data.get("scenario_updates"), dict) else None
    category_updates = data.get("category_updates") if isinstance(data.get("category_updates"), dict) else None
    provider_updates = data.get("provider_updates") if isinstance(data.get("provider_updates"), dict) else None
    clear_all_api_keys = data.get("clear_all_api_keys") is True
    if (
        scene_updates is None
        and scenario_updates is None
        and category_updates is None
        and provider_updates is None
        and not clear_all_api_keys
    ):
        legacy_updates = data.get("updates") if isinstance(data.get("updates"), dict) else data
        normalized_legacy_updates: dict[str, dict[str, Any]] = {}
        for key, value in dict(legacy_updates or {}).items():
            scenario_key = str(key)
            if isinstance(value, dict):
                normalized_legacy_updates[scenario_key] = value
            else:
                normalized_legacy_updates[scenario_key] = {"default_model": str(value)}
        scene_updates = normalized_legacy_updates
    try:
        return save_ai_model_settings(
            s,
            scene_updates=scene_updates or scenario_updates,
            category_updates=category_updates,
            provider_updates=provider_updates,
            clear_all_api_keys=clear_all_api_keys,
        )
    except AiModelRegistryError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc), "code": exc.code}) from exc


@router.post("/settings/ai-models/models")
def api_ai_model_catalog_upsert(data: dict, s: Session = Depends(session_dep)):
    try:
        return upsert_ai_model_catalog_item(s, data if isinstance(data, dict) else {})
    except AiModelRegistryError as exc:
        raise HTTPException(
            status_code=400,
            detail={"message": str(exc), "code": exc.code, **(exc.details or {})},
        ) from exc


@router.get("/settings/ai-models/models/{model_key}/impact")
def api_ai_model_catalog_impact(model_key: str, s: Session = Depends(session_dep)):
    return get_ai_model_impact(s, model_key)


@router.post("/settings/ai-models/models/{model_key}/test")
def api_ai_model_catalog_test(model_key: str, s: Session = Depends(session_dep)):
    try:
        return test_model_connection(s, model_key)
    except AiModelRegistryError as exc:
        raise HTTPException(
            status_code=400,
            detail={"message": str(exc), "code": exc.code, **(exc.details or {})},
        ) from exc


@router.post("/settings/ai-models/providers/{provider_key}/models/discover")
def api_ai_provider_models_discover(provider_key: str, s: Session = Depends(session_dep)):
    from memory_anki.modules.settings.application.ai_custom_providers import (
        discover_provider_models,
    )

    try:
        return {"items": discover_provider_models(s, provider_key)}
    except AiModelRegistryError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc), "code": exc.code}) from exc


@router.post("/settings/ai-models/providers/{provider_key}/test")
def api_ai_provider_test(provider_key: str, data: dict | None = None, s: Session = Depends(session_dep)):
    normalized_provider = normalize_provider_key(provider_key)
    if normalized_provider is None:
        raise HTTPException(status_code=400, detail={"message": "Provider 无效。", "code": "provider_invalid"})
    model_key = None
    if isinstance(data, dict):
        model_key = data.get("model_key")
    try:
        return test_provider_connection(s, normalized_provider, model_key=model_key)
    except AiModelRegistryError as exc:
        raise HTTPException(
            status_code=400,
            detail={"message": str(exc), "code": exc.code, **(exc.details or {})},
        ) from exc


@router.delete("/settings/ai-models/models/{model_key}")
def api_ai_model_catalog_delete(model_key: str, s: Session = Depends(session_dep)):
    try:
        return delete_ai_model_catalog_item(s, model_key)
    except AiModelRegistryError as exc:
        raise HTTPException(
            status_code=400,
            detail={"message": str(exc), "code": exc.code, **(exc.details or {})},
        ) from exc


@router.get("/ai-call-logs")
def api_list_ai_call_logs(
    job_id: str | None = None,
    palace_id: int | None = None,
    provider: str | None = None,
    model: str | None = None,
    feature: str | None = None,
    status: str | None = None,
    limit: int = 50,
    s: Session = Depends(session_dep),
):
    return {
        "items": list_external_ai_call_logs(
            s,
            job_id=job_id,
            palace_id=palace_id,
            provider=provider,
            model=model,
            feature=feature,
            status=status,
            limit=limit,
        )
    }


@router.get("/ai-call-logs/{log_id}")
def api_get_ai_call_log(log_id: str, s: Session = Depends(session_dep)):
    payload = get_external_ai_call_log(s, log_id)
    if not payload:
        raise HTTPException(status_code=404, detail="AI 调用日志不存在。")
    return payload


@router.get("/ai-call-logs/{log_id}/artifacts/{artifact_name}")
def api_get_ai_call_log_artifact(log_id: str, artifact_name: str):
    if Path(artifact_name).name != artifact_name:
        raise HTTPException(status_code=400, detail="工件名无效。")
    resolved = resolve_external_ai_call_log_artifact(log_id, artifact_name)
    if not resolved:
        raise HTTPException(status_code=404, detail="AI 调用日志工件不存在。")
    path, mime_type = resolved
    return FileResponse(path, media_type=mime_type, filename=path.name)
