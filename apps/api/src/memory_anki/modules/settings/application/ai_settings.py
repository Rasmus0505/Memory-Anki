"""唯一的 AI 模型设置：一个中转站地址 + 密钥 + 模型名（默认 gpt-6.1-sol）。

刷题流的补漏/预习出题和「AI 问」都用它。没有模型列表、没有按功能选模型、
没有提示词库 —— 以后要扩展再重新设计。

密钥只写不读：接口只返回「是否已填」和末尾 4 位。配置键都以 ``ai.`` 开头，
``/settings`` 的通用读取接口会跳过这个前缀，密钥不会从那里漏出去。
"""

from __future__ import annotations

import time
from dataclasses import dataclass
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
from memory_anki.platform.application import ResolvedAiRuntime

KEY_PREFIX = "ai."
BASE_URL_KEY = "ai.base_url"
API_KEY_KEY = "ai.api_key"
MODEL_KEY = "ai.model"
PROTOCOL_KEY = "ai.protocol"
THINKING_KEY = "ai.thinking_enabled"

DEFAULT_MODEL = "gpt-6.1-sol"
DEFAULT_PROTOCOL = "gemini"
PROTOCOLS = ("gemini", "openai")


class AiSettingsError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class AiSettings:
    base_url: str
    api_key: str
    model: str
    protocol: str
    thinking_enabled: bool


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


def read_ai_settings(session: Session | None) -> AiSettings:
    protocol = (_read(session, PROTOCOL_KEY) or DEFAULT_PROTOCOL).strip()
    return AiSettings(
        base_url=(_read(session, BASE_URL_KEY) or "").strip(),
        api_key=(_read(session, API_KEY_KEY) or "").strip(),
        model=(_read(session, MODEL_KEY) or DEFAULT_MODEL).strip() or DEFAULT_MODEL,
        protocol=protocol if protocol in PROTOCOLS else DEFAULT_PROTOCOL,
        thinking_enabled=(_read(session, THINKING_KEY) or "").strip().lower() == "true",
    )


def public_ai_settings(session: Session | None) -> dict[str, Any]:
    settings = read_ai_settings(session)
    return {
        "base_url": settings.base_url,
        "model": settings.model,
        "protocol": settings.protocol,
        "thinking_enabled": settings.thinking_enabled,
        "has_api_key": bool(settings.api_key),
        "api_key_hint": settings.api_key[-4:] if len(settings.api_key) >= 8 else "",
        "configured": bool(settings.api_key and settings.base_url),
    }


def update_ai_settings(session: Session, payload: dict[str, Any]) -> dict[str, Any]:
    if "base_url" in payload:
        base_url = str(payload.get("base_url") or "").strip().rstrip("/")
        if base_url and not base_url.startswith(("https://", "http://")):
            raise AiSettingsError("中转站地址要以 https:// 或 http:// 开头。")
        if "?" in base_url or "#" in base_url:
            raise AiSettingsError("中转站地址不能带 ? 或 # 参数（密钥请填在下面的密钥框里）。")
        _write(session, BASE_URL_KEY, base_url)
    if "model" in payload:
        model = str(payload.get("model") or "").strip()
        if not model:
            raise AiSettingsError("模型名不能为空。")
        _write(session, MODEL_KEY, model[:120])
    if "protocol" in payload:
        protocol = str(payload.get("protocol") or "").strip()
        if protocol not in PROTOCOLS:
            raise AiSettingsError("接口格式只能是 gemini 或 openai。")
        _write(session, PROTOCOL_KEY, protocol)
    if "thinking_enabled" in payload:
        _write(session, THINKING_KEY, "true" if bool(payload.get("thinking_enabled")) else "false")
    if payload.get("clear_api_key"):
        _write(session, API_KEY_KEY, "")
    elif str(payload.get("api_key") or "").strip():
        _write(session, API_KEY_KEY, str(payload["api_key"]).strip())
    session.commit()
    return public_ai_settings(session)


def resolve_ai_runtime(session: Session | None) -> ResolvedAiRuntime:
    settings = read_ai_settings(session)
    if not settings.api_key or not settings.base_url:
        raise AiSettingsError("还没有配置 AI：请到「设置 → AI」填写中转站地址和密钥。")
    return ResolvedAiRuntime(
        model=settings.model,
        protocol=settings.protocol,
        api_key=settings.api_key,
        base_url=settings.base_url,
        thinking_enabled=settings.thinking_enabled,
    )


def test_ai_connection(session: Session) -> dict[str, Any]:
    started = time.monotonic()
    try:
        runtime = resolve_ai_runtime(session)
        prompt = "请只回复两个字：你好"
        if runtime.protocol == "gemini":
            reply = call_gemini_text(
                base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
                instruction="简短回答。", prompt=prompt, thinking=False, effort=None,
                response_mime_type=None, timeout=60,
            )
        else:
            reply = call_chat_completion_text(
                config=OpenAICompatibleChatConfig(
                    api_key=runtime.api_key, base_url=runtime.base_url, model=runtime.model,
                    timeout_seconds=60, max_retries=0,
                ),
                messages=[{"role": "user", "content": prompt}],
            )
    except AiSettingsError as exc:
        return {"ok": False, "message": str(exc)}
    except GeminiUpstreamError as exc:
        return {"ok": False, "message": str(exc)}
    except OpenAICompatibleHttpError as exc:
        return {"ok": False, "message": f"中转站返回 HTTP {exc.status_code}，请检查地址、密钥和模型名。"}
    except OpenAICompatibleError:
        return {"ok": False, "message": "连不上中转站，请检查地址和网络。"}
    return {
        "ok": True,
        "message": "连接成功",
        "reply": reply.strip()[:80],
        "latency_ms": int((time.monotonic() - started) * 1000),
    }
