"""刷题进度跟着做题池走：范围变了，做过的题不丢。

- 同一范围、同一批题：保留你当前的顺序和位置，只刷新统计。
- 范围变了：本范围里已做的题排在最前，没做的按新顺序接在后面，位置落到第一道
  没做的题；移出范围但做过的题"停放"起来，范围再变回来时原样回来。
- 被你删掉（排除）的题永远不再出现。
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from .quiz_pool import (
    KINDS,
    NEST_PALACE_THEN_TYPE,
    SCOPE_CROSS,
    SCOPE_SINGLE,
    TYPE_INTERLEAVE,
    TYPE_OBJECTIVE_FIRST,
    TYPE_SUBJECTIVE_FIRST,
    PoolSettings,
    QuizPool,
    unique_positive,
)

State = Mapping[str, Any]


@dataclass(frozen=True)
class Parked:
    question_ids: tuple[int, ...] = ()
    completed_ids: tuple[int, ...] = ()
    states: Mapping[int, State] = field(default_factory=dict)


@dataclass(frozen=True)
class QuizProgress:
    scope_signature: str = ""
    quiz_scope: str = SCOPE_CROSS
    seed: int = 0
    question_ids: tuple[int, ...] = ()
    current_index: int = 0
    completed_ids: tuple[int, ...] = ()
    states: Mapping[int, State] = field(default_factory=dict)
    excluded_ids: tuple[int, ...] = ()
    skipped_palace_ids: tuple[int, ...] = ()
    parked: Parked = field(default_factory=Parked)

    @classmethod
    def normalized(cls, **values: Any) -> QuizProgress:
        excluded = tuple(unique_positive(values.get("excluded_ids") or ()))
        question_ids = tuple(
            q for q in unique_positive(values.get("question_ids") or ()) if q not in set(excluded)
        )
        visible = set(question_ids)
        completed = tuple(
            q for q in unique_positive(values.get("completed_ids") or ()) if q in visible
        )
        index = int(values.get("current_index") or 0)
        index = max(0, min(index, len(question_ids) - 1)) if question_ids else 0
        parked: Parked = values.get("parked") or Parked()
        parked_ids = tuple(q for q in unique_positive(parked.question_ids) if q not in visible)
        parked_set = set(parked_ids)
        scope = str(values.get("quiz_scope") or SCOPE_CROSS)
        return cls(
            scope_signature=str(values.get("scope_signature") or ""),
            quiz_scope=scope if scope in (SCOPE_CROSS, SCOPE_SINGLE) else SCOPE_CROSS,
            seed=max(0, int(values.get("seed") or 0)),
            question_ids=question_ids,
            current_index=index,
            completed_ids=completed,
            states={q: dict(s) for q, s in (values.get("states") or {}).items() if q in visible},
            excluded_ids=excluded,
            skipped_palace_ids=tuple(unique_positive(values.get("skipped_palace_ids") or ())),
            parked=Parked(
                question_ids=parked_ids,
                completed_ids=tuple(
                    q for q in unique_positive(parked.completed_ids) if q in parked_set
                ),
                states={q: dict(s) for q, s in parked.states.items() if q in parked_set},
            ),
        )


def scope_signature(palace_ids: Sequence[int], settings: PoolSettings) -> str:
    """这一池题的"身份"：宫殿集合 + 影响出题与顺序的设置。"""
    kinds = [kind for kind in KINDS if kind in settings.kinds] or list(KINDS)
    type_order = settings.type_order
    if type_order not in {TYPE_INTERLEAVE, TYPE_OBJECTIVE_FIRST, TYPE_SUBJECTIVE_FIRST}:
        type_order = TYPE_INTERLEAVE
    nesting = (
        settings.nesting
        if settings.nesting in {NEST_PALACE_THEN_TYPE, "type_then_palace"}
        else NEST_PALACE_THEN_TYPE
    )
    return json.dumps(
        {
            "palace_ids": sorted({int(p) for p in palace_ids if int(p) > 0}),
            "quiz_scope": str(settings.quiz_scope or SCOPE_CROSS),
            "overlay_question_kinds": kinds,
            "overlay_type_order": type_order,
            "overlay_type_palace_nesting": nesting,
            "overlay_include_ai_questions": bool(settings.include_ai),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )


def rescope(previous: QuizProgress, pool: QuizPool, settings: PoolSettings) -> QuizProgress:
    """把新算出的做题池合进已有进度。"""
    signature = scope_signature(pool.ordered_palace_ids, settings)
    quiz_scope = (
        settings.quiz_scope if settings.quiz_scope in (SCOPE_CROSS, SCOPE_SINGLE) else SCOPE_CROSS
    )
    seed = max(0, int(settings.seed))
    excluded = set(previous.excluded_ids)
    ordered = [q for q in unique_positive(pool.question_ids) if q not in excluded]
    same_scope = (
        previous.scope_signature == signature
        and previous.quiz_scope == quiz_scope
        and previous.seed == seed
    )
    if same_scope and set(previous.question_ids) == set(ordered):
        return previous

    all_completed = unique_positive([*previous.parked.completed_ids, *previous.completed_ids])
    all_states = {**previous.parked.states, **previous.states}
    ordered_set = set(ordered)
    in_scope_completed = [q for q in all_completed if q in ordered_set]
    done = set(in_scope_completed)
    merged = in_scope_completed + [q for q in ordered if q not in done]
    progressed = set(all_completed) | set(all_states)
    known = unique_positive([*previous.parked.question_ids, *previous.question_ids])
    parked_ids = [q for q in known if q not in ordered_set and q in progressed]
    parked_set = set(parked_ids)
    current = next((i for i, q in enumerate(merged) if q not in done), 0)
    return QuizProgress.normalized(
        scope_signature=signature,
        quiz_scope=quiz_scope,
        seed=seed,
        question_ids=merged,
        current_index=current,
        completed_ids=in_scope_completed,
        states={q: s for q, s in all_states.items() if q in set(merged)},
        excluded_ids=previous.excluded_ids,
        skipped_palace_ids=previous.skipped_palace_ids,
        parked=Parked(
            question_ids=tuple(parked_ids),
            completed_ids=tuple(q for q in all_completed if q in parked_set),
            states={q: s for q, s in all_states.items() if q in parked_set},
        ),
    )


__all__ = ["Parked", "QuizProgress", "rescope", "scope_signature"]
