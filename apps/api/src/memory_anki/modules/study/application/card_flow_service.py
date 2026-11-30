"""随心刷卡（新核心）：与刷题共用同一轮的范围；卡片队列由引擎按本轮评分算出。

- 打开：一次返回队列、该从哪张开始、每个单元的导图位置和四个评分按钮的预览；只读。
- 评分：写 review_log（同卡改评分＝后写覆盖），返回新的队列与下一张。
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import ReviewLog, StudyRound
from memory_anki.modules.study_engine import as_utc, preview
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR
from memory_anki.modules.study_engine.card_queue import (
    CardRating,
    build_queue,
    next_open_after,
    open_index,
)
from memory_anki.modules.study_engine.fsrs_card import LEGACY_STAGE_INTERVALS
from memory_anki.modules.study_engine.schedule_codec import decode

from .card_focus import add_palaces_early, focus_info, round_card_unit_ids
from .legacy_import import legacy_unit_schedule
from .quiz_flow_inputs import load_palace_infos, load_trees, load_units, unit_title
from .quiz_flow_service import start_round
from .quiz_round_store import active_round, round_settings
from .unit_rating import (
    apply_card_rating,
    card_event_prefix,
    card_ratings,
    exam_horizon,
    previous_effective,
)

LABELS = {1: "忘记", 2: "困难", 3: "记得", 4: "轻松"}


def _iso(value: datetime | None) -> str | None:
    return as_utc(value).isoformat() if value else None


LEGACY_REAPPEAR_KEY = "legacy_reappear"


def _reappear_of(schedule) -> list[Any] | None:
    due_at = schedule.intraday.due_at
    if not due_at:
        return None
    return ["step" if schedule.intraday.step_pending else "retry", _iso(due_at)]


def legacy_reappear_snapshot(
    session: Session, row: StudyRound, unit_ids: list[str]
) -> dict[str, Any]:
    """旧版本轮评过的卡，当时还挂着的当天复查/重练（冻结一次）。

    不能每次都从单元的当前排期推：新版一评这张重练，当前排期就变了，
    旧评分「产生过重练」这件事会跟着消失，卡也就从队列里掉了。
    已经在新版评过的单元，取它第一次新评分之前的那份排期。
    """
    from sqlalchemy import text

    settings = round_settings(row)
    snapshot = settings.get(LEGACY_REAPPEAR_KEY)
    if isinstance(snapshot, dict):
        return snapshot
    legacy = settings.get("legacy_synced_ratings") or {}
    wanted = [u for u in unit_ids if u in legacy]
    snapshot = {}
    if wanted:
        placeholders = ",".join(f":u{i}" for i in range(len(wanted)))
        rows = session.execute(
            text(f"SELECT * FROM review_unit_states WHERE id IN ({placeholders})"),
            {f"u{i}": uid for i, uid in enumerate(wanted)},
        ).all()
        for r in rows:
            schedule = legacy_unit_schedule(r)
            first = (
                session.query(ReviewLog)
                .filter(
                    ReviewLog.unit_id == str(r.id),
                    ReviewLog.round_id == row.round_id,
                    ReviewLog.source == "card",
                )
                .order_by(ReviewLog.seq.asc())
                .first()
            )
            if first is not None:
                before = (
                    session.query(ReviewLog)
                    .filter(ReviewLog.unit_id == str(r.id), ReviewLog.seq < first.seq)
                    .order_by(ReviewLog.seq.desc())
                    .first()
                )
                if before is not None and before.schedule_json:
                    schedule = decode(json.loads(before.schedule_json))
            snapshot[str(r.id)] = _reappear_of(schedule)
    settings[LEGACY_REAPPEAR_KEY] = snapshot
    row.settings_json = json.dumps(settings, ensure_ascii=False, sort_keys=True)
    session.flush()
    return snapshot


def _legacy_ratings(session: Session, row: StudyRound, unit_ids: list[str]) -> list[CardRating]:
    """迁移来的轮次：旧版本轮已评过的卡算作第 0 次已评；旧版还挂着的当天重练照样出现。"""
    legacy = round_settings(row).get("legacy_synced_ratings") or {}
    snapshot = legacy_reappear_snapshot(session, row, unit_ids)
    result = []
    for uid in unit_ids:
        if uid not in legacy:
            continue
        reappear = snapshot.get(uid)
        kind, at = (reappear[0], datetime.fromisoformat(reappear[1])) if reappear else (None, None)
        result.append(CardRating(uid, 0, int(legacy[uid]), kind, at))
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


def _rated_bases(session: Session, round_id: str, items) -> dict[str, Any]:
    """单元在队列里最后一次出现已评过分时，按钮预览要从「这次评分之前」的排期算，
    这样按钮写的仍是「改评成它会怎样」，而不是在新排期上再评一次。"""
    last = {}
    for item in items:
        last[item.unit_id] = item
    bases: dict[str, Any] = {}
    for unit_id, item in last.items():
        if item.status != "rated":
            continue
        rows = (
            session.query(ReviewLog)
            .filter(
                ReviewLog.unit_id == unit_id,
                ReviewLog.round_id == round_id,
                ReviewLog.source == "card",
            )
            .order_by(ReviewLog.seq.asc())
            .all()
        )
        undone = {r.target_event_id for r in rows if r.kind == "undo"}
        prefix = card_event_prefix(round_id, unit_id, item.occurrence)
        live = [
            r
            for r in rows
            if r.kind == "rating" and r.event_id not in undone and r.event_id.startswith(prefix)
        ]
        if live:
            base = previous_effective(session, unit_id, live[-1].seq)
            if base is not None:
                bases[unit_id] = base
    return bases


def _previews(
    session: Session,
    unit_ids: list[str],
    now: datetime,
    bases: dict[str, Any] | None = None,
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
        base = (bases or {}).get(str(row.id)) or legacy_unit_schedule(row)
        outcomes = preview(base, now=now, horizon=horizon)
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


def _ladder(session: Session, unit_ids: list[str], now: datetime) -> dict[str, dict[str, Any]]:
    """导图工具条上的等级条要用的：等级、间隔、到期日、今天是否到期。"""
    from sqlalchemy import text

    if not unit_ids:
        return {}
    today = DEFAULT_CALENDAR.study_day_of(now).isoformat()
    placeholders = ",".join(f":u{i}" for i in range(len(unit_ids)))
    rows = session.execute(
        text(
            f"SELECT id, stage_index, due_date, has_passed FROM review_unit_states WHERE id IN ({placeholders})"
        ),
        {f"u{i}": uid for i, uid in enumerate(unit_ids)},
    ).all()
    result = {}
    for r in rows:
        stage = max(0, min(int(r.stage_index or 0), len(LEGACY_STAGE_INTERVALS) - 1))
        due_date = str(r.due_date)[:10] if r.due_date else None
        result[str(r.id)] = {
            "stage_index": stage,
            "interval_days": LEGACY_STAGE_INTERVALS[stage],
            "due_date": due_date,
            "due": bool(due_date and due_date <= today),
            "is_new": not bool(r.has_passed),
        }
    return result


def read_card_session(
    session: Session,
    *,
    workspace: str,
    now: datetime,
    focus_palace_ids: list[int] | None = None,
) -> dict[str, Any]:
    row = active_round(session, workspace)
    if row is None:
        row = start_round(session, workspace=workspace, now=now, settle=False)
        session.commit()
    round_ids, sprint_count = round_card_unit_ids(session, row, now)
    units = load_units(session, round_ids)
    ladder = _ladder(session, [u.unit_id for u in units], now)
    # 新学优先：第一次学的卡全部排在复习卡前面（各自保持原顺序）。
    units = sorted(units, key=lambda u: not ladder.get(u.unit_id, {}).get("is_new", False))
    unit_ids = [u.unit_id for u in units]
    palace_ids = sorted({u.region.palace_id for u in units})
    palaces = load_palace_infos(session, palace_ids)
    _, texts = load_trees(session, palace_ids)
    items = _queue(session, row, unit_ids, now)
    if session.dirty:
        session.commit()  # 第一次打开时冻结旧版重练快照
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
                **ladder.get(u.unit_id, {}),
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
        "previews": _previews(session, unit_ids, now, _rated_bases(session, row.round_id, items)),
        "focus": focus_info(session, row, focus_palace_ids) if focus_palace_ids else None,
        "sprint_unit_count": sprint_count,
    }


def read_card_question_badges(session: Session, *, round_id: str, now: datetime) -> dict[str, Any]:
    """导图「关联题目」的本轮角标：每道题取它绑定的知识点本轮最弱的评分；
    「本轮尚未复习」只给还在队列里没评完的知识点的题。新核心的评分已镜像进旧评分记录，
    所以直接复用旧版的判定逻辑。"""
    from memory_anki.modules.memory.public.queries import list_round_unit_ratings
    from memory_anki.modules.practice.api import classify_round_question_badges

    row = session.get(StudyRound, round_id)
    if row is None:
        return {"round_id": round_id, "question_node_ratings": {}, "question_pending_ids": []}
    units = load_units(session, round_card_unit_ids(session, row, now)[0])
    items = _queue(session, row, [u.unit_id for u in units], now)
    open_units = sorted({i.unit_id for i in items if i.status != "rated"})
    ratings, pending = classify_round_question_badges(
        session,
        palace_ids=sorted({u.region.palace_id for u in units}),
        unit_ids=[u.unit_id for u in units],
        waiting_unit_ids=open_units,
        round_ratings=list_round_unit_ratings(session, round_id),
    )
    session.rollback()
    return {"round_id": round_id, "question_node_ratings": ratings, "question_pending_ids": pending}


def add_cards_early(
    session: Session, *, round_id: str, palace_ids: list[int], workspace: str, now: datetime
) -> dict[str, Any]:
    """「提前复习」：这些宫殿里没到期的卡加进本轮刷卡队列，返回新的会话。"""
    row = session.get(StudyRound, round_id)
    if row is None or row.status != "active":
        raise ValueError("round not active")
    added = add_palaces_early(session, row, palace_ids)
    session.commit()
    payload = read_card_session(session, workspace=workspace, now=now, focus_palace_ids=palace_ids)
    payload["added"] = added
    return payload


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
    units = load_units(session, round_card_unit_ids(session, row, now)[0])
    ladder = _ladder(session, [u.unit_id for u in units], now)
    unit_ids = [
        u.unit_id
        for u in sorted(units, key=lambda u: not ladder.get(u.unit_id, {}).get("is_new", False))
    ]
    legacy_reappear_snapshot(session, row, unit_ids)  # 评分改排期之前先冻结
    outcome = apply_card_rating(
        session, unit_id=unit_id, occurrence=occurrence, rating=rating, round_id=round_id, now=now
    )
    session.commit()
    items = _queue(session, row, unit_ids, now)
    return {
        "outcome": outcome,
        "queue": _queue_payload(items),
        "next_index": next_open_after(items, index) if items else None,
        "previews": _previews(session, [unit_id], now, _rated_bases(session, round_id, items)),
        "ladder": _ladder(session, [unit_id], now),
    }
