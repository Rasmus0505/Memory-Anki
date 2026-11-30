"""随心刷卡的开始概览 / 昨日回顾 / 本轮小结。

- 今天：待复习、第一次学、近期里程碑 —— 沿用旧概览（读的是排期表，新核心会镜像回去）。
- 昨天：旧版评分记录（新核心每次评分都镜像了一条进去，见 legacy_op_mirror）。
- 本轮：按新刷卡队列算（几个宫殿几个单元、新学/复习、评完多少、还有几张重练在等）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.modules.practice.api import build_freestyle_overview

from .card_flow_service import read_card_session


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
    # 昨天的回顾：新核心的评分已镜像进旧版评分记录（legacy_op_mirror），旧概览直接读得到
    overview = build_freestyle_overview(session, tz_name=tz_name)
    overview["round"] = round_summary(card_session)
    return overview
