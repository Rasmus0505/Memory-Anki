"""过渡期：新核心的每次评分，镜像一条旧版「评分操作」记录。

旧版的很多读数（考试总览的复习量与新学数、导图等级条、复习汇总、导出、昨天的回顾）
都只读 review_unit_rating_operations。排期状态已经镜像回 review_unit_states，
评分记录也镜像过去，这些页面就不用逐个改、也不会漏掉新版的评分。

- 每轮每个来源（刷卡 / 刷题自动入排期）一个镜像学习会话：scene 用旧版随心的
  freestyle_unit_review，建好就标记删除（deleted_reason=core_mirror），不出现在学习记录里。
- 每次出现一条已关闭的 encounter；改评分＝旧记录标记 replaced_at、新记录 replaces_operation_id。
- 操作 id 由 review_log 的 event_id 派生，可重放、幂等。
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.misc import StudySession
from memory_anki.infrastructure.db._tables.unit_reviews import (
    ReviewUnitEncounter,
    ReviewUnitRatingOperation,
)
from memory_anki.modules.study_engine.rating import UnitSchedule

MIRROR_SCENE = "freestyle_unit_review"
MIRROR_REASON = "core_mirror"


def mirror_op_id(event_id: str) -> str:
    return "core-" + hashlib.sha1(event_id.encode("utf-8")).hexdigest()[:32]


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def snapshot(schedule: UnitSchedule, *, rating: int | None = None) -> dict[str, Any]:
    card, intraday = schedule.card, schedule.intraday
    return {
        "state": {
            "stage_index": schedule.stage_index,
            "has_passed": schedule.has_passed,
            "due_date": schedule.due_date.isoformat(),
            "last_passed_at": _iso(schedule.last_passed_at),
            "hard_penalized_on": None,
            "fsrs": {
                "stability": card.stability,
                "difficulty": card.difficulty,
                "state": card.state,
                "step": card.step,
                "due_at": _iso(card.due_at),
                "last_review": _iso(card.last_review),
            },
            "intraday": {
                "day": _iso(intraday.day),
                "due_at": _iso(intraday.due_at),
                "retries": intraday.retries,
                "step_pending": intraday.step_pending,
            },
            "early_step": schedule.early_step,
            "lapse_original_days": schedule.lapse_original_days,
            "lapse_started_on": _iso(schedule.lapse_started_on),
        },
        "item": {
            "status": "completed" if rating else "pending",
            "retry_count": 0,
            "hard_count": 0,
            "again_count": 0,
            "final_rating": rating,
            "completed_at": None,
        },
    }


def _mirror_session(session: Session, *, round_id: str, source: str, now: datetime) -> str:
    sid = f"core-{source}-{round_id}"[:64]
    if session.get(StudySession, sid) is None:
        session.add(
            StudySession(
                id=sid,
                session_key=sid,
                status="completed",
                scene=MIRROR_SCENE,
                title="新核心评分镜像",
                started_at=now,
                ended_at=now,
                deleted_at=now,
                deleted_reason=MIRROR_REASON,
            )
        )
        session.flush()
    return sid


def mirror_rating(
    session: Session,
    *,
    source: str,
    round_id: str,
    unit_id: str,
    sequence: int,
    event_id: str,
    rating: int,
    passed: bool,
    before: UnitSchedule,
    after: UnitSchedule,
    replaces_event_id: str | None,
    now: datetime,
) -> None:
    row = session.execute(
        text("SELECT palace_id, revision FROM review_unit_states WHERE id = :id"), {"id": unit_id}
    ).first()
    if row is None:
        return
    sid = _mirror_session(session, round_id=round_id, source=source, now=now)
    op_id = mirror_op_id(event_id)
    if session.get(ReviewUnitRatingOperation, op_id) is not None:
        return
    encounter = (
        session.query(ReviewUnitEncounter)
        .filter(
            ReviewUnitEncounter.study_session_id == sid,
            ReviewUnitEncounter.unit_id == unit_id,
            ReviewUnitEncounter.sequence == sequence,
        )
        .one_or_none()
    )
    if encounter is None:
        encounter = ReviewUnitEncounter(
            id=("core-enc-" + hashlib.sha1(f"{sid}:{unit_id}:{sequence}".encode()).hexdigest())[
                :64
            ],
            study_session_id=sid,
            unit_id=unit_id,
            unit_revision=int(row.revision or 0),
            round_id=round_id,
            sequence=sequence,
            baseline_state_json=json.dumps(snapshot(before), ensure_ascii=False),
            status="closed",
            closed_at=now,
            created_at=now,
            updated_at=now,
        )
        session.add(encounter)
        session.flush()
    replaced_id = mirror_op_id(replaces_event_id) if replaces_event_id else None
    if replaced_id:
        previous = session.get(ReviewUnitRatingOperation, replaced_id)
        if previous is not None and previous.replaced_at is None:
            previous.replaced_at = now
        else:
            replaced_id = None
    session.add(
        ReviewUnitRatingOperation(
            id=op_id,
            encounter_id=encounter.id,
            study_session_id=sid,
            unit_id=unit_id,
            palace_id=int(row.palace_id),
            unit_revision=int(row.revision or 0),
            rating=rating,
            passed=passed,
            retry_after_cards=0,
            before_state_json=json.dumps(snapshot(before), ensure_ascii=False),
            after_state_json=json.dumps(snapshot(after, rating=rating), ensure_ascii=False),
            replaces_operation_id=replaced_id,
            created_at=now,
        )
    )
    encounter.effective_operation_id = op_id
    encounter.selected_rating = rating
    encounter.passed = passed
    encounter.updated_at = now
    session.flush()


def mirror_retraction(
    session: Session,
    *,
    round_id: str,
    unit_id: str,
    event_id: str,
    now: datetime,
) -> None:
    """撤销一条镜像评分：旧操作行标记 undone_at，encounter 退回没有评分。"""
    op_id = mirror_op_id(event_id)
    operation = session.get(ReviewUnitRatingOperation, op_id)
    if operation is None or operation.undone_at is not None:
        return
    operation.undone_at = now
    encounter = session.get(ReviewUnitEncounter, operation.encounter_id)
    if encounter is not None:
        encounter.effective_operation_id = None
        encounter.selected_rating = None
        encounter.passed = None
        encounter.updated_at = now
    session.flush()
