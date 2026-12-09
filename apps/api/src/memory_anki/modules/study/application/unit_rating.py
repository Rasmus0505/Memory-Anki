"""把一次单元评分写进新核心：``review_log`` 追加一行、刷新 ``unit_schedule``。

过渡期（旧随心刷卡还在用，第 5 阶段才换）：旧表 ``review_unit_states`` 仍是排期的
"当前值"来源，新核心评分后同步写回旧表，让仪表盘、随心、宫殿页看到同一个排期。

同一轮里同一单元被刷题自动评分多次时（比如又答错一题，评分从记得变忘记），
撤销本轮上一次的自动评分再按新评分重排，而不是叠加两次——与旧版"后写覆盖"一致。
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import ReviewLog
from memory_anki.modules.study_engine import as_utc, rate, resolve_horizon
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR
from memory_anki.modules.study_engine.rating import UnitSchedule
from memory_anki.modules.study_engine.schedule_codec import decode, encode

from .legacy_import import legacy_unit_schedule
from .legacy_op_mirror import mirror_rating, mirror_retraction
from .schedule_rows import write_schedule_row


def _naive(value: datetime | None) -> datetime | None:
    return as_utc(value).replace(tzinfo=None) if value else None


def _db_time(value: datetime | None) -> str | None:
    """与 SQLAlchemy DateTime 列相同的文本格式（原生 SQL 写旧表用）。"""
    return _naive(value).strftime("%Y-%m-%d %H:%M:%S.%f") if value else None


def exam_horizon(session: Session, now: datetime):
    row = session.execute(text("SELECT value FROM config WHERE key = 'exam_settings'")).first()
    try:
        settings = json.loads(row[0]) if row and row[0] else {}
    except (TypeError, ValueError):
        settings = {}
    return resolve_horizon(
        exam_date=settings.get("exam_date"),
        sprint_mode=bool(settings.get("sprint_mode")),
        today=DEFAULT_CALENDAR.study_day_of(now),
        review_end=settings.get("review_end_date"),
        intensive_from=settings.get("intensive_from"),
    )


def _legacy_schedule(session: Session, unit_id: str) -> UnitSchedule | None:
    row = session.execute(
        text("SELECT * FROM review_unit_states WHERE id = :id"), {"id": unit_id}
    ).first()
    return legacy_unit_schedule(row) if row is not None else None


def _mirror_to_legacy(session: Session, schedule: UnitSchedule, now: datetime) -> None:
    card, intraday = schedule.card, schedule.intraday
    session.execute(
        text(
            """
            UPDATE review_unit_states SET
              due_date = :due, has_passed = :passed, stage_index = :stage,
              fsrs_stability = :stab, fsrs_difficulty = :diff, fsrs_state = :state,
              fsrs_step = :step, fsrs_due_at = :fdue, fsrs_last_review = :flast,
              intraday_day = :iday, intraday_due_at = :idue, intraday_retries = :iret,
              intraday_step_pending = :ipend, early_step = :early,
              lapse_original_interval_days = :lorig, lapse_started_on = :lstart,
              last_passed_at = COALESCE(:lpass, last_passed_at), updated_at = :now
            WHERE id = :id
            """
        ),
        {
            "id": schedule.unit_id,
            "due": schedule.due_date.isoformat(),
            "passed": schedule.has_passed,
            "stage": schedule.stage_index,
            "stab": card.stability,
            "diff": card.difficulty,
            "state": card.state,
            "step": card.step,
            "fdue": _db_time(card.due_at),
            "flast": _db_time(card.last_review),
            "iday": intraday.day.isoformat() if intraday.day else None,
            "idue": _db_time(intraday.due_at),
            "iret": intraday.retries,
            "ipend": intraday.step_pending,
            "early": schedule.early_step,
            "lorig": schedule.lapse_original_days,
            "lstart": schedule.lapse_started_on.isoformat() if schedule.lapse_started_on else None,
            "lpass": _db_time(schedule.last_passed_at),
            "now": _db_time(now),
        },
    )


def _append(session: Session, **values: Any) -> ReviewLog:
    row = ReviewLog(**values)
    session.add(row)
    session.flush()
    return row


def previous_effective(session: Session, unit_id: str, before_seq: int) -> UnitSchedule | None:
    rows = (
        session.query(ReviewLog)
        .filter(ReviewLog.unit_id == unit_id, ReviewLog.seq < before_seq)
        .order_by(ReviewLog.seq.asc())
        .all()
    )
    undone = {r.target_event_id for r in rows if r.kind == "undo"}
    effective = [r for r in rows if r.kind in ("baseline", "rating") and r.event_id not in undone]
    return decode(json.loads(effective[-1].schedule_json)) if effective else None


def apply_quiz_unit_rating(
    session: Session,
    *,
    unit_id: str,
    rating: int,
    round_id: str,
    now: datetime,
) -> dict[str, Any] | None:
    current = _legacy_schedule(session, unit_id)
    if current is None:
        return None
    previous = (
        session.query(ReviewLog)
        .filter(
            ReviewLog.unit_id == unit_id,
            ReviewLog.round_id == round_id,
            ReviewLog.source == "quiz_auto",
            ReviewLog.kind == "rating",
        )
        .order_by(ReviewLog.seq.desc())
        .first()
    )
    undone_ids = {
        r[0]
        for r in session.query(ReviewLog.target_event_id).filter(
            ReviewLog.unit_id == unit_id, ReviewLog.kind == "undo"
        )
    }
    base = current
    replaced: str | None = None
    if previous is not None and previous.event_id not in undone_ids:
        replaced = previous.event_id
        if previous.rating == rating:
            return {"unit_id": unit_id, "rating": rating, "changed": False}
        if decode(json.loads(previous.schedule_json)) == current:
            # 没有别的地方改过这张卡：撤销本轮上一次自动评分，从它之前的排期重排。
            base = previous_effective(session, unit_id, previous.seq) or current
        _append(
            session,
            event_id=f"undo:{uuid.uuid4().hex}",
            unit_id=unit_id,
            kind="undo",
            source="quiz_auto",
            round_id=round_id,
            target_event_id=previous.event_id,
            occurred_at=_naive(now),
            schedule_json=json.dumps(encode(base), ensure_ascii=False, sort_keys=True),
        )
    elif session.query(ReviewLog.seq).filter(ReviewLog.unit_id == unit_id).first() is None:
        _append(
            session,
            event_id=f"baseline:{unit_id}:{uuid.uuid4().hex[:8]}",
            unit_id=unit_id,
            kind="baseline",
            source="migration",
            occurred_at=_naive(now),
            schedule_json=json.dumps(encode(current), ensure_ascii=False, sort_keys=True),
        )
    outcome = rate(base, rating, now=now, horizon=exam_horizon(session, now))
    log = _append(
        session,
        event_id=f"rating:{uuid.uuid4().hex}",
        unit_id=unit_id,
        kind="rating",
        rating=rating,
        source="quiz_auto",
        round_id=round_id,
        occurred_at=_naive(now),
        schedule_json=json.dumps(encode(outcome.schedule), ensure_ascii=False, sort_keys=True),
    )
    write_schedule_row(session, outcome.schedule, log_seq=log.seq)
    _mirror_to_legacy(session, outcome.schedule, now)
    mirror_rating(
        session,
        source="quiz",
        round_id=round_id,
        unit_id=unit_id,
        sequence=0,
        event_id=log.event_id,
        rating=rating,
        passed=outcome.passed,
        before=base,
        after=outcome.schedule,
        replaces_event_id=replaced,
        now=_naive(now) or now,
    )
    return {
        "unit_id": unit_id,
        "rating": rating,
        "changed": True,
        "due_date": outcome.due_date.isoformat(),
    }


def retract_quiz_unit_rating(
    session: Session,
    *,
    unit_id: str,
    round_id: str,
    now: datetime,
) -> dict[str, Any] | None:
    """撤销本轮对这个单元的自动评分，回到写入之前的排期。

    撤销作答后如果这个单元已经没有任何作答，它就不再该有自动评分：留着旧评分等于
    「我明明把这题做对了，排期却还按我做错算」。这里追加一条 undo 行把本轮最后一条
    自动评分作废，并把它之前的排期写回当前值。
    """
    current = _legacy_schedule(session, unit_id)
    if current is None:
        return None
    previous = (
        session.query(ReviewLog)
        .filter(
            ReviewLog.unit_id == unit_id,
            ReviewLog.round_id == round_id,
            ReviewLog.source == "quiz_auto",
            ReviewLog.kind == "rating",
        )
        .order_by(ReviewLog.seq.desc())
        .first()
    )
    if previous is None:
        return None
    undone_ids = {
        r[0]
        for r in session.query(ReviewLog.target_event_id).filter(
            ReviewLog.unit_id == unit_id, ReviewLog.kind == "undo"
        )
    }
    if previous.event_id in undone_ids:
        return None
    base = (
        previous_effective(session, unit_id, previous.seq) or current
        if decode(json.loads(previous.schedule_json)) == current
        else current
    )
    log = _append(
        session,
        event_id=f"undo:{uuid.uuid4().hex}",
        unit_id=unit_id,
        kind="undo",
        source="quiz_auto",
        round_id=round_id,
        target_event_id=previous.event_id,
        occurred_at=_naive(now),
        schedule_json=json.dumps(encode(base), ensure_ascii=False, sort_keys=True),
    )
    write_schedule_row(session, base, log_seq=log.seq)
    _mirror_to_legacy(session, base, now)
    mirror_retraction(session, round_id=round_id, unit_id=unit_id, event_id=previous.event_id, now=now)
    return {"unit_id": unit_id, "rating": None, "changed": True, "due_date": base.due_date.isoformat()}


def card_event_prefix(round_id: str, unit_id: str, occurrence: int) -> str:
    return f"card:{round_id}:{unit_id}:{occurrence}:"


def apply_card_rating(
    session: Session,
    *,
    unit_id: str,
    occurrence: int,
    rating: int,
    round_id: str,
    now: datetime,
) -> dict[str, Any]:
    """刷卡评分。同一张卡（同一次出现）改评分＝撤销上一次、从它之前的排期重排（后写覆盖）。"""
    current = _legacy_schedule(session, unit_id)
    if current is None:
        raise ValueError("unit not found")
    rows = (
        session.query(ReviewLog)
        .filter(
            ReviewLog.unit_id == unit_id, ReviewLog.round_id == round_id, ReviewLog.source == "card"
        )
        .order_by(ReviewLog.seq.asc())
        .all()
    )
    undone = {r.target_event_id for r in rows if r.kind == "undo"}
    live = [r for r in rows if r.kind == "rating" and r.event_id not in undone]
    prefix = card_event_prefix(round_id, unit_id, occurrence)
    later = card_event_prefix(round_id, unit_id, occurrence + 1)
    if any(r.event_id.startswith(later) for r in live):
        raise ValueError("这张卡的重练已经做过了，之前那次的评分不能再改")
    previous = next((r for r in reversed(live) if r.event_id.startswith(prefix)), None)
    base = current
    if previous is not None:
        if previous.rating == rating:
            return _card_outcome_payload(
                unit_id, rating, decode(json.loads(previous.schedule_json)), now, changed=False
            )
        if decode(json.loads(previous.schedule_json)) == current:
            base = previous_effective(session, unit_id, previous.seq) or current
        _append(
            session,
            event_id=f"undo:{uuid.uuid4().hex}",
            unit_id=unit_id,
            kind="undo",
            source="card",
            round_id=round_id,
            target_event_id=previous.event_id,
            occurred_at=_naive(now),
            schedule_json=json.dumps(encode(base), ensure_ascii=False, sort_keys=True),
        )
    elif session.query(ReviewLog.seq).filter(ReviewLog.unit_id == unit_id).first() is None:
        _append(
            session,
            event_id=f"baseline:{unit_id}:{uuid.uuid4().hex[:8]}",
            unit_id=unit_id,
            kind="baseline",
            source="migration",
            occurred_at=_naive(now),
            schedule_json=json.dumps(encode(current), ensure_ascii=False, sort_keys=True),
        )
    outcome = rate(base, rating, now=now, horizon=exam_horizon(session, now))
    log = _append(
        session,
        event_id=f"{prefix}{uuid.uuid4().hex}",
        unit_id=unit_id,
        kind="rating",
        rating=rating,
        source="card",
        round_id=round_id,
        occurred_at=_naive(now),
        schedule_json=json.dumps(encode(outcome.schedule), ensure_ascii=False, sort_keys=True),
    )
    write_schedule_row(session, outcome.schedule, log_seq=log.seq)
    _mirror_to_legacy(session, outcome.schedule, now)
    mirror_rating(
        session,
        source="card",
        round_id=round_id,
        unit_id=unit_id,
        sequence=occurrence,
        event_id=log.event_id,
        rating=rating,
        passed=outcome.passed,
        before=base,
        after=outcome.schedule,
        replaces_event_id=previous.event_id if previous is not None else None,
        now=_naive(now) or now,
    )
    return _card_outcome_payload(unit_id, rating, outcome.schedule, now, changed=True)


def _card_outcome_payload(
    unit_id: str, rating: int, schedule: UnitSchedule, now: datetime, *, changed: bool
) -> dict[str, Any]:
    due_at = schedule.intraday.due_at
    minutes = None
    if due_at is not None and as_utc(due_at) > as_utc(now):
        minutes = max(1, round((as_utc(due_at) - as_utc(now)).total_seconds() / 60))
    return {
        "unit_id": unit_id,
        "rating": rating,
        "changed": changed,
        "due_date": schedule.due_date.isoformat(),
        "again_in_minutes": minutes,
    }


def card_ratings(session: Session, round_id: str) -> list[dict[str, Any]]:
    """本轮刷卡的有效评分（按先后），供队列计算。"""
    rows = (
        session.query(ReviewLog)
        .filter(ReviewLog.round_id == round_id, ReviewLog.source == "card")
        .order_by(ReviewLog.seq.asc())
        .all()
    )
    undone = {r.target_event_id for r in rows if r.kind == "undo"}
    result = []
    for r in rows:
        if r.kind != "rating" or r.event_id in undone:
            continue
        parts = r.event_id.split(":")
        try:
            occurrence = int(parts[-2])
        except (IndexError, ValueError):
            occurrence = 0
        schedule = decode(json.loads(r.schedule_json))
        due_at = schedule.intraday.due_at
        result.append(
            {
                "unit_id": r.unit_id,
                "occurrence": occurrence,
                "rating": int(r.rating or 0),
                "reappear": ("step" if schedule.intraday.step_pending else "retry")
                if due_at
                else None,
                "reappear_at": due_at,
            }
        )
    return result
