"""随心刷卡的开始概览 / 昨日回顾 / 本轮小结（直接读取新核心 unit_schedule + review_log，兼容历史数据）。"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, tzinfo
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.orm import Session

from memory_anki.core.time import (
    local_calendar_day_bounds_as_utc_naive,
    local_day,
    resolve_local_timezone,
)
from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.study import ReviewLog
from memory_anki.infrastructure.db._tables.unit_reviews import (
    ReviewUnitRatingOperation,
    ReviewUnitState,
)
from memory_anki.modules.memory.api import INTERVAL_DAYS, resolve_unit_definitions

from .card_flow_service import read_card_session

WEAK_AGAIN_RATIO = 0.5
WEAK_LIMIT = 5
RATING_AGAIN = 1
_CHUNK = 400


def _zone(tz_name: str | None) -> tzinfo:
    if not tz_name:
        return resolve_local_timezone()
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"invalid timezone: {tz_name}") from exc


def _chunks(items: list[str]):
    for start in range(0, len(items), _CHUNK):
        yield items[start : start + _CHUNK]


def _states_by_id(session: Session, unit_ids: set[str]) -> dict[str, ReviewUnitState]:
    found: dict[str, ReviewUnitState] = {}
    for part in _chunks(sorted(unit_ids)):
        for row in session.query(ReviewUnitState).filter(ReviewUnitState.id.in_(part)).all():
            found[row.id] = row
    return found


def _palace_titles(session: Session, palace_ids: set[int]) -> dict[int, str]:
    if not palace_ids:
        return {}
    rows = (
        session.query(Palace.id, Palace.title)
        .filter(Palace.id.in_(sorted(palace_ids)))
        .all()
    )
    return {int(pid): title or "" for pid, title in rows}


def _unit_titles(session: Session, palace_ids: set[int]) -> dict[tuple[int, str, str], str]:
    titles: dict[tuple[int, str, str], str] = {}
    for pid in sorted(palace_ids):
        try:
            _, definitions = resolve_unit_definitions(session, pid)
        except ValueError:
            continue
        for item in definitions:
            titles[(pid, item.anchor_uid, item.unit_kind)] = item.title or ""
    return titles


def _active_schedule_rows(session: Session) -> list[tuple[ReviewUnitState, date, bool, int]]:
    rows = (
        session.query(ReviewUnitState)
        .join(Palace, Palace.id == ReviewUnitState.palace_id)
        .filter(
            ReviewUnitState.active.is_(True),
            Palace.deleted_at.is_(None),
            Palace.archived.is_(False),
        )
        .all()
    )
    return [
        (state, state.due_date, bool(state.has_passed), int(state.stage_index or 0))
        for state in rows
        if state.due_date is not None
    ]


def _today_block(
    rows: list[tuple[ReviewUnitState, date, bool, int]], day: date
) -> dict[str, Any]:
    due = [(s.id, s.palace_id) for s, d, _, _ in rows if d <= day]
    overdue = [(s.id, s.palace_id) for s, d, _, _ in rows if d < day]
    new_u = [(s.id, s.palace_id) for s, _, passed, _ in rows if not passed]
    return {
        "due_count": len(due),
        "due_palace_count": len({pid for _, pid in due}),
        "overdue_count": len(overdue),
        "new_unit_count": len(new_u),
        "new_palace_count": len({pid for _, pid in new_u}),
    }


def _yesterday_ratings(session: Session, start: datetime, end: datetime) -> list[tuple[str, int]]:
    log_rows = (
        session.query(
            ReviewLog.unit_id, ReviewLog.rating, ReviewLog.event_id, ReviewLog.kind, ReviewLog.target_event_id
        )
        .filter(ReviewLog.occurred_at >= start, ReviewLog.occurred_at < end)
        .all()
    )
    undone_targets = {
        str(target)
        for (target,) in session.query(ReviewLog.target_event_id)
        .filter(ReviewLog.kind == "undo", ReviewLog.target_event_id.isnot(None))
        .all()
    }
    from_log = [
        (str(uid), int(rating))
        for uid, rating, eid, kind, _ in log_rows
        if kind == "rating" and rating is not None and eid not in undone_targets
    ]
    if from_log:
        return from_log
    # Fallback for historical days prior to study_core switchover
    legacy = (
        session.query(ReviewUnitRatingOperation.unit_id, ReviewUnitRatingOperation.rating)
        .filter(
            ReviewUnitRatingOperation.created_at >= start,
            ReviewUnitRatingOperation.created_at < end,
            ReviewUnitRatingOperation.undone_at.is_(None),
            ReviewUnitRatingOperation.replaced_at.is_(None),
        )
        .all()
    )
    return [(str(uid), int(rating)) for uid, rating in legacy if rating is not None]


def _yesterday_block(session: Session, day: date, zone: tzinfo) -> dict[str, Any]:
    yesterday = day - timedelta(days=1)
    start = local_calendar_day_bounds_as_utc_naive(yesterday, zone)[0]
    end = local_calendar_day_bounds_as_utc_naive(day, zone)[0]
    rows = _yesterday_ratings(session, start, end)
    totals: dict[str, int] = defaultdict(int)
    agains: dict[str, int] = defaultdict(int)
    for unit_id, rating in rows:
        totals[unit_id] += 1
        if rating == RATING_AGAIN:
            agains[unit_id] += 1
    ratios = {uid: agains[uid] / totals[uid] for uid in totals}
    weak_ids = sorted(
        (uid for uid, ratio in ratios.items() if ratio >= WEAK_AGAIN_RATIO),
        key=lambda uid: (-ratios[uid], uid),
    )[:WEAK_LIMIT]
    learned_states = _states_by_id(session, set(totals))
    learned_palace_ids = {state.palace_id for state in learned_states.values()}
    states = _states_by_id(session, set(weak_ids))
    palace_ids = {state.palace_id for state in states.values()}
    titles = _unit_titles(session, palace_ids)
    palace_titles = _palace_titles(session, palace_ids)
    weak_units = []
    for uid in weak_ids:
        state = states.get(uid)
        if state is None:
            continue
        weak_units.append(
            {
                "unit_id": uid,
                "name": titles.get((state.palace_id, state.anchor_uid, state.unit_kind), ""),
                "palace_name": palace_titles.get(state.palace_id, ""),
                "again_ratio": round(ratios[uid], 2),
            }
        )
    return {
        "date": yesterday.isoformat(),
        "learned_units": len(totals),
        "learned_palace_count": len(learned_palace_ids),
        "weak_units": weak_units,
    }


def _next_reviews_block(
    session: Session,
    rows: list[tuple[ReviewUnitState, date, bool, int]],
    day: date,
) -> list[dict[str, Any]]:
    upcoming = sorted(
        [(s, d, stage) for s, d, _, stage in rows if d > day],
        key=lambda item: (item[1], item[0].id),
    )
    palace_ids = {s.palace_id for s, _, _ in upcoming}
    titles = _unit_titles(session, palace_ids)
    palace_titles = _palace_titles(session, palace_ids)
    return [
        {
            "unit_id": state.id,
            "name": titles.get((state.palace_id, state.anchor_uid, state.unit_kind), ""),
            "palace_name": palace_titles.get(state.palace_id, ""),
            "due_date": due_date.isoformat(),
            "interval_days": INTERVAL_DAYS[min(max(stage, 0), len(INTERVAL_DAYS) - 1)],
        }
        for state, due_date, stage in upcoming
    ]


def round_summary(card_session: dict[str, Any]) -> dict[str, Any]:
    units: dict[str, Any] = card_session["units"]
    queue: list[dict[str, Any]] = card_session["queue"]
    by_unit: dict[str, list[dict[str, Any]]] = {}
    for item in queue:
        by_unit.setdefault(item["unit_id"], []).append(item)
    done_units = {
        uid for uid, items in by_unit.items() if all(i["status"] == "rated" for i in items)
    }
    waiting = [i for i in queue if i["status"] == "waiting"]
    open_items = [i for i in queue if i["status"] in ("unrated", "due")]
    remaining_units = {i["unit_id"] for i in queue if i["status"] != "rated"}
    subjects: dict[str, dict[str, Any]] = {}
    for uid, unit in units.items():
        bucket = subjects.setdefault(
            unit.get("subject_name") or "未分学科",
            {"name": unit.get("subject_name") or "未分学科", "done": 0, "total": 0},
        )
        bucket["total"] += 1
        bucket["done"] += int(uid in done_units)
    palaces = {u["palace_id"] for u in units.values()}
    cleared_palaces = {
        pid
        for pid in palaces
        if all(uid in done_units for uid, u in units.items() if u["palace_id"] == pid)
    }
    new_units = [uid for uid, u in units.items() if u.get("is_new")]
    first_rated = [
        i for i in queue if i["occurrence"] == 0 and i["status"] == "rated" and i["rating"]
    ]
    return {
        "round_id": card_session["round"]["round_id"],
        "counts": {
            "palaces": len(palaces),
            "units": len(units),
            "new": len(new_units),
            "review": len(units) - len(new_units),
            "done": len(done_units),
            "remaining": len(open_items),
            "remaining_palaces": len(
                {units[uid]["palace_id"] for uid in remaining_units if uid in units}
            ),
            "remaining_units": len(remaining_units),
            "waiting": len(waiting),
            "passed": sum(1 for i in first_rated if i["rating"] >= 3),
            "forgot": sum(1 for i in first_rated if i["rating"] == 1),
            "cleared_palaces": len(cleared_palaces),
            "sprint": int(card_session.get("sprint_unit_count") or 0),
        },
        "next_waiting_at": min(
            (i["available_at"] for i in waiting if i["available_at"]), default=None
        ),
        "by_subject": sorted(subjects.values(), key=lambda b: b["name"]),
    }


def read_card_overview(
    session: Session, *, workspace: str, now: datetime, tz_name: str | None
) -> dict[str, Any]:
    card_session = read_card_session(session, workspace=workspace, now=now)
    zone = _zone(tz_name)
    day = local_day(tz_name)
    rows = _active_schedule_rows(session)
    return {
        "round": round_summary(card_session),
        "milestones": {"today": day.isoformat(), "groups": [], "overdue_count": 0},
        "today": _today_block(rows, day),
        "yesterday": _yesterday_block(session, day, zone),
        "next_reviews": _next_reviews_block(session, rows, day),
    }
