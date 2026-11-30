"""Automatic AI remediation & explanation generation for English practice passages."""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from memory_anki.infrastructure.llm import (
    OpenAICompatibleChatConfig,
    call_chat_completion_text,
    call_gemini_text,
)
from memory_anki.modules.english.application.practice_flow_service import (
    export_passage_ai_pack,
    import_passage_ai_response,
)
from memory_anki.platform.application import AiRuntimeProvider


def generate_english_practice_ai(
    provider: AiRuntimeProvider,
    *,
    passage_id: str,
    mode: str = "both",
    max_drills: int = 4,
    only_wrong_or_marked: bool = True,
    ai_options: Any = None,
    reasoning_effort: str | None = None,
    source_round_id: str | None = None,
    question_ids: list[str] | None = None,
    release_db: Callable[[], None] | None = None,
) -> dict[str, Any]:
    if mode not in {"both", "explain_only", "drill_only"}:
        raise ValueError("不支持的生成模式。")
    if not 1 <= max_drills <= 8:
        raise ValueError("补漏题量须在 1 到 8 题之间。")
    if reasoning_effort not in {None, "low", "medium", "high"}:
        raise ValueError("不支持的思考强度。")
    pack = export_passage_ai_pack(
        passage_id,
        mode=mode,
        max_drills=max_drills,
        only_wrong_or_marked=only_wrong_or_marked,
        source_round_id=source_round_id,
        question_ids=question_ids,
        initial_round=True,
    )
    prompt = str(pack.get("promptText") or "")
    if not prompt.strip() or not (
        pack.get("wrongCount") or pack.get("markCount")
        or pack.get("evidence", {}).get("priorWrongDrills")
    ):
        raise ValueError("当前篇目暂无可生成的错题或标注素材。")

    runtime = provider.resolve("quiz_remediation", options=provider.normalize_options(ai_options))
    if release_db is not None:
        release_db()

    payload = dict(runtime.extra_payload or {})
    instructions = (
        "严格依据本次英语阅读素材与协议生成结果，只返回单个合法 JSON 对象（不输出寒暄、解释或额外文本）。"
    )
    if runtime.prompt_override:
        instructions += "\n" + runtime.prompt_override

    if runtime.protocol == "gemini":
        raw_text = call_gemini_text(
            base_url=runtime.base_url,
            api_key=runtime.api_key,
            model=runtime.model,
            instruction=instructions,
            prompt=prompt,
            thinking=runtime.thinking_enabled,
            effort=reasoning_effort if runtime.thinking_enabled else None,
        )
    else:
        if reasoning_effort and runtime.thinking_enabled:
            payload["reasoning_effort"] = reasoning_effort
        raw_text = call_chat_completion_text(
            config=OpenAICompatibleChatConfig(
                api_key=runtime.api_key,
                base_url=runtime.base_url,
                model=runtime.model,
                temperature=0.3 if runtime.supports_temperature else None,
                timeout_seconds=180,
                max_retries=0,
            ),
            messages=[
                {"role": "system", "content": instructions},
                {"role": "user", "content": prompt},
            ],
            extra_payload=payload or None,
        )
    return import_passage_ai_response(
        passage_id, raw_text,
        generation_context=pack["generationContext"],
        round_number=pack["roundNumber"],
    )
