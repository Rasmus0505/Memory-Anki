"""Application service for the 12.10 new-palace sprint schedule."""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from sqlalchemy import case, func, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session, aliased

from memory_anki.core.time import local_day, utc_now_naive
from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.db._tables.palaces import (
    Palace,
    PalaceQuizQuestion,
    palace_subject_table,
)
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState
from memory_anki.modules.practice.domain.new_palace_sprint import (
    DEFAULT_SPRINT_TARGET_DATE,
    SprintPalaceItem,
    build_sprint_plan_payload,
    schedule_new_palaces_balanced,
)

SPRINT_PLAN_CONFIG_KEY = "freestyle_new_palace_sprint_plan"


def _resolve_today(on_date: str | None, tz_name: str | None) -> date:
    if on_date:
        return date.fromisoformat(on_date)
    return local_day(tz_name)


def _resolve_target_date(target_date: str | None) -> date:
    raw = str(target_date or DEFAULT_SPRINT_TARGET_DATE).strip()
    return date.fromisoformat(raw)


def _chapter_order_paths(session: Session) -> dict[int, tuple[int, ...]]:
    rows = session.query(Chapter.id, Chapter.parent_id, Chapter.sort_order).all()
    meta = {int(cid): (int(pid) if pid is not None else None, int(sort or 0)) for cid, pid, sort in rows}
    paths: dict[int, tuple[int, ...]] = {}

    def _resolve(cid: int, seen: set[int]) -> tuple[int, ...]:
        if cid in paths:
            return paths[cid]
        if cid in seen or cid not in meta:
            return ()
        seen.add(cid)
        parent_id, sort_order = meta[cid]
        prefix = _resolve(parent_id, seen) if parent_id is not None else ()
        path = prefix + (sort_order, cid)
        paths[cid] = path
        return path

    for cid in meta:
        _resolve(cid, set())
    return paths


def _load_palace_items(session: Session) -> dict[int, SprintPalaceItem]:
    chapter_paths = _chapter_order_paths(session)
    # Match the overlay's default exclusion of external AI remediation questions.
    # Invalid/non-object metadata stays eligible, just as the overlay classifier does.
    safe_meta = case(
        (func.json_valid(PalaceQuizQuestion.source_meta_json) == 1, PalaceQuizQuestion.source_meta_json),
        else_="{}",
    )
    source_kind = func.coalesce(func.json_extract(safe_meta, "$.source_kind"), "")
    whitespace = " \t\n\r\v\f\x1c\x1d\x1e\x1f\x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"
    # Aggregate questions before joining subjects: a palace may have several tags.
    question_counts = (
        select(
            PalaceQuizQuestion.palace_id,
            func.count(PalaceQuizQuestion.id).label("question_count"),
            func.sum(case((PalaceQuizQuestion.attempt_count > 0, 1), else_=0)).label(
                "attempted_count"
            ),
        )
        .where(
            PalaceQuizQuestion.deleted_at.is_(None),
            func.trim(source_kind, whitespace) != "external_ai_remediation",
        )
        .group_by(PalaceQuizQuestion.palace_id)
        .subquery()
    )
    fallback_subjects = (
        select(
            palace_subject_table.c.palace_id,
            func.min(palace_subject_table.c.subject_id).label("subject_id"),
        )
        .group_by(palace_subject_table.c.palace_id)
        .subquery()
    )
    chapter_subject = aliased(Subject)
    fallback_subject = aliased(Subject)
    stmt = (
        select(
            Palace.id,
            Palace.title,
            Palace.primary_chapter_id,
            Palace.group_sort_order,
            func.coalesce(chapter_subject.id, fallback_subject.id),
            func.coalesce(chapter_subject.name, fallback_subject.name),
            question_counts.c.question_count,
            question_counts.c.attempted_count,
        )
        .select_from(Palace)
        .join(question_counts, question_counts.c.palace_id == Palace.id)
        .outerjoin(Chapter, Chapter.id == Palace.primary_chapter_id)
        .outerjoin(chapter_subject, chapter_subject.id == Chapter.subject_id)
        .outerjoin(fallback_subjects, fallback_subjects.c.palace_id == Palace.id)
        .outerjoin(fallback_subject, fallback_subject.id == fallback_subjects.c.subject_id)
        .where(Palace.deleted_at.is_(None), Palace.archived == 0)
    )
    items: dict[int, SprintPalaceItem] = {}
    for pid, title, ch_id, grp_sort, sid, sname, q_cnt, att_cnt in session.execute(stmt).all():
        ch_path = chapter_paths.get(int(ch_id), (999999,)) if ch_id is not None else (999999,)
        order_key = ch_path + (int(grp_sort if grp_sort is not None else 999999), int(pid))
        items[int(pid)] = SprintPalaceItem(
            palace_id=int(pid),
            title=str(title or f"宫殿 {pid}"),
            subject_id=int(sid) if sid is not None else None,
            subject_name=str(sname or "未分科"),
            question_count=int(q_cnt or 0),
            attempted_count=int(att_cnt or 0),
            order_key=order_key,
        )
    return items


def _read_saved_plan(session: Session) -> dict[str, Any] | None:
    row = session.query(Config).filter(Config.key == SPRINT_PLAN_CONFIG_KEY).one_or_none()
    if row is None or not row.value:
        return None
    try:
        loaded = json.loads(row.value)
        return loaded if isinstance(loaded, dict) else None
    except json.JSONDecodeError:
        return None


def _write_saved_plan(
    session: Session, plan: dict[str, Any], *, initialize: bool = False
) -> dict[str, Any]:
    encoded = json.dumps(plan, ensure_ascii=False)
    now = utc_now_naive()
    if initialize:
        # The unique key chooses one initial plan across concurrent first requests.
        # Do not commit: API/round callers own the surrounding transaction.
        session.execute(
            insert(Config)
            .values(key=SPRINT_PLAN_CONFIG_KEY, value=encoded, updated_at=now)
            .on_conflict_do_nothing(index_elements=[Config.key])
        )
        saved = _read_saved_plan(session)
        if saved is not None and isinstance(saved.get("days"), list):
            return saved
    row = session.query(Config).filter(Config.key == SPRINT_PLAN_CONFIG_KEY).one_or_none()
    if row is None:
        session.add(Config(key=SPRINT_PLAN_CONFIG_KEY, value=encoded, updated_at=now))
    else:
        row.value = encoded
        row.updated_at = now
    session.flush()
    return plan


def _load_due_review_palaces(
    session: Session,
    *,
    today: date,
    palaces_by_id: dict[int, SprintPalaceItem],
) -> list[dict[str, Any]]:
    stmt = (
        select(
            ReviewUnitState.palace_id,
            func.count(ReviewUnitState.id),
        )
        .where(
            ReviewUnitState.active == 1,
            ReviewUnitState.permanently_removed == 0,
            ReviewUnitState.has_passed == 1,
            ReviewUnitState.due_date <= today,
        )
        .group_by(ReviewUnitState.palace_id)
    )
    due_items: list[tuple[SprintPalaceItem, int]] = []
    for pid, due_cnt in session.execute(stmt).all():
        item = palaces_by_id.get(int(pid))
        if item is None or item.question_count <= 0:
            continue
        due_items.append((item, int(due_cnt or 0)))

    due_items.sort(
        key=lambda pair: (
            pair[0].subject_id or 0,
            pair[0].order_key or (pair[0].palace_id,),
            pair[0].palace_id,
        )
    )
    return [
        {
            "palace_id": item.palace_id,
            "title": item.title,
            "subject_id": item.subject_id,
            "subject_name": item.subject_name,
            "due_unit_count": due_cnt,
            "question_count": item.question_count,
        }
        for item, due_cnt in due_items
    ]


def _attach_due_review(
    payload: dict[str, Any],
    *,
    session: Session,
    today: date,
    palaces_by_id: dict[int, SprintPalaceItem],
) -> dict[str, Any]:
    due_review = _load_due_review_palaces(session, today=today, palaces_by_id=palaces_by_id)
    due_ids = [entry["palace_id"] for entry in due_review]
    combined: list[int] = []
    seen: set[int] = set()
    for pid in due_ids + list(payload.get("launch_palace_ids") or []):
        if pid not in seen:
            seen.add(pid)
            combined.append(pid)
    payload["due_review_palaces"] = due_review
    payload["due_review_palace_ids"] = due_ids
    payload["combined_launch_palace_ids"] = combined
    return payload


def get_or_create_sprint_plan(
    session: Session,
    *,
    on_date: str | None = None,
    tz_name: str | None = None,
    target_date: str | None = None,
) -> dict[str, Any]:
    today = _resolve_today(on_date, tz_name)
    target = _resolve_target_date(target_date)
    palaces_by_id = _load_palace_items(session)
    saved = _read_saved_plan(session)

    if saved is None or not isinstance(saved.get("days"), list):
        new_palaces = [item for item in palaces_by_id.values() if item.attempted_count == 0]
        plan_days = schedule_new_palaces_balanced(
            new_palaces,
            start_date=today,
            target_date=target,
        )
        saved = {
            "target_date": target.isoformat(),
            "created_at": utc_now_naive().isoformat(),
            "days": plan_days,
        }
        saved = _write_saved_plan(session, saved, initialize=True)
    target = _resolve_target_date(saved.get("target_date") or target_date)

    payload = build_sprint_plan_payload(
        plan_days=saved["days"],
        palaces_by_id=palaces_by_id,
        today=today,
        target_date=target,
        created_at=saved.get("created_at"),
    )
    return _attach_due_review(
        payload,
        session=session,
        today=today,
        palaces_by_id=palaces_by_id,
    )


def rebalance_sprint_plan(
    session: Session,
    *,
    on_date: str | None = None,
    tz_name: str | None = None,
    target_date: str | None = None,
) -> dict[str, Any]:
    today = _resolve_today(on_date, tz_name)
    palaces_by_id = _load_palace_items(session)
    saved = _read_saved_plan(session)
    target = _resolve_target_date(target_date or (saved or {}).get("target_date"))

    # Keep completed entries on their original dates, even when finished early.
    completed_by_date: dict[str, list[int]] = {}
    tracked_ids: set[int] = set()
    completed_ids: set[int] = set()
    if saved and isinstance(saved.get("days"), list):
        for entry in saved["days"]:
            day_str = str(entry.get("date") or "")
            for raw_pid in entry.get("palace_ids") or []:
                pid = int(raw_pid)
                tracked_ids.add(pid)
                item = palaces_by_id.get(pid)
                if item is not None and item.completed and pid not in completed_ids:
                    completed_by_date.setdefault(day_str, []).append(pid)
                    completed_ids.add(pid)

    remaining_palaces = [
        item
        for pid, item in palaces_by_id.items()
        if not item.completed and (pid in tracked_ids or item.attempted_count == 0)
    ]
    future_days = schedule_new_palaces_balanced(
        remaining_palaces,
        start_date=today,
        target_date=target,
    )
    merged_days = dict(completed_by_date)
    for entry in future_days:
        merged_days.setdefault(entry["date"], []).extend(entry["palace_ids"])
    new_saved: dict[str, Any] = {
        "target_date": target.isoformat(),
        "created_at": utc_now_naive().isoformat(),
        "days": [
            {"date": day, "palace_ids": ids} for day, ids in sorted(merged_days.items())
        ],
    }
    _write_saved_plan(session, new_saved)
    payload = build_sprint_plan_payload(
        plan_days=new_saved["days"],
        palaces_by_id=palaces_by_id,
        today=today,
        target_date=target,
        created_at=new_saved.get("created_at"),
    )
    return _attach_due_review(
        payload,
        session=session,
        today=today,
        palaces_by_id=palaces_by_id,
    )


def read_active_sprint_launch_palace_ids(
    session: Session,
    *,
    on_date: str | None = None,
    tz_name: str | None = None,
) -> list[int]:
    """Return today's pending + overdue sprint new-palace IDs if a sprint plan is saved."""
    saved = _read_saved_plan(session)
    if saved is None or not isinstance(saved.get("days"), list):
        return []
    today = _resolve_today(on_date, tz_name)
    target = _resolve_target_date(saved.get("target_date"))
    palaces_by_id = _load_palace_items(session)
    payload = build_sprint_plan_payload(
        plan_days=saved["days"],
        palaces_by_id=palaces_by_id,
        today=today,
        target_date=target,
        created_at=saved.get("created_at"),
    )
    return [int(pid) for pid in payload.get("launch_palace_ids") or [] if int(pid) > 0]


__all__ = [
    "SPRINT_PLAN_CONFIG_KEY",
    "get_or_create_sprint_plan",
    "read_active_sprint_launch_palace_ids",
    "rebalance_sprint_plan",
]
