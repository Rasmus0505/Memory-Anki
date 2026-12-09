"""旧轮次 JSON 计划 → 新轮次的范围、刷题设置与刷题进度（自包含解析器，不再依赖已退役的 practice 模块）。"""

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
    raw_streams = config.get("streams")
    streams: dict[str, Any] = raw_streams if isinstance(raw_streams, dict) else {}
    raw_quiz_stream = streams.get("quiz")
    quiz_stream: dict[str, Any] = raw_quiz_stream if isinstance(raw_quiz_stream, dict) else {}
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
    raw_plan = json.loads(plan_json or "{}")
    plan = raw_plan if isinstance(raw_plan, dict) else {}
    raw_cfg = json.loads(config_json or "{}")
    config = raw_cfg if isinstance(raw_cfg, dict) else {}

    cards = [c for c in (plan.get("original_cards") or []) if isinstance(c, dict)]
    excluded = {str(x) for x in (plan.get("excluded_ids") or []) if x}
    compressed = {str(x) for x in (plan.get("compressed_ids") or []) if x}
    completed = {str(x) for x in (plan.get("completed_ids") or []) if x}

    by_palace: dict[int, list[str]] = {}
    live_units: list[str] = []
    seen_units: set[str] = set()
    waiting_units: list[str] = []
    seen_waiting: set[str] = set()
    all_palaces: list[int] = []
    seen_palaces: set[int] = set()

    for card in cards:
        if card.get("kind") != "mindmap_branch":
            continue
        cid = str(card.get("card_id") or "")
        uid = str(card.get("unit_id") or "")
        pid = int(card.get("palace_id") or 0)
        if pid > 0:
            by_palace.setdefault(pid, []).append(cid)
            if pid not in seen_palaces:
                seen_palaces.add(pid)
                all_palaces.append(pid)
        if uid and cid not in compressed and uid not in seen_units:
            seen_units.add(uid)
            live_units.append(uid)
        if uid and cid not in compressed and cid not in excluded and cid not in completed:
            if uid not in seen_waiting:
                seen_waiting.add(uid)
                waiting_units.append(uid)

    removed_palaces = sorted(
        pid for pid, cids in by_palace.items() if cids and all(c in excluded for c in cids)
    )
    settled_palaces = {
        pid for pid, cids in by_palace.items() if cids and all(c in compressed for c in cids)
    }
    live_palaces = [pid for pid in all_palaces if pid not in settled_palaces]

    scope = {
        "review_unit_ids": live_units,
        "waiting_unit_ids": waiting_units,
        "palace_ids": live_palaces,
        "removed_palace_ids": removed_palaces,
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
