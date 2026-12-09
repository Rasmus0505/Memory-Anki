"""一轮刷题事件与 JSON 互转（写进 ``study_round_event.payload_json``）。"""

from __future__ import annotations

from typing import Any

from .quiz_pool import KINDS, PoolSettings, QuizPool
from .quiz_progress import Parked, QuizProgress
from .quiz_round import RoundEvent


def encode_settings(settings: PoolSettings) -> dict[str, Any]:
    return {
        "range_mode": settings.range_mode,
        "include_ai": settings.include_ai,
        "kinds": sorted(settings.kinds),
        "quiz_scope": settings.quiz_scope,
        "type_order": settings.type_order,
        "nesting": settings.nesting,
        "seed": settings.seed,
        "skip_recent_days": settings.skip_recent_days,
    }


def decode_settings(raw: dict[str, Any]) -> PoolSettings:
    defaults = PoolSettings()
    return PoolSettings(
        range_mode=str(raw.get("range_mode") or defaults.range_mode),
        include_ai=bool(raw.get("include_ai", defaults.include_ai)),
        kinds=frozenset(raw.get("kinds") or KINDS),
        quiz_scope=str(raw.get("quiz_scope") or defaults.quiz_scope),
        type_order=str(raw.get("type_order") or defaults.type_order),
        nesting=str(raw.get("nesting") or defaults.nesting),
        seed=int(raw.get("seed") or 0),
        skip_recent_days=_skip_days(raw.get("skip_recent_days"), defaults.skip_recent_days),
    )


def _skip_days(raw: Any, default: int) -> int:
    if raw is None or raw == "":
        return default
    try:
        return max(0, min(30, int(raw)))
    except (TypeError, ValueError):
        return default


def _states(raw: Any) -> dict[int, dict[str, Any]]:
    source = raw if isinstance(raw, dict) else {}
    return {int(k): dict(v) for k, v in source.items() if isinstance(v, dict) and int(k) > 0}


def encode_progress(progress: QuizProgress) -> dict[str, Any]:
    return {
        "scope_signature": progress.scope_signature,
        "quiz_scope": progress.quiz_scope,
        "seed": progress.seed,
        "question_ids": list(progress.question_ids),
        "current_index": progress.current_index,
        "completed_ids": list(progress.completed_ids),
        "states": {str(k): dict(v) for k, v in progress.states.items()},
        "excluded_ids": list(progress.excluded_ids),
        "skipped_palace_ids": list(progress.skipped_palace_ids),
        "parked": {
            "question_ids": list(progress.parked.question_ids),
            "completed_ids": list(progress.parked.completed_ids),
            "states": {str(k): dict(v) for k, v in progress.parked.states.items()},
        },
    }


def decode_progress(raw: dict[str, Any]) -> QuizProgress:
    parked = raw.get("parked") if isinstance(raw.get("parked"), dict) else {}
    return QuizProgress.normalized(
        scope_signature=raw.get("scope_signature"),
        quiz_scope=raw.get("quiz_scope"),
        seed=raw.get("seed"),
        question_ids=raw.get("question_ids") or [],
        current_index=raw.get("current_index"),
        completed_ids=raw.get("completed_ids") or [],
        states=_states(raw.get("states")),
        excluded_ids=raw.get("excluded_ids") or [],
        skipped_palace_ids=raw.get("skipped_palace_ids") or [],
        parked=Parked(
            question_ids=tuple((parked or {}).get("question_ids") or ()),
            completed_ids=tuple((parked or {}).get("completed_ids") or ()),
            states=_states((parked or {}).get("states")),
        ),
    )


def encode_event(event: RoundEvent) -> dict[str, Any]:
    payload: dict[str, Any] = {"kind": event.kind}
    if event.question_id:
        payload["question_id"] = event.question_id
    if event.kind == "moved":
        payload["index"] = event.index
    if event.state:
        payload["state"] = dict(event.state)
    if event.palace_ids:
        payload["palace_ids"] = list(event.palace_ids)
    if event.pool is not None:
        payload["pool"] = {
            "question_ids": list(event.pool.question_ids),
            "ordered_palace_ids": list(event.pool.ordered_palace_ids),
        }
    if event.settings is not None:
        payload["settings"] = encode_settings(event.settings)
    if event.progress is not None:
        payload["progress"] = encode_progress(event.progress)
    return payload


def decode_event(event_id: str, payload: dict[str, Any]) -> RoundEvent:
    pool_raw = payload.get("pool")
    pool = None
    if isinstance(pool_raw, dict):
        pool = QuizPool(
            question_ids=[int(q) for q in pool_raw.get("question_ids") or []],
            question_palace_ids={},
            kind_counts={},
            in_range_counts={},
            palace_counts={},
            ai_question_count=0,
            pool_palace_ids=[],
            ordered_palace_ids=[int(p) for p in pool_raw.get("ordered_palace_ids") or []],
            unit_scope_active=True,
        )
    settings_raw = payload.get("settings")
    progress_raw = payload.get("progress")
    return RoundEvent(
        event_id=event_id,
        kind=payload["kind"],
        question_id=int(payload.get("question_id") or 0),
        index=int(payload.get("index") or 0),
        state=dict(payload.get("state") or {}),
        palace_ids=tuple(int(p) for p in payload.get("palace_ids") or ()),
        pool=pool,
        settings=decode_settings(settings_raw) if isinstance(settings_raw, dict) else None,
        progress=decode_progress(progress_raw) if isinstance(progress_raw, dict) else None,
    )
