"""Application service for the 12.10 new-palace sprint schedule."""

from __future__ import annotations

import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from typing import Any

from sqlalchemy import case, exists, func, select, text
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session, aliased

from memory_anki.core.time import local_day, utc_now_naive
from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.db._tables.palaces import (
    Palace,
    PalaceQuizQuestion,
    QuizAttemptEvent,
    palace_subject_table,
)
from memory_anki.infrastructure.db._tables.study import QuestionAttempt
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState
from memory_anki.modules.practice.domain.new_palace_sprint import (
    DEFAULT_SPRINT_TARGET_DATE,
    SprintPalaceItem,
    build_sprint_plan_payload,
    rebalance_days,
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


_ITEMS_MEMO = "sprint_palace_items_memo"


@contextmanager
def sprint_items_memo(session: Session) -> Iterator[None]:
    """一次请求里只统计一遍各宫殿的题量/已做数（打开刷题流原来要算 3 遍）。

    只用在「这段时间里不会新增作答」的读请求里；出了这个范围就恢复每次现算。
    """
    if _ITEMS_MEMO in session.info:
        yield
        return
    session.info[_ITEMS_MEMO] = {}
    try:
        yield
    finally:
        session.info.pop(_ITEMS_MEMO, None)


def _load_palace_items(session: Session) -> dict[int, SprintPalaceItem]:
    memo = session.info.get(_ITEMS_MEMO)
    if memo is not None and "items" in memo:
        return memo["items"]
    items = _count_palace_items(session)
    if memo is not None:
        memo["items"] = items
    return items


def _count_palace_items(session: Session) -> dict[int, SprintPalaceItem]:
    chapter_paths = _chapter_order_paths(session)
    # Match the overlay's default exclusion of external AI remediation questions.
    # Invalid/non-object metadata stays eligible, just as the overlay classifier does.
    safe_meta = case(
        (func.json_valid(PalaceQuizQuestion.source_meta_json) == 1, PalaceQuizQuestion.source_meta_json),
        else_="{}",
    )
    source_kind = func.coalesce(func.json_extract(safe_meta, "$.source_kind"), "")
    # 「做过」：题库计数、刷题流做题记录、宫殿刷题记录，任一有就算——刷题流的作答
    # 不一定回写题库的 attempt_count，只看它会把做过的题当成没做。
    answered = (
        (PalaceQuizQuestion.attempt_count > 0)
        | exists().where(QuestionAttempt.question_id == PalaceQuizQuestion.id)
        | exists().where(QuizAttemptEvent.question_id == PalaceQuizQuestion.id)
    )
    whitespace = " \t\n\r\v\f\x1c\x1d\x1e\x1f\x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"
    # Aggregate questions before joining subjects: a palace may have several tags.
    question_counts = (
        select(
            PalaceQuizQuestion.palace_id,
            func.count(PalaceQuizQuestion.id).label("question_count"),
            func.sum(case((answered, 1), else_=0)).label(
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

    new_days = rebalance_days(
        list((saved or {}).get("days") or []),
        palaces_by_id=palaces_by_id,
        today=today,
        target_date=target,
    )
    new_saved: dict[str, Any] = {
        "target_date": target.isoformat(),
        "created_at": utc_now_naive().isoformat(),
        "days": new_days,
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


def ensure_daily_sprint_rebalance(session: Session, *, on_date: str) -> bool:
    """每个学习日第一次用到冲刺计划时自动「重排剩余」一次。

    已学完的宫殿留在原日期；没学完的和之后新加的新宫殿，从今天起平均摊到截止日。
    这样落后时不会把前几天没做完的全部堆进今天，也不需要手动点重排。
    只 flush，不 commit：调用方掌握事务。
    """
    saved = _read_saved_plan(session)
    if saved is None or not isinstance(saved.get("days"), list):
        return False
    today = date.fromisoformat(on_date)
    target = _resolve_target_date(saved.get("target_date"))
    if saved.get("rebalanced_on") == on_date or today > target:
        return False
    new_days = rebalance_days(
        list(saved["days"]),
        palaces_by_id=_load_palace_items(session),
        today=today,
        target_date=target,
    )
    _write_saved_plan(session, {**saved, "days": new_days, "rebalanced_on": on_date})
    return True


def read_sprint_learned_palace_ids(session: Session) -> list[int]:
    """冲刺计划里已经学完（每道题都做过）的新宫殿。"""
    saved = _read_saved_plan(session)
    if saved is None or not isinstance(saved.get("days"), list):
        return []
    items = _load_palace_items(session)
    result: list[int] = []
    for entry in saved["days"]:
        for raw in entry.get("palace_ids") or []:
            item = items.get(int(raw))
            if item is not None and item.completed and item.palace_id not in result:
                result.append(item.palace_id)
    return result


def read_sprint_pace(session: Session, *, on_date: str) -> dict[str, Any] | None:
    """「按现在的速度，能不能在截止日前学完」：剩余题量、每天需要、近几天实际速度、预计完成日。"""
    saved = _read_saved_plan(session)
    if saved is None or not isinstance(saved.get("days"), list):
        return None
    from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR

    today = date.fromisoformat(on_date)
    target = _resolve_target_date(saved.get("target_date"))
    items = _load_palace_items(session)
    planned = {
        int(pid)
        for entry in saved["days"]
        for pid in entry.get("palace_ids") or []
        if int(pid) in items and items[int(pid)].question_count > 0
    }
    total = sum(items[pid].question_count for pid in planned)
    learned = sum(min(items[pid].attempted_count, items[pid].question_count) for pid in planned)
    remaining = max(0, total - learned)
    days_left = max(0, (target - today).days + 1)
    need_per_day = -(-remaining // days_left) if days_left else remaining

    # 近几天的速度：截止今天之前最多 3 个学习日里「第一次做」的计划内题目数。
    created = str(saved.get("created_at") or "")[:10]
    try:
        started = date.fromisoformat(created)
    except ValueError:
        started = today
    window = max(0, min(3, (today - started).days))
    recent = 0
    if planned and window:
        start_at = DEFAULT_CALENDAR.day_start(date.fromordinal(today.toordinal() - window))
        end_at = DEFAULT_CALENDAR.day_start(today)
        ids = ",".join(str(pid) for pid in sorted(planned))
        recent = int(
            session.execute(
                text(
                    f"""
                    SELECT COUNT(*) FROM (
                      SELECT q.id, MIN(t.at) AS first_at FROM palace_quiz_questions q
                      JOIN (
                        SELECT question_id, answered_at AS at FROM question_attempt
                        UNION ALL
                        SELECT question_id, created_at AS at FROM quiz_attempt_events
                      ) t ON t.question_id = q.id
                      WHERE q.deleted_at IS NULL AND q.palace_id IN ({ids})
                      GROUP BY q.id
                    ) f WHERE f.first_at >= :start AND f.first_at < :end
                    """
                ),
                {
                    "start": _utc_text(start_at),
                    "end": _utc_text(end_at),
                },
            ).scalar()
            or 0
        )
    pace_per_day = recent / window if window else 0.0
    projected: str | None = None
    if remaining == 0:
        projected = today.isoformat()
    elif pace_per_day > 0:
        days_needed = -(-remaining // max(1, int(pace_per_day)))
        projected = date.fromordinal(today.toordinal() + days_needed - 1).isoformat()
    return {
        "target_date": target.isoformat(),
        "days_left": days_left,
        "total_questions": total,
        "learned_questions": learned,
        "remaining_questions": remaining,
        "need_per_day": need_per_day,
        "recent_per_day": round(pace_per_day),
        "recent_window_days": window,
        "projected_finish": projected,
        "on_track": remaining == 0 or (projected is not None and projected <= target.isoformat()),
        # 过了截止日：新学结束，只复习（没学完的不再塞进来）
        "ended": today > target,
    }


def _utc_text(value: Any) -> str:
    """与 SQLAlchemy 写入的 naive UTC 时间同格式，便于文本比较。"""
    from datetime import UTC

    return value.astimezone(UTC).replace(tzinfo=None).strftime("%Y-%m-%d %H:%M:%S.%f")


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
    if today > target:
        # 新学到截止日为止：之后只复习，没学完的新宫殿不再塞进来。
        return []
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
    "ensure_daily_sprint_rebalance",
    "read_sprint_learned_palace_ids",
    "read_sprint_pace",
    "rebalance_sprint_plan",
]
