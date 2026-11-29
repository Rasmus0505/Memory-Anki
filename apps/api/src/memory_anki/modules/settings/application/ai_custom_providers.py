"""Database-backed independent relay providers; credentials never enter public metadata."""
from __future__ import annotations

import json
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.misc import AiModelCatalog, Config

from .ai_model_registry_contracts import AiModelRegistryError

PREFIX = "ai_provider_private."
MODEL_PREFIX = "ai_model_private."


def config_key(provider: str, kind: str) -> str:
    return f"{PREFIX}{provider}.{kind}"


def read_value(session: Session | None, key: str) -> str:
    if session is None:
        return ""
    row = session.query(Config).filter_by(key=key).first()
    return str(row.value or "") if row else ""


def write_value(session: Session, key: str, value: str) -> None:
    row = session.query(Config).filter_by(key=key).first()
    if row is None:
        session.add(Config(key=key, value=value))
    else:
        row.value = value


def custom_providers(session: Session | None) -> dict[str, dict[str, Any]]:
    if session is None:
        return {}
    rows = session.query(Config).filter(Config.key.startswith(PREFIX), Config.key.endswith(".metadata")).all()
    result = {}
    for row in rows:
        try:
            metadata = json.loads(row.value or "{}")
        except (ValueError, TypeError):
            continue
        if isinstance(metadata, dict):
            result[row.key[len(PREFIX):-len(".metadata")]] = metadata
    return result


def provider_protocol(session: Session | None, provider: str) -> str:
    return str(custom_providers(session).get(provider, {}).get("protocol") or "openai")


def model_api_ids(session: Session | None) -> dict[str, str]:
    if session is None:
        return {}
    rows = (
        session.query(Config)
        .filter(Config.key.startswith(MODEL_PREFIX), Config.key.endswith(".api_model"))
        .all()
    )
    return {
        row.key[len(MODEL_PREFIX):-len(".api_model")]: str(row.value or "")
        for row in rows
        if row.value
    }


def model_api_id(session: Session | None, model_key: str) -> str:
    return read_value(session, f"{MODEL_PREFIX}{model_key}.api_model") or model_key


def save_custom_provider(session: Session, provider: str, payload: dict[str, Any]) -> None:
    existing = custom_providers(session).get(provider, {})
    if payload.get("delete") is True:
        if session.query(AiModelCatalog).filter_by(provider=provider, is_active=True).first():
            raise AiModelRegistryError("请先删除此服务商的模型。", code="provider_in_use")
        session.query(Config).filter(Config.key.startswith(f"{PREFIX}{provider}.")).delete(synchronize_session=False)
        return
    label = str(payload.get("label", existing.get("label", ""))).strip()
    protocol = str(payload.get("protocol", existing.get("protocol", "openai"))).strip()
    base_url = str(payload.get("base_url", read_value(session, config_key(provider, "base_url")))).strip().rstrip("/")
    parsed = urlsplit(base_url)
    if not label or len(label) > 100:
        raise AiModelRegistryError("请输入服务商名称（最多 100 字）。")
    if protocol not in {"openai", "gemini"}:
        raise AiModelRegistryError("协议必须为 OpenAI 或 Gemini 兼容协议。")
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise AiModelRegistryError("Base URL 必须为不含密钥、查询参数的 HTTP(S) 地址。")
    with session.no_autoflush:
        write_value(session, config_key(provider, "metadata"), json.dumps({"label": label, "protocol": protocol}, ensure_ascii=False))
        write_value(session, config_key(provider, "base_url"), base_url)
        if "api_key" in payload:
            write_value(session, config_key(provider, "api_key"), str(payload.get("api_key") or "").strip())


def discover_provider_models(session: Session, provider: str) -> list[dict[str, str]]:
    from memory_anki.infrastructure.llm.model_discovery import discover_models

    from .ai_model_registry_catalog import normalize_provider_key
    from .ai_model_registry_runtime import resolve_provider_setting

    normalized = normalize_provider_key(provider)
    if normalized is None or (normalized.startswith("custom_") and normalized not in custom_providers(session)):
        raise AiModelRegistryError("服务商不存在。", code="provider_invalid")
    api_key = resolve_provider_setting(session, normalized, kind="api_key")
    if not api_key:
        raise AiModelRegistryError("请先保存服务商密钥。", code="api_key_missing")
    try:
        return discover_models(
            base_url=resolve_provider_setting(session, normalized, kind="base_url"),
            api_key=api_key, protocol=provider_protocol(session, normalized),
        )
    except ValueError as exc:
        raise AiModelRegistryError(str(exc), code="provider_discovery_failed") from exc
