"""``unit_schedule`` 行 ↔ 引擎排期。"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import UnitScheduleRow
from memory_anki.modules.study_engine import FsrsCard, Intraday, UnitSchedule, as_utc


def _naive(value: datetime | None) -> datetime | None:
    return as_utc(value).replace(tzinfo=None) if value else None


def _aware(value: datetime | None) -> datetime | None:
    return as_utc(value) if value else None


def write_schedule_row(
    session: Session, schedule: UnitSchedule, *, log_seq: int
) -> UnitScheduleRow:
    row = session.get(UnitScheduleRow, schedule.unit_id) or UnitScheduleRow(
        unit_id=schedule.unit_id
    )
    card, intraday = schedule.card, schedule.intraday
    row.due_date = schedule.due_date
    row.has_passed = schedule.has_passed
    row.stage_index = schedule.stage_index
    row.fsrs_stability = card.stability
    row.fsrs_difficulty = card.difficulty
    row.fsrs_state = card.state
    row.fsrs_step = card.step
    row.fsrs_due_at = _naive(card.due_at)
    row.fsrs_last_review = _naive(card.last_review)
    row.intraday_day = intraday.day
    row.intraday_due_at = _naive(intraday.due_at)
    row.intraday_retries = intraday.retries
    row.intraday_step_pending = intraday.step_pending
    row.early_step = schedule.early_step
    row.lapse_original_days = schedule.lapse_original_days
    row.lapse_started_on = schedule.lapse_started_on
    row.last_passed_at = _naive(schedule.last_passed_at)
    row.last_log_seq = log_seq
    session.add(row)
    return row


def read_schedule_row(row: UnitScheduleRow) -> UnitSchedule:
    return UnitSchedule(
        unit_id=row.unit_id,
        due_date=row.due_date,
        has_passed=bool(row.has_passed),
        stage_index=int(row.stage_index or 0),
        card=FsrsCard(
            stability=row.fsrs_stability,
            difficulty=row.fsrs_difficulty,
            state=int(row.fsrs_state or 1),
            step=row.fsrs_step,
            due_at=_aware(row.fsrs_due_at),
            last_review=_aware(row.fsrs_last_review),
        ),
        intraday=Intraday(
            day=row.intraday_day,
            due_at=_aware(row.intraday_due_at),
            retries=int(row.intraday_retries or 0),
            step_pending=bool(row.intraday_step_pending),
        ),
        early_step=row.early_step,
        lapse_original_days=row.lapse_original_days,
        lapse_started_on=row.lapse_started_on,
        last_passed_at=_aware(row.last_passed_at),
    )
