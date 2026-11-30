from __future__ import annotations

import time
from typing import Any, cast

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.misc import AiModelCatalog, Config
from memory_anki.infrastructure.llm import call_gemini_text
from memory_anki.infrastructure.llm.openai_compatible import (
    OpenAICompatibleChatConfig,
    OpenAICompatibleError,
    call_chat_completion_text,
)

from .ai_custom_providers import (
    config_key as custom_config_key,
)
from .ai_custom_providers import (
    custom_providers,
    model_api_id,
    provider_protocol,
    save_custom_provider,
    write_value,
)
from .ai_model_registry_catalog import (
    CATEGORY_BY_KEY,
    CONFIGURABLE_PROVIDER_KEYS,
    MODEL_TYPE_LABELS,
    PROVIDER_API_KEY_CONFIG_KEYS,
    PROVIDER_BASE_URL_CONFIG_KEYS,
    PROVIDER_LABELS,
    SCENES,
    category_model_config_key,
    category_thinking_config_key,
    ensure_ai_model_catalog_seed,
    normalize_model_name,
    normalize_provider_key,
)
from .ai_model_registry_contracts import AiModelRegistryError, AiModelType, AiProviderKey
from .ai_model_registry_insights import (
    _aggregate_provider_insights_by_config_scope as _aggregate_provider_insights_by_config_scope,
)
from .ai_model_registry_insights import (
    _load_ai_log_insights as _load_ai_log_insights,
)
from .ai_model_registry_runtime import (
    normalize_bool,
    resolve_provider_model_id,
    resolve_provider_setting,
    resolve_provider_setting_source,
    serialize_model_row,
)
from .ai_model_registry_scenarios import (
    _query_category_candidate_rows as _query_category_candidate_rows,
)
from .ai_model_registry_scenarios import (
    _query_scene_candidate_rows as _query_scene_candidate_rows,
)
from .ai_model_registry_scenarios import (
    get_ai_model_impact as get_ai_model_impact,
)
from .ai_model_registry_scenarios import (
    list_model_scenarios as list_model_scenarios,
)
from .ai_model_registry_scenarios import (
    list_provider_settings as list_provider_settings,
)

__all__ = [
    "_aggregate_provider_insights_by_config_scope",
    "_load_ai_log_insights",
    "_pick_provider_test_model",
    "_query_category_candidate_rows",
    "_query_scene_candidate_rows",
    "_upsert_config_value",
    "delete_ai_model_catalog_item",
    "get_ai_model_impact",
    "list_model_scenarios",
    "list_provider_settings",
    "save_ai_model_settings",
    "test_model_connection",
    "test_provider_connection",
    "upsert_ai_model_catalog_item",
]


def save_ai_model_settings(
    session: Session,
    *,
    scene_updates: dict[str, Any] | None = None,
    category_updates: dict[str, Any] | None = None,
    provider_updates: dict[str, Any] | None = None,
    clear_all_api_keys: bool = False,
) -> dict[str, Any]:
    if clear_all_api_keys:
        for custom_provider in custom_providers(session):
            _upsert_config_value(session, custom_config_key(custom_provider, "api_key"), "")
        api_key_config_keys = dict.fromkeys(
            PROVIDER_API_KEY_CONFIG_KEYS[provider] for provider in CONFIGURABLE_PROVIDER_KEYS
        )
        for config_key in api_key_config_keys:
            _upsert_config_value(session, config_key, "")
        _upsert_config_value(session, "mindmap_ai_split_api_key", "")

    for category_key, payload in dict(category_updates or {}).items():
        normalized_category = str(category_key or "").strip().lower()
        if normalized_category not in CATEGORY_BY_KEY or not isinstance(payload, dict):
            continue
        typed_category = cast(AiModelType, normalized_category)
        model_name = normalize_model_name(payload.get("default_model"))
        if model_name:
            row = session.query(AiModelCatalog).filter_by(key=model_name).first()
            if row and provider_protocol(session, row.provider) == "gemini":
                raise AiModelRegistryError("Gemini 原生模型只能单独绑定到错题自动补漏场景。")
            _upsert_config_value(session, category_model_config_key(typed_category), model_name)
            _upsert_config_value(
                session,
                category_thinking_config_key(typed_category),
                "true" if normalize_bool(payload.get("default_thinking_enabled")) else "false",
            )
            if normalize_bool(payload.get("apply_to_scenes"), default=True):
                for scene in SCENES:
                    if scene.category_key != typed_category:
                        continue
                    _upsert_config_value(session, scene.config_key, model_name)
                    _upsert_config_value(
                        session,
                        scene.thinking_config_key,
                        "true"
                        if normalize_bool(payload.get("default_thinking_enabled"))
                        else "false",
                    )

    for scene_key, payload in dict(scene_updates or {}).items():
        selected_scene = next(
            (item for item in SCENES if item.key == str(scene_key or "").strip()), None
        )
        if selected_scene is None or not isinstance(payload, dict):
            continue
        model_name = normalize_model_name(
            payload.get("default_model") or payload.get("current_model")
        )
        if model_name:
            row = session.query(AiModelCatalog).filter_by(key=model_name).first()
            if (
                row
                and provider_protocol(session, row.provider) == "gemini"
                and not selected_scene.allow_gemini
            ):
                raise AiModelRegistryError("此场景尚不支持 Gemini 原生协议。")
            _upsert_config_value(session, selected_scene.config_key, model_name)
        if "default_thinking_enabled" in payload or "current_thinking_enabled" in payload:
            raw_thinking = (
                payload.get("default_thinking_enabled")
                if "default_thinking_enabled" in payload
                else payload.get("current_thinking_enabled")
            )
            _upsert_config_value(
                session,
                selected_scene.thinking_config_key,
                "true" if normalize_bool(raw_thinking) else "false",
            )
        if "reasoning_effort" in payload:
            raw_effort = str(payload.get("reasoning_effort") or "default").strip().lower()
            if raw_effort not in {"default", "low", "medium", "high"}:
                raise AiModelRegistryError("不支持的思考强度。")
            _upsert_config_value(
                session,
                f"{selected_scene.config_key}_reasoning_effort",
                raw_effort,
            )

    for provider_key, payload in dict(provider_updates or {}).items():
        normalized_provider = normalize_provider_key(provider_key)
        if normalized_provider is None or not isinstance(payload, dict):
            continue
        if normalized_provider.startswith("custom_"):
            save_custom_provider(session, normalized_provider, payload)
            continue
        if "api_key" in payload:
            _upsert_config_value(
                session,
                PROVIDER_API_KEY_CONFIG_KEYS[normalized_provider],
                str(payload.get("api_key") or "").strip(),
            )
        if "base_url" in payload:
            _upsert_config_value(
                session,
                PROVIDER_BASE_URL_CONFIG_KEYS[normalized_provider],
                str(payload.get("base_url") or "").strip(),
            )
    session.commit()
    return list_model_scenarios(session)


def _pick_provider_test_model(
    session: Session,
    provider: AiProviderKey,
    *,
    model_key: str | None = None,
) -> dict[str, Any]:
    ensure_ai_model_catalog_seed(session)
    normalized_model_key = normalize_model_name(model_key)
    if normalized_model_key:
        row = session.query(AiModelCatalog).filter_by(key=normalized_model_key).first()
        if row is None:
            raise AiModelRegistryError("要测试的模型不存在。", code="model_not_found")
        return serialize_model_row(row, session)

    ordered_model_types: tuple[AiModelType, ...] = ("llm", "translation", "vl", "asr")
    for model_type in ordered_model_types:
        row = (
            session.query(AiModelCatalog)
            .filter(
                AiModelCatalog.is_active.is_(True),
                AiModelCatalog.provider == provider,
                AiModelCatalog.model_type == model_type,
            )
            .order_by(AiModelCatalog.is_builtin.desc(), AiModelCatalog.display_name.asc())
            .first()
        )
        if row is not None:
            return serialize_model_row(row, session)
    raise AiModelRegistryError("当前 Provider 下没有可用于测试的活跃模型。", code="model_not_found")


def test_provider_connection(
    session: Session,
    provider: AiProviderKey,
    *,
    model_key: str | None = None,
) -> dict[str, Any]:
    candidate = _pick_provider_test_model(session, provider, model_key=model_key)
    protocol = str(candidate.get("protocol") or "openai")
    provider_label = str(candidate.get("provider_label") or PROVIDER_LABELS.get(provider, provider))
    api_key = resolve_provider_setting(session, provider, kind="api_key")
    source = resolve_provider_setting_source(session, provider, kind="api_key")
    base_url = resolve_provider_setting(session, provider, kind="base_url") or str(
        candidate["default_base_url"] or ""
    )
    if not api_key:
        return {
            "ok": False,
            "provider": provider,
            "provider_label": provider_label,
            "model": candidate["key"],
            "latency_ms": 0,
            "error": "未配置对应 Provider 的 API Key。",
            "source": source,
        }
    if protocol == "gemini":
        started = time.perf_counter()
        try:
            call_gemini_text(
                base_url=base_url,
                api_key=api_key,
                model=model_api_id(session, str(candidate["key"])),
                instruction="Reply with OK.",
                prompt="Reply with OK.",
                thinking=False,
                response_mime_type=None,
                timeout=15,
            )
            return {
                "ok": True,
                "provider": provider,
                "provider_label": provider_label,
                "model": candidate["key"],
                "latency_ms": int((time.perf_counter() - started) * 1000),
                "error": None,
                "source": source,
            }
        except Exception as exc:
            return {
                "ok": False,
                "provider": provider,
                "provider_label": provider_label,
                "model": candidate["key"],
                "latency_ms": int((time.perf_counter() - started) * 1000),
                "error": str(exc),
                "source": source,
            }
    config = OpenAICompatibleChatConfig(
        api_key=api_key,
        base_url=base_url,
        model=resolve_provider_model_id(provider, model_api_id(session, str(candidate["key"]))),
        temperature=(0.0 if bool(candidate["supports_temperature"]) else None),
        timeout_seconds=15.0,
    )
    started = time.perf_counter()
    try:
        call_chat_completion_text(
            config=config,
            messages=[{"role": "user", "content": "Reply with OK."}],
            extra_payload={"max_tokens": 8},
        )
        latency_ms = int((time.perf_counter() - started) * 1000)
        suggested_mode = "prompt_only"
        probe_errors: dict[str, str] = {}
        for mode, response_format in (
            (
                "json_schema",
                {
                    "type": "json_schema",
                    "json_schema": {
                        "name": "connection_probe",
                        "strict": True,
                        "schema": {
                            "type": "object",
                            "properties": {"ok": {"type": "boolean"}},
                            "required": ["ok"],
                            "additionalProperties": False,
                        },
                    },
                },
            ),
            ("json_object", {"type": "json_object"}),
        ):
            try:
                call_chat_completion_text(
                    config=config,
                    messages=[{"role": "user", "content": 'Return JSON: {"ok": true}'}],
                    response_format=response_format,
                    extra_payload={"max_tokens": 24},
                )
                suggested_mode = mode
                break
            except OpenAICompatibleError as exc:
                probe_errors[mode] = str(exc)
        return {
            "ok": True,
            "provider": provider,
            "provider_label": PROVIDER_LABELS.get(provider, provider),
            "model": candidate["key"],
            "latency_ms": latency_ms,
            "error": None,
            "source": source,
            "structured_output_probe": {
                "suggested_mode": suggested_mode,
                "current_mode": candidate.get("structured_output_mode", "json_object"),
                "errors": probe_errors,
                "requires_confirmation": suggested_mode != candidate.get("structured_output_mode"),
            },
        }
    except OpenAICompatibleError as exc:
        latency_ms = int((time.perf_counter() - started) * 1000)
        return {
            "ok": False,
            "provider": provider,
            "provider_label": PROVIDER_LABELS.get(provider, provider),
            "model": candidate["key"],
            "latency_ms": latency_ms,
            "error": str(exc),
            "source": source,
        }


def test_model_connection(session: Session, model_key: str) -> dict[str, Any]:
    ensure_ai_model_catalog_seed(session)
    normalized_key = normalize_model_name(model_key)
    row = session.query(AiModelCatalog).filter_by(key=normalized_key).first()
    if row is None:
        raise AiModelRegistryError("要测试的模型不存在。", code="model_not_found")
    provider = normalize_provider_key(row.provider)
    if provider is None or (
        provider.startswith("custom_") and provider not in custom_providers(session)
    ):
        raise AiModelRegistryError("模型 Provider 无效。")
    return test_provider_connection(session, provider, model_key=normalized_key)


def upsert_ai_model_catalog_item(session: Session, payload: dict[str, Any]) -> dict[str, Any]:
    ensure_ai_model_catalog_seed(session)
    model_key = normalize_model_name(payload.get("key"))
    if not model_key:
        raise AiModelRegistryError("模型 key 不能为空。")
    provider = normalize_provider_key(payload.get("provider"))
    if provider is None or (
        provider.startswith("custom_") and provider not in custom_providers(session)
    ):
        raise AiModelRegistryError("模型 Provider 无效。")
    model_type = str(payload.get("model_type") or "").strip().lower()
    if model_type not in MODEL_TYPE_LABELS:
        raise AiModelRegistryError("模型类型无效。")
    display_name = normalize_model_name(payload.get("display_name")) or model_key
    row = session.query(AiModelCatalog).filter_by(key=model_key).first()
    if row is not None and row.provider != provider:
        raise AiModelRegistryError(
            "此注册 key 已属于其他服务商，请使用不同的注册 key。", code="model_key_conflict"
        )
    if row is None:
        row = AiModelCatalog(key=model_key)
        session.add(row)
    row.display_name = display_name
    row.provider = provider
    row.model_type = model_type
    row.has_vision = bool(payload.get("has_vision"))
    row.supports_thinking = bool(payload.get("supports_thinking"))
    row.supports_temperature = bool(payload.get("supports_temperature", model_type != "asr"))
    structured_output_mode = str(payload.get("structured_output_mode") or "json_object").strip()
    if structured_output_mode not in {"json_schema", "json_object", "prompt_only"}:
        raise AiModelRegistryError("结构化输出模式无效。")
    row.structured_output_mode = structured_output_mode
    for field_name in (
        "input_price_per_million",
        "output_price_per_million",
        "cached_input_price_per_million",
    ):
        value = payload.get(field_name)
        if value is None or value == "":
            setattr(row, field_name, None)
            continue
        try:
            price = float(value)
        except (TypeError, ValueError) as exc:
            raise AiModelRegistryError("模型价格必须是非负数字。") from exc
        if price < 0:
            raise AiModelRegistryError("模型价格必须是非负数字。")
        setattr(row, field_name, price)
    row.is_builtin = bool(row.is_builtin)
    row.is_active = True
    # Metadata lookups must not flush the staged catalog row before commit.
    with session.no_autoflush:
        api_model = (
            normalize_model_name(payload.get("api_model"))
            if "api_model" in payload
            else model_api_id(session, model_key)
        )
        if api_model and api_model != model_key:
            write_value(session, f"ai_model_private.{model_key}.api_model", api_model)
        else:
            session.query(Config).filter_by(key=f"ai_model_private.{model_key}.api_model").delete()
    session.commit()
    return list_model_scenarios(session)


def delete_ai_model_catalog_item(session: Session, model_key: str) -> dict[str, Any]:
    """删除模型；正在用它的场景/分类自动改回未配置，并在返回里列出来。

    旧规则是"被用着就不许删"，但场景会继承分类或默认模型，只配了一个模型时它
    永远"被用着"，结果哪个都删不掉。现在删除总能成功，影响写清楚给用户看。
    """
    from .ai_model_registry_catalog import SCENES, category_model_config_key

    ensure_ai_model_catalog_seed(session)
    normalized_key = normalize_model_name(model_key)
    row = session.query(AiModelCatalog).filter_by(key=normalized_key).first()
    if row is None:
        raise AiModelRegistryError("要删除的模型不存在。", code="model_not_found")
    impact = get_ai_model_impact(session, normalized_key)
    scene_by_key = {scene.key: scene for scene in SCENES}
    released: list[str] = []
    candidate_keys: list[str] = []
    for item in impact.get("scene_impacts") or []:
        scene = scene_by_key.get(item["key"])
        if scene is None:
            continue
        candidate_keys.extend((scene.config_key, *scene.legacy_config_keys))
        released.append(str(item["label"]))
    for item in impact.get("category_impacts") or []:
        candidate_keys.append(category_model_config_key(item["key"]))
        released.append(f"{item['label']}（分类）")
    # 先读完再写：一次查出所有指向它的配置，最后一次性删除。
    stale_keys = [
        stored.key
        for stored in session.query(Config).filter(Config.key.in_(candidate_keys)).all()
        if normalize_model_name(stored.value) == normalized_key
    ]
    if stale_keys:
        session.query(Config).filter(Config.key.in_(stale_keys)).delete(synchronize_session=False)
    row.is_active = False
    session.query(Config).filter_by(key=f"ai_model_private.{normalized_key}.api_model").delete()
    session.commit()
    result = list_model_scenarios(session)
    result["released"] = released
    return result


def _upsert_config_value(session: Session, key: str, value: str) -> None:
    row = session.query(Config).filter_by(key=key).first()
    if row is not None:
        row.value = value
        return
    session.add(Config(key=key, value=value))
