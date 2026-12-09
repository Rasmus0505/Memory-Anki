"""一轮刷题的进度 = 事件按顺序归约出来的结果。

前端只发事件（答了某题、撤销、翻到第几题、删题、跳过宫殿……），服务器按顺序
应用、存一份。每个事件带客户端生成的唯一编号：同一事件重发多少次都只算一次，
所以断网重试、两台设备同时发都不会重复计数，也不需要"版本号冲突重试"。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from typing import Any, Literal

from .quiz_pool import PoolSettings, QuizPool, unique_positive
from .quiz_progress import QuizProgress, rescope

EventKind = Literal[
    "rescoped",
    "answered",
    "answer_undone",
    "moved",
    "excluded",
    "restored",
    "palaces_skipped",
    "palaces_unskipped",
    "cleared",
    "seeded",
]


@dataclass(frozen=True)
class RoundEvent:
    event_id: str
    kind: EventKind
    question_id: int = 0
    index: int = 0
    state: Mapping[str, Any] = field(default_factory=dict)
    palace_ids: tuple[int, ...] = ()
    pool: QuizPool | None = None
    # seeded：迁移或恢复时一次性放入的完整进度
    progress: QuizProgress | None = None
    settings: PoolSettings | None = None


@dataclass(frozen=True)
class QuizRound:
    progress: QuizProgress = field(default_factory=QuizProgress)
    applied_event_ids: frozenset[str] = frozenset()
    # 排除前所在位置，撤销删除时放回原处。
    excluded_positions: Mapping[int, int] = field(default_factory=dict)


def _answered(progress: QuizProgress, event: RoundEvent) -> QuizProgress:
    qid = event.question_id
    if qid not in progress.question_ids:
        return progress
    completed = (
        progress.completed_ids if qid in progress.completed_ids else (*progress.completed_ids, qid)
    )
    return replace(
        progress, completed_ids=completed, states={**progress.states, qid: dict(event.state)}
    )


def _answer_undone(progress: QuizProgress, event: RoundEvent) -> QuizProgress:
    qid = event.question_id
    states = {q: s for q, s in progress.states.items() if q != qid}
    completed = tuple(q for q in progress.completed_ids if q != qid)
    return replace(progress, completed_ids=completed, states=states)


def _moved(progress: QuizProgress, event: RoundEvent) -> QuizProgress:
    if not progress.question_ids:
        return replace(progress, current_index=0)
    index = max(0, min(int(event.index), len(progress.question_ids) - 1))
    return replace(progress, current_index=index)


def _excluded(state: QuizRound, event: RoundEvent) -> QuizRound:
    progress, qid = state.progress, event.question_id
    if qid <= 0 or qid in progress.excluded_ids:
        return state
    position = (
        progress.question_ids.index(qid)
        if qid in progress.question_ids
        else len(progress.question_ids)
    )
    ids = tuple(q for q in progress.question_ids if q != qid)
    index = (
        progress.current_index - 1 if position < progress.current_index else progress.current_index
    )
    next_progress = QuizProgress.normalized(
        **{
            **_fields(progress),
            "question_ids": ids,
            "excluded_ids": (*progress.excluded_ids, qid),
            "current_index": index,
        }
    )
    return replace(
        state,
        progress=next_progress,
        excluded_positions={**state.excluded_positions, qid: position},
    )


def _restored(state: QuizRound, event: RoundEvent) -> QuizRound:
    progress, qid = state.progress, event.question_id
    if qid not in progress.excluded_ids:
        return state
    position = min(
        state.excluded_positions.get(qid, len(progress.question_ids)), len(progress.question_ids)
    )
    ids = (*progress.question_ids[:position], qid, *progress.question_ids[position:])
    index = (
        progress.current_index + 1
        if position <= progress.current_index and progress.question_ids
        else progress.current_index
    )
    next_progress = replace(
        progress,
        question_ids=ids,
        excluded_ids=tuple(q for q in progress.excluded_ids if q != qid),
        current_index=index,
    )
    positions = {q: p for q, p in state.excluded_positions.items() if q != qid}
    return replace(state, progress=next_progress, excluded_positions=positions)


def _fields(progress: QuizProgress) -> dict[str, Any]:
    return {
        "scope_signature": progress.scope_signature,
        "quiz_scope": progress.quiz_scope,
        "seed": progress.seed,
        "question_ids": progress.question_ids,
        "current_index": progress.current_index,
        "completed_ids": progress.completed_ids,
        "states": progress.states,
        "excluded_ids": progress.excluded_ids,
        "skipped_palace_ids": progress.skipped_palace_ids,
        "parked": progress.parked,
    }


def apply(state: QuizRound, event: RoundEvent) -> QuizRound:
    """应用一个事件；已应用过的事件编号直接忽略（幂等）。"""
    if event.event_id in state.applied_event_ids:
        return state
    progress = state.progress
    if event.kind == "rescoped" and event.pool is not None and event.settings is not None:
        next_state = replace(state, progress=rescope(progress, event.pool, event.settings))
    elif event.kind == "answered":
        next_state = replace(state, progress=_answered(progress, event))
    elif event.kind == "answer_undone":
        next_state = replace(state, progress=_answer_undone(progress, event))
    elif event.kind == "moved":
        next_state = replace(state, progress=_moved(progress, event))
    elif event.kind == "excluded":
        next_state = _excluded(state, event)
    elif event.kind == "restored":
        next_state = _restored(state, event)
    elif event.kind == "palaces_skipped":
        skipped = unique_positive([*progress.skipped_palace_ids, *event.palace_ids])
        next_state = replace(state, progress=replace(progress, skipped_palace_ids=tuple(skipped)))
    elif event.kind == "palaces_unskipped":
        drop = set(event.palace_ids)
        remaining = tuple(p for p in progress.skipped_palace_ids if p not in drop)
        next_state = replace(state, progress=replace(progress, skipped_palace_ids=remaining))
    elif event.kind == "seeded" and event.progress is not None:
        next_state = replace(state, progress=event.progress, excluded_positions={})
    elif event.kind == "cleared":
        next_state = replace(
            state, progress=replace(progress, completed_ids=(), states={}, current_index=0)
        )
    else:
        raise ValueError(f"unknown round event: {event.kind}")
    return replace(next_state, applied_event_ids=state.applied_event_ids | {event.event_id})


def fold(events: Iterable[RoundEvent], start: QuizRound | None = None) -> QuizRound:
    state = start or QuizRound()
    for event in events:
        state = apply(state, event)
    return state
