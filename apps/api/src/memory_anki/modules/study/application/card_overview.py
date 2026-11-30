"""随心刷卡的开始概览 / 昨日回顾 / 本轮小结。

- 今天：待复习、第一次学、近期里程碑 —— 沿用旧概览（读的是排期表，新核心会镜像回去）。
- 昨天：旧版的评分记录 + 新核心 review_log 里的评分（刷卡、刷题自动入排期），合在一起才完整。
- 本轮：按新刷卡队列算（几个宫殿几个单元、新学/复习、评完多少、还有几张重练在等）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import ReviewLog
from memory_anki.modules.practice.api import build_freestyle_overview

from .card_flow_service import read_card_session

NEW_CORE_SOURCES = ("card", "quiz_auto")


def _review_log_ratings(session: Session, start: datetime, end: datetime) -> list[tuple[str, int]]:
    rows = (
        session.query(ReviewLog)
        .filter(
            ReviewLog.occurred_at >= start,
            ReviewLog.occurred_at < end,
            ReviewLog.source.in_(NEW_CORE_SOURCES),
        )
        .order_by(ReviewLog.seq.asc())
        .all()
    )
    undone = {r.target_event_id for r in rows if r.kind == "undo"}
    return [
        (r.unit_id, int(r.rating or 0))
        for r in rows
        if r.kind == "rating" and r.event_id not in undone and r.rating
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
    overview = build_freestyle_overview(
        session,
        tz_name=tz_name,
        extra_yesterday=lambda start, end: _review_log_ratings(session, start, end),
    )
    overview["round"] = round_summary(card_session)
    return overview
