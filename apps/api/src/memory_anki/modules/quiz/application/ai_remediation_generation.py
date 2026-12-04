"""Stateless, bounded AI generation; the client owns round/palace grouping.

Relays are tried in order: when one fails (network, HTTP error, empty reply)
the next one gets the same prompt. Every attempt lands in the call log.
"""
from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

from memory_anki.infrastructure.llm import (
    OpenAICompatibleChatConfig,
    call_chat_completion_text,
    call_gemini_text,
)
from memory_anki.platform.application import (
    AiAllRelaysFailed,
    AiRuntimeProvider,
    ResolvedAiRuntime,
    record_call,
    relay_label,
    runtime_chain,
)

INSTRUCTIONS = (
    "你是严谨的考研命题人。严格依据本次素材按协议生成结果：\n"
    "- 只返回单个合法 JSON 对象或数组，不输出寒暄、解释、Markdown 代码围栏或任何额外文本；\n"
    "- 每道新题都要直接检验学习者误选暴露出的那个知识点或概念边界，不要跑到相邻考点上；\n"
    "- 不照抄、不改写原题和素材里列出的已有题目，同一次输出里的题考点或问法两两不同；\n"
    "- 题干不能泄露答案；单选恰好一个正确答案，多选在题干末尾标注（多选）；选项文字不写 A/B/C 字母；\n"
    "- 知识点、人物、年代、观点必须与素材一致，素材没有的不要编造，拿不准的宁可不出；\n"
    "- 情境材料贴合该学科本身的考法，不要把所有学科都套成学校课堂；\n"
    "- 输出前逐题自检，不合格的题直接删掉，宁少勿滥；\n"
    "- 不延续其他宫殿或学习轮次的上下文。"
)


def thinking_level(runtime: ResolvedAiRuntime, override: str | None) -> str:
    """The thinking level for this call: an explicit override wins over the saved one."""
    if override in ("off", "low", "medium", "high"):
        return override
    level = getattr(runtime, "effort", None)
    if level in ("low", "medium", "high"):
        return level
    return "medium" if runtime.thinking_enabled else "off"


def _call_once(runtime: ResolvedAiRuntime, *, prompt: str, instructions: str, reasoning_effort: str | None) -> str:
    payload = dict(runtime.extra_payload or {})
    level = thinking_level(runtime, reasoning_effort)
    if runtime.protocol == "gemini":
        return call_gemini_text(
            base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
            instruction=instructions, prompt=prompt, thinking=level != "off",
            effort=level if level != "off" else None,
        )
    if level != "off":
        payload["reasoning_effort"] = level
    return call_chat_completion_text(
        config=OpenAICompatibleChatConfig(
            api_key=runtime.api_key, base_url=runtime.base_url, model=runtime.model,
            temperature=0.3 if runtime.supports_temperature else None,
            timeout_seconds=180, max_retries=0,
        ),
        messages=[{"role": "system", "content": instructions}, {"role": "user", "content": prompt}],
        extra_payload=payload or None,
    )


def clean_route(raw: object) -> dict[str, str] | None:
    """每次生成前用户在弹窗里选定的线路（供应商 + 密钥 + 模型）；格式不对就当没选，用默认线路。"""
    if not isinstance(raw, dict):
        return None
    route = {key: str(raw.get(key) or "").strip() for key in ("provider_id", "key_id", "model")}
    return route if all(route.values()) else None


def generate_remediation(
    provider: AiRuntimeProvider, *, prompt: str,
    reasoning_effort: str | None = None,
    release_db: Callable[[], None] | None = None,
    scene: str = "remediation",
    label: str = "",
    route: dict[str, Any] | None = None,
) -> str:
    if not prompt.strip() or len(prompt) > 120_000:
        raise ValueError("攻坚素材不能为空，且每个宫殿不能超过 120000 字符；请缩小素材范围。")
    if reasoning_effort not in {None, "off", "low", "medium", "high"}:
        raise ValueError("不支持的思考强度。")
    chain = runtime_chain(provider, route=clean_route(route))
    if release_db is not None:
        release_db()
    errors: list[tuple[str, BaseException]] = []
    for attempt, runtime in enumerate(chain, start=1):
        instructions = INSTRUCTIONS
        if runtime.prompt_override:
            instructions += "\n" + runtime.prompt_override
        started = time.monotonic()
        try:
            text = _call_once(runtime, prompt=prompt, instructions=instructions, reasoning_effort=reasoning_effort)
            if not str(text or "").strip():
                raise ValueError("模型返回了空内容")
        except Exception as exc:  # noqa: BLE001 - try the next relay, report all at the end
            errors.append((relay_label(runtime), exc))
            record_call(
                provider, scene=scene, label=label, relay=relay_label(runtime), model=runtime.model,
                ok=False, latency_ms=int((time.monotonic() - started) * 1000), error=str(exc),
                prompt_chars=len(prompt), attempt=attempt,
            )
            continue
        record_call(
            provider, scene=scene, label=label, relay=relay_label(runtime), model=runtime.model,
            ok=True, latency_ms=int((time.monotonic() - started) * 1000),
            prompt_chars=len(prompt), reply_chars=len(text), attempt=attempt,
        )
        return text
    if len(errors) == 1:
        raise errors[0][1]
    raise AiAllRelaysFailed(errors)
