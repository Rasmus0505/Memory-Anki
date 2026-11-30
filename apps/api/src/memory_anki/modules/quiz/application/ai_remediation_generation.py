"""Stateless, bounded AI generation; the client owns round/palace grouping."""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from memory_anki.infrastructure.llm import (
    OpenAICompatibleChatConfig,
    call_chat_completion_text,
    call_gemini_text,
)
from memory_anki.platform.application import AiRuntimeProvider


def generate_remediation(
    provider: AiRuntimeProvider, *, prompt: str, ai_options: Any = None,
    reasoning_effort: str | None = None,
    release_db: Callable[[], None] | None = None,
) -> str:
    if not prompt.strip() or len(prompt) > 120_000:
        raise ValueError("攻坚素材不能为空，且每个宫殿不能超过 120000 字符；请缩小素材范围。")
    if reasoning_effort not in {None, "low", "medium", "high"}:
        raise ValueError("不支持的思考强度。")
    runtime = provider.resolve("quiz_remediation", options=provider.normalize_options(ai_options))
    if release_db is not None:
        release_db()
    payload = dict(runtime.extra_payload or {})
    instructions = (
        "严格依据本次素材按协议生成结果，只返回单个合法 JSON 对象或数组（不输出寒暄、解释或额外文本），"
        "不延续其他宫殿或学习轮次的上下文。"
    )
    if runtime.prompt_override:
        instructions += "\n" + runtime.prompt_override
    if runtime.protocol == "gemini":
        return call_gemini_text(
            base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
            instruction=instructions, prompt=prompt, thinking=runtime.thinking_enabled,
            effort=reasoning_effort if runtime.thinking_enabled else None,
        )
    if reasoning_effort and runtime.thinking_enabled:
        payload["reasoning_effort"] = reasoning_effort
    return call_chat_completion_text(
        config=OpenAICompatibleChatConfig(
            api_key=runtime.api_key, base_url=runtime.base_url, model=runtime.model,
            temperature=0.3 if runtime.supports_temperature else None,
            timeout_seconds=180, max_retries=0,
        ),
        messages=[{"role": "system", "content": instructions}, {"role": "user", "content": prompt}],
        extra_payload=payload or None,
    )
