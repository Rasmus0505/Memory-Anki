from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass, replace
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.llm import (
    GeminiUpstreamError,
    OpenAICompatibleChatConfig,
    OpenAICompatibleError,
    OpenAICompatibleHttpError,
    call_chat_completion_text,
    call_gemini_text,
)
from memory_anki.infrastructure.llm.model_discovery import discover_models
from memory_anki.platform.application import ResolvedAiRuntime

KEY_PREFIX = "ai."
PROVIDERS_KEY = "ai.providers"
DEFAULT_ROUTE_KEY = "ai.default_route"
DEFAULT_EFFORT_KEY = "ai.default_effort"
BASE_URL_KEY = "ai.base_url"
API_KEY_KEY = "ai.api_key"
MODEL_KEY = "ai.model"
PROTOCOL_KEY = "ai.protocol"
THINKING_KEY = "ai.thinking_enabled"

DEFAULT_MODEL = "gpt-6.1-sol"
DEFAULT_PROTOCOL = "gemini"
PROTOCOLS = ("gemini", "openai")
EFFORTS = ("off", "low", "medium", "high")
DEFAULT_EFFORT = "off"
MAX_PROVIDERS = 8
MAX_KEYS = 8
MAX_MODELS = 80

NOT_CONFIGURED = "还没有可用的 AI：请到「设置 → AI」添加供应商，填好地址、密钥并选好模型。"


class AiSettingsError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class AiKey:
    id: str
    name: str
    api_key: str
    enabled: bool = True
    models: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class AiProvider:
    id: str
    name: str
    base_url: str
    protocol: str
    enabled: bool = True
    keys: tuple[AiKey, ...] = ()


@dataclass(frozen=True, slots=True)
class AiRoute:
    provider_id: str
    key_id: str
    model: str

    def as_dict(self) -> dict[str, str]:
        return {"provider_id": self.provider_id, "key_id": self.key_id, "model": self.model}


@dataclass(frozen=True, slots=True)
class AiSettings:
    providers: tuple[AiProvider, ...]
    default_route: AiRoute | None
    default_effort: str


def _read(session: Session | None, key: str) -> str | None:
    if session is None:
        return None
    row = session.query(Config).filter(Config.key == key).first()
    return row.value if row is not None else None


def _write(session: Session, key: str, value: str) -> None:
    row = session.query(Config).filter(Config.key == key).first()
    if row is None:
        session.add(Config(key=key, value=value))
    else:
        row.value = value
        row.updated_at = utc_now_naive()


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def _clean_protocol(value: Any) -> str:
    protocol = str(value or "").strip()
    return protocol if protocol in PROTOCOLS else DEFAULT_PROTOCOL


def _clean_models(value: Any) -> tuple[str, ...]:
    if not isinstance(value, list):
        return ()
    seen: dict[str, None] = {}
    for item in value:
        model = str(item or "").strip()[:120]
        if model:
            seen.setdefault(model)
    return tuple(list(seen)[:MAX_MODELS])


def _key_from_dict(raw: dict[str, Any], index: int) -> AiKey:
    return AiKey(
        id=str(raw.get("id") or "").strip()[:40] or _new_id("k"),
        name=str(raw.get("name") or "").strip()[:40] or f"密钥 {index + 1}",
        api_key=str(raw.get("api_key") or "").strip(),
        enabled=raw.get("enabled") is not False,
        models=_clean_models(raw.get("models")),
    )


def _provider_from_dict(raw: dict[str, Any], index: int) -> AiProvider:
    keys = raw.get("keys")
    return AiProvider(
        id=str(raw.get("id") or "").strip()[:40] or _new_id("p"),
        name=str(raw.get("name") or "").strip()[:40] or ("主供应商" if index == 0 else f"供应商 {index + 1}"),
        base_url=str(raw.get("base_url") or "").strip(),
        protocol=_clean_protocol(raw.get("protocol")),
        enabled=raw.get("enabled") is not False,
        keys=tuple(_key_from_dict(k, i) for i, k in enumerate(keys[:MAX_KEYS]) if isinstance(k, dict))
        if isinstance(keys, list)
        else (),
    )


def _legacy_provider(session: Session | None) -> AiProvider:
    model = (_read(session, MODEL_KEY) or DEFAULT_MODEL).strip() or DEFAULT_MODEL
    return AiProvider(
        id="primary",
        name="主供应商",
        base_url=(_read(session, BASE_URL_KEY) or "").strip(),
        protocol=_clean_protocol(_read(session, PROTOCOL_KEY)),
        keys=(AiKey(id="key1", name="密钥 1", api_key=(_read(session, API_KEY_KEY) or "").strip(), models=(model,)),),
    )


def _route_from(raw: Any) -> AiRoute | None:
    if not isinstance(raw, dict):
        return None
    route = AiRoute(
        provider_id=str(raw.get("provider_id") or "").strip(),
        key_id=str(raw.get("key_id") or "").strip(),
        model=str(raw.get("model") or "").strip(),
    )
    return route if route.provider_id and route.key_id and route.model else None


def read_ai_settings(session: Session | None) -> AiSettings:
    providers: list[AiProvider] = []
    raw = _read(session, PROVIDERS_KEY)
    if raw:
        try:
            value = json.loads(raw)
        except ValueError:
            value = []
        if isinstance(value, list):
            providers = [_provider_from_dict(item, i) for i, item in enumerate(value) if isinstance(item, dict)]
    if not providers:
        providers = [_legacy_provider(session)]
    default_route: AiRoute | None = None
    raw_route = _read(session, DEFAULT_ROUTE_KEY)
    if raw_route:
        try:
            default_route = _route_from(json.loads(raw_route))
        except ValueError:
            default_route = None
    effort = (_read(session, DEFAULT_EFFORT_KEY) or "").strip()
    if effort not in EFFORTS:
        # 旧的「深度思考」开关
        effort = "medium" if (_read(session, THINKING_KEY) or "").strip().lower() == "true" else DEFAULT_EFFORT
    return AiSettings(tuple(providers[:MAX_PROVIDERS]), default_route, effort)


def usable_routes(settings: AiSettings) -> list[tuple[AiProvider, AiKey, str]]:
    """All callable (provider, key, model) combinations, in settings order."""
    routes: list[tuple[AiProvider, AiKey, str]] = []
    for provider in settings.providers:
        if not provider.enabled or not provider.base_url:
            continue
        for key in provider.keys:
            if not key.enabled or not key.api_key:
                continue
            routes.extend((provider, key, model) for model in key.models)
    return routes


def _route_key(provider: AiProvider, key: AiKey, model: str) -> AiRoute:
    return AiRoute(provider.id, key.id, model)


def effective_default_route(settings: AiSettings) -> AiRoute | None:
    routes = usable_routes(settings)
    if not routes:
        return None
    ids = [_route_key(*r) for r in routes]
    if settings.default_route in ids:
        return settings.default_route
    return ids[0]


def _key_hint(api_key: str) -> str:
    return api_key[-4:] if len(api_key) >= 8 else ""


def public_ai_settings(session: Session | None) -> dict[str, Any]:
    settings = read_ai_settings(session)
    default = effective_default_route(settings)
    routes = usable_routes(settings)
    multi_key = {p.id: len([k for k in p.keys if k.enabled and k.api_key]) > 1 for p in settings.providers}
    return {
        "providers": [
            {
                "id": p.id,
                "name": p.name,
                "base_url": p.base_url,
                "protocol": p.protocol,
                "enabled": p.enabled,
                "keys": [
                    {
                        "id": k.id,
                        "name": k.name,
                        "enabled": k.enabled,
                        "has_api_key": bool(k.api_key),
                        "api_key_hint": _key_hint(k.api_key),
                        "models": list(k.models),
                    }
                    for k in p.keys
                ],
            }
            for p in settings.providers
        ],
        "default_route": default.as_dict() if default else None,
        "default_effort": settings.default_effort,
        # 选择器用：每条可用线路（不含密钥）
        "routes": [
            {
                "provider_id": p.id,
                "provider_name": p.name,
                "key_id": k.id,
                "key_name": k.name if multi_key[p.id] else "",
                "model": model,
                "protocol": p.protocol,
                "is_default": default == _route_key(p, k, model),
            }
            for p, k, model in routes
        ],
        "configured": bool(routes),
        "usable_count": len(routes),
        # 兼容旧字段（= 默认线路所在供应商）
        "model": default.model if default else DEFAULT_MODEL,
        "protocol": next(
            (p.protocol for p in settings.providers if default and p.id == default.provider_id), DEFAULT_PROTOCOL
        ),
        "thinking_enabled": settings.default_effort != "off",
    }


def _validate_base_url(value: Any) -> str:
    base_url = str(value or "").strip().rstrip("/")
    if base_url and not base_url.startswith(("https://", "http://")):
        raise AiSettingsError("供应商地址要以 https:// 或 http:// 开头。")
    if "?" in base_url or "#" in base_url:
        raise AiSettingsError("供应商地址不能带 ? 或 # 参数（密钥请填在密钥框里）。")
    return base_url


def _validate_protocol(value: Any) -> str:
    protocol = str(value or "").strip()
    if protocol not in PROTOCOLS:
        raise AiSettingsError("接口格式只能是 gemini 或 openai。")
    return protocol


def _validate_models(value: Any) -> tuple[str, ...]:
    if not isinstance(value, list):
        raise AiSettingsError("models 必须是列表。")
    models = _clean_models(value)
    if len([m for m in value if str(m or "").strip()]) > MAX_MODELS:
        raise AiSettingsError(f"每个密钥最多勾选 {MAX_MODELS} 个模型。")
    return models


def _merge_key(base: AiKey, patch: dict[str, Any]) -> AiKey:
    changes: dict[str, Any] = {}
    if "name" in patch:
        changes["name"] = str(patch.get("name") or "").strip()[:40] or base.name
    if "enabled" in patch:
        changes["enabled"] = bool(patch.get("enabled"))
    if "models" in patch:
        changes["models"] = _validate_models(patch.get("models"))
    if patch.get("clear_api_key"):
        changes["api_key"] = ""
    elif str(patch.get("api_key") or "").strip():
        changes["api_key"] = str(patch["api_key"]).strip()
    return replace(base, **changes) if changes else base


def _merge_provider(base: AiProvider, patch: dict[str, Any]) -> AiProvider:
    changes: dict[str, Any] = {}
    if "name" in patch:
        changes["name"] = str(patch.get("name") or "").strip()[:40] or base.name
    if "base_url" in patch:
        changes["base_url"] = _validate_base_url(patch.get("base_url"))
    if "protocol" in patch:
        changes["protocol"] = _validate_protocol(patch.get("protocol"))
    if "enabled" in patch:
        changes["enabled"] = bool(patch.get("enabled"))
    if "keys" in patch:
        incoming = patch.get("keys")
        if not isinstance(incoming, list):
            raise AiSettingsError("keys 必须是列表。")
        if len(incoming) > MAX_KEYS:
            raise AiSettingsError(f"每个供应商最多 {MAX_KEYS} 个密钥。")
        existing = {k.id: k for k in base.keys}
        rebuilt: list[AiKey] = []
        seen: set[str] = set()
        for index, item in enumerate(incoming):
            if not isinstance(item, dict):
                continue
            key_id = str(item.get("id") or "").strip()
            key = existing.get(key_id) if key_id and key_id not in seen else None
            if key is None:
                key = _key_from_dict({"id": key_id if key_id and key_id not in seen else ""}, index)
            seen.add(key.id)
            rebuilt.append(_merge_key(key, item))
        changes["keys"] = tuple(rebuilt)
    return replace(base, **changes) if changes else base


def update_ai_settings(session: Session, payload: dict[str, Any]) -> dict[str, Any]:
    settings = read_ai_settings(session)
    providers = list(settings.providers)
    if "providers" in payload:
        incoming = payload.get("providers")
        if not isinstance(incoming, list):
            raise AiSettingsError("providers 必须是列表。")
        if len(incoming) > MAX_PROVIDERS:
            raise AiSettingsError(f"最多添加 {MAX_PROVIDERS} 个供应商。")
        existing = {p.id: p for p in providers}
        rebuilt: list[AiProvider] = []
        seen: set[str] = set()
        for index, item in enumerate(incoming):
            if not isinstance(item, dict):
                continue
            pid = str(item.get("id") or "").strip()
            provider = existing.get(pid) if pid and pid not in seen else None
            if provider is None:
                provider = _provider_from_dict({"id": pid if pid and pid not in seen else ""}, index)
            seen.add(provider.id)
            rebuilt.append(_merge_provider(provider, item))
        providers = rebuilt or [_provider_from_dict({}, 0)]
    elif any(k in payload for k in ("base_url", "model", "protocol", "api_key", "clear_api_key")):
        # 旧接口：散字段改的是第一个供应商的第一个密钥。
        first = providers[0]
        key = first.keys[0] if first.keys else _key_from_dict({}, 0)
        key_patch: dict[str, Any] = {k: payload[k] for k in ("api_key", "clear_api_key") if k in payload}
        if "model" in payload:
            model = str(payload.get("model") or "").strip()
            if not model:
                raise AiSettingsError("模型名不能为空。")
            key_patch["models"] = [model, *[m for m in key.models if m != model]]
        merged_key = _merge_key(key, key_patch)
        provider_patch = {k: payload[k] for k in ("base_url", "protocol") if k in payload}
        providers[0] = replace(_merge_provider(first, provider_patch), keys=(merged_key, *first.keys[1:]))
    _write(
        session,
        PROVIDERS_KEY,
        json.dumps(
            [
                {
                    "id": p.id,
                    "name": p.name,
                    "base_url": p.base_url,
                    "protocol": p.protocol,
                    "enabled": p.enabled,
                    "keys": [
                        {
                            "id": k.id,
                            "name": k.name,
                            "api_key": k.api_key,
                            "enabled": k.enabled,
                            "models": list(k.models),
                        }
                        for k in p.keys
                    ],
                }
                for p in providers
            ],
            ensure_ascii=False,
        ),
    )
    if "default_route" in payload:
        route = _route_from(payload.get("default_route"))
        _write(session, DEFAULT_ROUTE_KEY, json.dumps(route.as_dict()) if route else "")
    if "default_effort" in payload:
        effort = str(payload.get("default_effort") or "")
        if effort not in EFFORTS:
            raise AiSettingsError("思考程度只能是 off / low / medium / high。")
        _write(session, DEFAULT_EFFORT_KEY, effort)
    elif "thinking_enabled" in payload:
        _write(session, DEFAULT_EFFORT_KEY, "medium" if payload.get("thinking_enabled") else "off")
    session.commit()
    return public_ai_settings(session)


def _display_name(provider: AiProvider, key: AiKey) -> str:
    live_keys = [k for k in provider.keys if k.enabled and k.api_key]
    return f"{provider.name}·{key.name}" if len(live_keys) > 1 else provider.name


def _runtime_for(provider: AiProvider, key: AiKey, model: str, effort: str) -> ResolvedAiRuntime:
    return ResolvedAiRuntime(
        model=model,
        protocol=provider.protocol,
        api_key=key.api_key,
        base_url=provider.base_url,
        thinking_enabled=effort != "off",
        effort=effort,
        relay_id=f"{provider.id}:{key.id}",
        relay_name=_display_name(provider, key),
    )


def normalize_effort(effort: Any, fallback: str = DEFAULT_EFFORT) -> str:
    value = str(effort or "").strip()
    return value if value in EFFORTS else fallback


def resolve_ai_runtime_chain(
    session: Session | None, route: dict[str, Any] | None = None, effort: str | None = None
) -> list[ResolvedAiRuntime]:
    """The routes to try, in order: the chosen one, then the same model on other keys /
    providers, then the default route."""
    settings = read_ai_settings(session)
    routes = usable_routes(settings)
    if not routes:
        raise AiSettingsError(NOT_CONFIGURED)
    by_id = {_route_key(*r): r for r in routes}
    default = effective_default_route(settings)
    requested = _route_from(route)
    first = requested if requested in by_id else default
    assert first is not None
    order: list[AiRoute] = [first]
    order += [rid for rid in by_id if rid.model == first.model and rid != first]
    if default is not None and default not in order:
        order.append(default)
    level = normalize_effort(effort, settings.default_effort)
    return [_runtime_for(*by_id[rid][:2], rid.model, level) for rid in order]


def resolve_ai_runtime(session: Session | None) -> ResolvedAiRuntime:
    return resolve_ai_runtime_chain(session)[0]


def _find_provider_key(settings: AiSettings, provider_id: str, key_id: str) -> tuple[AiProvider | None, AiKey | None]:
    provider = next((p for p in settings.providers if p.id == provider_id), None)
    key = next((k for k in provider.keys if k.id == key_id), None) if provider else None
    return provider, key


def _draft(session: Session, payload: dict[str, Any]) -> tuple[AiProvider, AiKey, str]:
    """What to test / list models for: a saved provider+key, optionally with unsaved edits
    (address, format, a freshly typed key). A key that is not typed again is reused from storage."""
    settings = read_ai_settings(session)
    provider, key = _find_provider_key(
        settings, str(payload.get("provider_id") or ""), str(payload.get("key_id") or "")
    )
    if provider is None:
        provider = _provider_from_dict({"id": "draft"}, 0)
    if key is None:
        key = provider.keys[0] if provider.keys else _key_from_dict({"id": "draft"}, 0)
    provider = _merge_provider(
        replace(provider, keys=()), {k: payload[k] for k in ("base_url", "protocol") if k in payload}
    )
    key = _merge_key(key, {k: payload[k] for k in ("api_key",) if k in payload})
    if not provider.base_url or not key.api_key:
        raise AiSettingsError("先填好这个供应商的地址和这把密钥。")
    model = str(payload.get("model") or "").strip() or (key.models[0] if key.models else DEFAULT_MODEL)
    return provider, key, model


def list_provider_models(session: Session, payload: dict[str, Any]) -> dict[str, Any]:
    provider, key, _ = _draft(session, payload)
    try:
        items = discover_models(base_url=provider.base_url, api_key=key.api_key, protocol=provider.protocol)
    except ValueError as exc:
        raise AiSettingsError(str(exc)) from exc
    items.sort(key=lambda item: item["id"].lower())
    return {"items": items}


def _connection_error(exc: Exception) -> str:
    if isinstance(exc, AiSettingsError | GeminiUpstreamError):
        return str(exc)
    if isinstance(exc, OpenAICompatibleHttpError):
        return f"供应商返回 HTTP {exc.status_code}，请检查地址、密钥和模型名。"
    if isinstance(exc, OpenAICompatibleError):
        return "连不上供应商，请检查地址和网络。"
    return f"测试失败（{exc.__class__.__name__}）。"


def test_ai_connection(session: Session, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    from memory_anki.modules.settings.infrastructure import ai_call_log

    payload = payload or {}
    started = time.monotonic()
    label = ""
    model = ""
    try:
        if payload:
            provider, key, model = _draft(session, payload)
        else:
            runtime = resolve_ai_runtime(session)
            settings = read_ai_settings(session)
            pid, _, kid = runtime.relay_id.partition(":")
            found_provider, found_key = _find_provider_key(settings, pid, kid)
            assert found_provider is not None and found_key is not None
            provider, key = found_provider, found_key
            model = runtime.model
        label = _display_name(provider, key)
        prompt = "请只回复两个字：你好"
        if provider.protocol == "gemini":
            reply = call_gemini_text(
                base_url=provider.base_url,
                api_key=key.api_key,
                model=model,
                instruction="简短回答。",
                prompt=prompt,
                thinking=False,
                effort=None,
                response_mime_type=None,
                timeout=60,
            )
        else:
            reply = call_chat_completion_text(
                config=OpenAICompatibleChatConfig(
                    api_key=key.api_key,
                    base_url=provider.base_url,
                    model=model,
                    timeout_seconds=60,
                    max_retries=0,
                ),
                messages=[{"role": "user", "content": prompt}],
            )
    except Exception as exc:  # noqa: BLE001 - every failure becomes a readable message
        message = _connection_error(exc)
        if label:
            ai_call_log.append(
                {
                    "scene": "test",
                    "label": "测试连接",
                    "relay": label,
                    "model": model,
                    "ok": False,
                    "latency_ms": int((time.monotonic() - started) * 1000),
                    "error": message,
                }
            )
        return {"ok": False, "message": message}
    latency = int((time.monotonic() - started) * 1000)
    ai_call_log.append(
        {
            "scene": "test",
            "label": "测试连接",
            "relay": label,
            "model": model,
            "ok": True,
            "latency_ms": latency,
            "reply_chars": len(reply),
        }
    )
    return {"ok": True, "message": "连接成功", "reply": reply.strip()[:80], "latency_ms": latency}
