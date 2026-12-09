import json
import os
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from memory_anki.core.config import DEFAULTS
from memory_anki.core.local_config import save_local_app_home
from memory_anki.core.runtime import build_runtime_health, build_runtime_info
from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.session.public import notify_client_preferences_updated
from memory_anki.modules.settings.application.ai_settings import KEY_PREFIX as AI_KEY_PREFIX
from memory_anki.modules.settings.application.ai_settings import (
    AiSettingsError,
    list_provider_models,
    public_ai_settings,
    test_ai_connection,
    update_ai_settings,
)
from memory_anki.modules.settings.application.exam_settings import (
    get_exam_settings,
    save_exam_settings,
)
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
    # Small device-independent settings bundled by the web client
    # (apps/web/src/shared/preferences/personalPrefs.ts).
    "personal_prefs",
}

CLIENT_PREFERENCE_KEY_PREFIX = "client_preferences."
_SETTINGS_EXCLUDED_PREFIXES = (
    "api_mutation.",
    CLIENT_PREFERENCE_KEY_PREFIX,
    # 唯一的 AI 设置（含密钥）只走 /settings/ai，不能从通用设置接口读出来。
    AI_KEY_PREFIX,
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


@router.get("/settings/ai")
def api_ai_settings(s: Session = Depends(session_dep)):
    return public_ai_settings(s)


@router.put("/settings/ai")
def api_ai_settings_update(data: dict, s: Session = Depends(session_dep)):
    try:
        return update_ai_settings(s, data if isinstance(data, dict) else {})
    except AiSettingsError as exc:
        s.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/settings/ai/test")
def api_ai_settings_test(data: dict | None = Body(default=None), s: Session = Depends(session_dep)):
    """Test the default route, or one provider+key (incl. unsaved edits) when a body is given."""
    return test_ai_connection(s, data if isinstance(data, dict) else None)


@router.post("/settings/ai/models")
def api_ai_settings_models(data: dict = Body(default_factory=dict), s: Session = Depends(session_dep)):
    try:
        return list_provider_models(s, data if isinstance(data, dict) else {})
    except AiSettingsError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/settings/ai/logs")
def api_ai_call_logs(
    limit: int = Query(default=200, ge=1, le=500),
    scene: str = Query(default="", max_length=20),
    failed_only: bool = Query(default=False),
):
    from memory_anki.modules.settings.infrastructure import ai_call_log

    return ai_call_log.read(limit=limit, scene=scene, failed_only=failed_only)


@router.delete("/settings/ai/logs")
def api_ai_call_logs_clear():
    from memory_anki.modules.settings.infrastructure import ai_call_log

    return {"deleted": ai_call_log.clear()}


@router.get("/exam/settings")
def api_get_exam_settings(s: Session = Depends(session_dep)) -> dict[str, Any]:
    return get_exam_settings(s)


@router.put("/exam/settings")
def api_save_exam_settings(data: dict[str, Any], s: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return save_exam_settings(s, data if isinstance(data, dict) else {})
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
