"""随心刷卡（新核心）：与刷题共用同一轮的范围；卡片队列由引擎按本轮评分算出。

- 打开：一次返回队列、该从哪张开始、每个单元的导图位置和四个评分按钮的预览；只读。
- 评分：写 review_log（同卡改评分＝后写覆盖），返回新的队列与下一张。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import StudyRound
from memory_anki.modules.study_engine import as_utc, preview
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR
from memory_anki.modules.study_engine.card_queue import (
    CardRating,
    build_queue,
    next_open_after,
    open_index,
)

from .legacy_import import legacy_unit_schedule
from .quiz_flow_inputs import load_palace_infos, load_trees, load_units, unit_title
from .quiz_flow_service import start_round
from .quiz_round_store import active_round, round_scope, round_settings
from .unit_rating import apply_card_rating, card_ratings, exam_horizon

LABELS = {1: "忘记", 2: "困难", 3: "记得", 4: "轻松"}


def _iso(value: datetime | None) -> str | None:
    return as_utc(value).isoformat() if value else None


def _legacy_ratings(session: Session, row: StudyRound, unit_ids: list[str]) -> list[CardRating]:
    """迁移来的轮次：旧版本轮已评过的卡算作第 0 次已评；旧版还挂着的当天重练照样出现。"""
    from sqlalchemy import text

    legacy = round_settings(row).get("legacy_synced_ratings") or {}
    wanted = [u for u in unit_ids if u in legacy]
    if not wanted:
        return []
    placeholders = ",".join(f":u{i}" for i in range(len(wanted)))
    rows = session.execute(
        text(f"SELECT * FROM review_unit_states WHERE id IN ({placeholders})"),
        {f"u{i}": uid for i, uid in enumerate(wanted)},
    ).all()
    result = []
    for r in rows:
        schedule = legacy_unit_schedule(r)
        due_at = schedule.intraday.due_at
        reappear = ("step" if schedule.intraday.step_pending else "retry") if due_at else None
        result.append(CardRating(str(r.id), 0, int(legacy[str(r.id)]), reappear, due_at))
    return result


def _queue(session: Session, row: StudyRound, unit_ids: list[str], now: datetime):
    ratings = _legacy_ratings(session, row, unit_ids) + [
        CardRating(r["unit_id"], r["occurrence"], r["rating"], r["reappear"], r["reappear_at"])
        for r in card_ratings(session, row.round_id)
    ]
    return build_queue(unit_ids, ratings, now=now)


def _queue_payload(items) -> list[dict[str, Any]]:
    return [
        {
            "unit_id": item.unit_id,
            "occurrence": item.occurrence,
            "kind": item.kind,
            "status": item.status,
            "rating": item.rating,
            "available_at": _iso(item.available_at),
        }
        for item in items
    ]


def _previews(
    session: Session, unit_ids: list[str], now: datetime
) -> dict[str, list[dict[str, Any]]]:
    from sqlalchemy import text

    if not unit_ids:
        return {}
    horizon = exam_horizon(session, now)
    placeholders = ",".join(f":u{i}" for i in range(len(unit_ids)))
    rows = session.execute(
        text(f"SELECT * FROM review_unit_states WHERE id IN ({placeholders})"),
        {f"u{i}": uid for i, uid in enumerate(unit_ids)},
    ).all()
    today = DEFAULT_CALENDAR.study_day_of(now)
    result: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        outcomes = preview(legacy_unit_schedule(row), now=now, horizon=horizon)
        result[str(row.id)] = [
            {
                "rating": o.rating,
                "label": LABELS[o.rating],
                "due_date": o.due_date.isoformat(),
                "days": max(0, (o.due_date - today).days),
                "again_in_minutes": o.retry_after_minutes,
                "again_kind": o.intraday_kind,
            }
            for o in outcomes
        ]
    return result


def read_card_session(session: Session, *, workspace: str, now: datetime) -> dict[str, Any]:
    row = active_round(session, workspace)
    if row is None:
        row = start_round(session, workspace=workspace, now=now, settle=False)
        session.commit()
    scope = round_scope(row)
    units = load_units(session, [str(u) for u in scope.get("review_unit_ids") or []])
    unit_ids = [u.unit_id for u in units]
    palace_ids = sorted({u.region.palace_id for u in units})
    palaces = load_palace_infos(session, palace_ids)
    _, texts = load_trees(session, palace_ids)
    items = _queue(session, row, unit_ids, now)
    return {
        "round": {"round_id": row.round_id, "workspace": row.workspace},
        "units": {
            u.unit_id: {
                "unit_id": u.unit_id,
                "palace_id": u.region.palace_id,
                "palace_title": palaces[u.region.palace_id].title
                if u.region.palace_id in palaces
                else "",
                "subject_name": palaces[u.region.palace_id].subject_name
                if u.region.palace_id in palaces
                else "",
                "anchor_uid": u.region.anchor_uid,
                "node_uids": list(u.region.node_uids),
                "title": unit_title(
                    u,
                    texts.get(u.region.palace_id, {}),
                    palaces[u.region.palace_id].title if u.region.palace_id in palaces else "",
                ),
            }
            for u in units
        },
        "queue": _queue_payload(items),
        "open_index": open_index(items) if items else 0,
        "previews": _previews(session, unit_ids, now),
    }


def rate_card(
    session: Session,
    *,
    round_id: str,
    unit_id: str,
    occurrence: int,
    rating: int,
    index: int,
    now: datetime,
) -> dict[str, Any]:
    if rating not in LABELS:
        raise ValueError("rating must be 1-4")
    row = session.get(StudyRound, round_id)
    if row is None or row.status != "active":
        raise ValueError("round not active")
    legacy = round_settings(row).get("legacy_synced_ratings") or {}
    if (
        occurrence == 0
        and unit_id in legacy
        and not any(
            r["unit_id"] == unit_id and r["occurrence"] == 0
            for r in card_ratings(session, round_id)
        )
    ):
        raise ValueError("这张卡在旧版里已经评过分，新版不能再改（会叠加两次）；它的重练卡照常可做")
    outcome = apply_card_rating(
        session, unit_id=unit_id, occurrence=occurrence, rating=rating, round_id=round_id, now=now
    )
    session.commit()
    scope = round_scope(row)
    unit_ids = [
        u.unit_id for u in load_units(session, [str(u) for u in scope.get("review_unit_ids") or []])
    ]
    items = _queue(session, row, unit_ids, now)
    return {
        "outcome": outcome,
        "queue": _queue_payload(items),
        "next_index": next_open_after(items, index) if items else None,
        "previews": _previews(session, [unit_id], now),
    }
