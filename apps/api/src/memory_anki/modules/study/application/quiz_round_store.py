"""一轮刷题的事件读写：读出全部事件折叠成进度；追加事件（编号重复的跳过）。"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import StudyRound, StudyRoundEvent
from memory_anki.modules.study_engine.quiz_codec import decode_event, encode_event
from memory_anki.modules.study_engine.quiz_round import QuizRound, RoundEvent, apply, fold


def active_round(session: Session, workspace: str) -> StudyRound | None:
    return (
        session.query(StudyRound)
        .filter(StudyRound.workspace == workspace, StudyRound.status == "active")
        .one_or_none()
    )


def round_settings(row: StudyRound) -> dict[str, Any]:
    try:
        value = json.loads(row.settings_json or "{}")
    except (TypeError, ValueError):
        value = {}
    return value if isinstance(value, dict) else {}


def round_scope(row: StudyRound) -> dict[str, Any]:
    try:
        value = json.loads(row.scope_json or "{}")
    except (TypeError, ValueError):
        value = {}
    return value if isinstance(value, dict) else {}


def load_quiz_round(session: Session, round_id: str) -> tuple[QuizRound, int]:
    rows = (
        session.query(StudyRoundEvent)
        .filter(StudyRoundEvent.round_id == round_id, StudyRoundEvent.stream == "quiz")
        .order_by(StudyRoundEvent.seq.asc())
        .all()
    )
    events = [decode_event(row.event_id, json.loads(row.payload_json or "{}")) for row in rows]
    last_seq = rows[-1].seq if rows else 0
    return fold(events), last_seq


def known_event_ids(session: Session, event_ids: list[str]) -> set[str]:
    if not event_ids:
        return set()
    rows = (
        session.query(StudyRoundEvent.event_id)
        .filter(StudyRoundEvent.event_id.in_(event_ids))
        .all()
    )
    return {row[0] for row in rows}


def append_events(
    session: Session,
    *,
    round_id: str,
    state: QuizRound,
    events: list[RoundEvent],
    device: str | None,
    now: datetime,
) -> tuple[QuizRound, list[RoundEvent]]:
    """按顺序应用并写入；数据库里已有的事件编号直接跳过（幂等）。"""
    existing = known_event_ids(session, [e.event_id for e in events])
    applied: list[RoundEvent] = []
    for event in events:
        if event.event_id in existing or event.event_id in state.applied_event_ids:
            continue
        state = apply(state, event)
        session.add(
            StudyRoundEvent(
                event_id=event.event_id,
                round_id=round_id,
                stream="quiz",
                kind=event.kind,
                payload_json=json.dumps(encode_event(event), ensure_ascii=False, sort_keys=True),
                device=device,
                created_at=now,
            )
        )
        applied.append(event)
    session.flush()
    return state, applied
