"""旧轮次 JSON 计划 → 新轮次的范围、刷题设置与刷题进度。"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from memory_anki.modules.study_engine.quiz_codec import decode_progress
from memory_anki.modules.study_engine.quiz_pool import KINDS, PoolSettings
from memory_anki.modules.study_engine.quiz_progress import QuizProgress


@dataclass(frozen=True)
class LegacyRoundParts:
    scope: dict[str, Any]
    settings: PoolSettings
    config: dict[str, Any]
    progress: QuizProgress


def settings_from_legacy_config(config: dict[str, Any]) -> PoolSettings:
    streams = config.get("streams") if isinstance(config.get("streams"), dict) else {}
    quiz_stream = streams.get("quiz") if isinstance(streams.get("quiz"), dict) else {}
    return PoolSettings(
        range_mode=str(config.get("overlay_question_range") or ""),
        include_ai=bool(config.get("overlay_include_ai_questions", False)),
        kinds=frozenset(str(k) for k in (config.get("overlay_question_kinds") or KINDS)),
        quiz_scope=str(
            quiz_stream.get("quiz_scope") or config.get("quiz_scope") or "cross_palace_random"
        ),
        type_order=str(config.get("overlay_type_order") or "interleave"),
        nesting=str(config.get("overlay_type_palace_nesting") or "palace_then_type"),
        seed=int(config.get("seed") or 0),
    )


def legacy_round_parts(plan_json: str | None, config_json: str | None) -> LegacyRoundParts:
    from memory_anki.modules.practice.api import (
        live_review_palace_ids,
        live_review_unit_ids,
        normalize_plan,
        removed_review_palace_ids,
        sanitize_feed_config,
        waiting_review_unit_ids,
    )

    plan = normalize_plan(json.loads(plan_json or "{}"))
    config = sanitize_feed_config(json.loads(config_json or "{}"))
    scope = {
        "review_unit_ids": live_review_unit_ids(plan),
        "waiting_unit_ids": waiting_review_unit_ids(plan),
        "palace_ids": live_review_palace_ids(plan),
        "removed_palace_ids": sorted(removed_review_palace_ids(plan)),
        "wrong_unit_ids": list(plan.get("wrong_unit_ids") or []),
        "wrong_question_ids": list(plan.get("wrong_question_ids") or []),
    }
    progress = decode_progress(plan.get("overlay_quiz") or {})
    return LegacyRoundParts(
        scope=scope,
        settings=settings_from_legacy_config(config),
        config=config,
        progress=progress,
    )
