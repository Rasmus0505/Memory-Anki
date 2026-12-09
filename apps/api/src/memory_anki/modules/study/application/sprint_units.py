"""考研冲刺：新宫殿 → 按主干分支的复习单元 → FSRS。

刷题流里学新宫殿，对错要能进 FSRS，学完才会按遗忘安排复习。这里负责：

- 新宫殿还没有复习单元时，按一级分支打永久标记，每个分支一个单元、单独评分；
- 老的「整宫一个单元」一次性拆成按分支（进度按重叠继承）；
- 补评：前几天已经做过题、却从没进过 FSRS 的分支，用每道题最近一次的对错评一次分；
- 复习收尾：排到收尾日之后的单元拉回收尾前一周内。

所有写入都走现成入口（编辑器保存 + 单元调和、``apply_quiz_unit_rating``），不另造排期。
"""

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR
from memory_anki.modules.study_engine.quiz_units import rate_unit

from .unit_rating import apply_quiz_unit_rating, exam_horizon

BRANCH_UNITS_FLAG = "quiz_flow_branch_units_v1"


def active_unit_ids(session: Session, palace_id: int) -> list[str]:
    rows = session.execute(
        text(
            "SELECT id FROM review_unit_states WHERE palace_id = :pid AND active = 1"
            " AND permanently_removed = 0 ORDER BY topology_order, id"
        ),
        {"pid": palace_id},
    ).all()
    return [str(r[0]) for r in rows]


def _mark_branches(session: Session, palace_id: int) -> None:
    from memory_anki.infrastructure.db._tables.palaces import Palace
    from memory_anki.modules.content.public.commands import mark_palace_branches_permanent

    palace = session.get(Palace, palace_id)
    if palace is None or palace.deleted_at is not None or palace.archived:
        return
    try:
        mark_palace_branches_permanent(session, palace)
    except ValueError:
        session.rollback()


def _branch_uids(session: Session, palace_id: int) -> list[str]:
    raw = session.execute(text("SELECT editor_doc FROM palaces WHERE id = :pid"), {"pid": palace_id}).scalar()
    try:
        children = (json.loads(raw or "{}").get("root") or {}).get("children") or []
    except (TypeError, ValueError, AttributeError):
        return []
    uids = []
    for child in children:
        data = child.get("data") if isinstance(child, dict) else None
        uid = (data or {}).get("uid") or (data or {}).get("id")
        if uid:
            uids.append(str(uid))
    return uids


def _has_removed_branch(session: Session, palace_id: int) -> bool:
    """你曾经把某个一级分支「永久移除」：尊重这个决定，这座宫殿不按分支拆。"""
    branches = _branch_uids(session, palace_id)
    if not branches:
        return False
    removed = {
        str(r[0])
        for r in session.execute(
            text(
                "SELECT anchor_uid FROM review_unit_states"
                " WHERE palace_id = :pid AND permanently_removed = 1"
            ),
            {"pid": palace_id},
        ).all()
    }
    return bool(removed.intersection(branches))


def _mark_root(session: Session, palace_id: int) -> None:
    from memory_anki.infrastructure.db._tables.palaces import Palace
    from memory_anki.modules.content.public.commands import mark_palace_root_permanent

    palace = session.get(Palace, palace_id)
    if palace is None or palace.deleted_at is not None or palace.archived:
        return
    try:
        mark_palace_root_permanent(session, palace)
    except ValueError:
        session.rollback()


def ensure_units(session: Session, palace_id: int) -> list[str]:
    """新宫殿没有复习单元（导图没打标记）：按一级分支打标记，每个分支一个单元。

    分支被你永久移除过、或按分支切不出单元时，退回整座宫殿一个单元——总之一定能进 FSRS。
    """
    units = active_unit_ids(session, palace_id)
    if units:
        return units
    if not _has_removed_branch(session, palace_id):
        _mark_branches(session, palace_id)
        units = active_unit_ids(session, palace_id)
    if not units:
        _mark_root(session, palace_id)
        units = active_unit_ids(session, palace_id)
    return units


def split_whole_palace_units_once(session: Session) -> int:
    """一次性：把「整座宫殿一个单元」（根节点标记）的宫殿拆成按一级分支。"""
    flag = session.execute(text("SELECT value FROM config WHERE key = :k"), {"k": BRANCH_UNITS_FLAG}).first()
    if flag is not None:
        return 0
    palace_ids = [
        int(r[0])
        for r in session.execute(
            text(
                "SELECT DISTINCT palace_id FROM review_unit_states"
                " WHERE active = 1 AND permanently_removed = 0 AND unit_kind = 'palace'"
            )
        ).all()
    ]
    for pid in palace_ids:
        if _has_removed_branch(session, pid):
            continue
        _mark_branches(session, pid)
        if not active_unit_ids(session, pid):
            _mark_root(session, pid)
    session.execute(
        text("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (:k, :v, CURRENT_TIMESTAMP)"),
        {"k": BRANCH_UNITS_FLAG, "v": json.dumps({"split_palaces": len(palace_ids)})},
    )
    session.commit()
    return len(palace_ids)


def latest_results(session: Session, question_ids: list[int]) -> dict[int, bool]:
    """每道题最近一次作答的对错（刷题流 + 宫殿刷题两种记录取最新）。"""
    if not question_ids:
        return {}
    ids = ",".join(str(int(q)) for q in question_ids)
    rows = session.execute(
        text(
            f"""
            SELECT question_id, correct FROM (
              SELECT question_id, correct, answered_at AS at FROM question_attempt
              WHERE question_id IN ({ids}) AND correct IS NOT NULL
              UNION ALL
              SELECT question_id, is_correct AS correct, created_at AS at FROM quiz_attempt_events
              WHERE question_id IN ({ids}) AND is_correct IS NOT NULL
            ) ORDER BY at
            """
        )
    ).all()
    return {int(r[0]): bool(r[1]) for r in rows}


_ROOT_CACHE: dict[int, tuple[Any, str | None]] = {}


def _root_uid(session: Session, palace_id: int) -> str | None:
    raw = session.execute(text("SELECT editor_doc FROM palaces WHERE id = :pid"), {"pid": palace_id}).scalar()
    cached = _ROOT_CACHE.get(palace_id)
    if cached is not None and cached[0] == raw:
        return cached[1]  # 导图没改就不再整份解析
    try:
        data = (json.loads(raw or "{}").get("root") or {}).get("data") or {}
    except (TypeError, ValueError, AttributeError):
        data = {}
    uid = data.get("uid") or data.get("id")
    result = str(uid) if uid else None
    _ROOT_CACHE[palace_id] = (raw, result)
    return result


def _unit_questions(session: Session, palace_id: int) -> dict[str, list[int]]:
    """单元 → 题目：与刷题流同一规则（题绑在单元的节点上；只绑根节点的题算进每个单元）。"""
    units = session.execute(
        text(
            "SELECT id, node_uids_json FROM review_unit_states"
            " WHERE palace_id = :pid AND active = 1 AND permanently_removed = 0"
        ),
        {"pid": palace_id},
    ).all()
    own: dict[int, set[str]] = {}
    for qid, node_uid in session.execute(
        text(
            "SELECT b.question_id, b.node_uid FROM palace_quiz_question_node_bindings b"
            " JOIN palace_quiz_questions q ON q.id = b.question_id"
            " WHERE q.palace_id = :pid AND q.deleted_at IS NULL"
        ),
        {"pid": palace_id},
    ).all():
        own.setdefault(int(qid), set()).add(str(node_uid))
    root = _root_uid(session, palace_id)
    result: dict[str, list[int]] = {}
    for unit_id, members_json in units:
        try:
            members = {str(u) for u in json.loads(members_json or "[]")}
        except (TypeError, ValueError):
            members = set()
        result[str(unit_id)] = [
            qid for qid, nodes in own.items() if (root and nodes == {root}) or nodes & members
        ]
    return result


def _never_rated_units(session: Session, palace_id: int) -> set[str]:
    """这座宫殿里还从没评过分的单元（与 ``_never_rated`` 同一判断，一次查完）。"""
    rows = session.execute(
        text(
            "SELECT u.id FROM review_unit_states u"
            " WHERE u.palace_id = :pid AND u.active = 1 AND u.permanently_removed = 0"
            " AND COALESCE(u.has_passed, 0) = 0 AND COALESCE(u.fsrs_last_review, '') = ''"
            " AND NOT EXISTS (SELECT 1 FROM review_log l WHERE l.unit_id = u.id AND l.kind = 'rating')"
        ),
        {"pid": palace_id},
    ).all()
    return {str(r[0]) for r in rows}


def backfill_answered(
    session: Session, *, round_id: str, palace_ids: list[int], strict: bool, now: datetime
) -> int:
    """前几天在新宫殿上做过的题补进 FSRS：每个从没评过分的分支，按最近一次对错评一次。

    规则与刷题流自动评分相同（全部做过或出现错题即可评分）；还没做到可评分的分支保持新学状态，
    它们照样按到期出现在每天的轮里。返回这次评分的单元数。
    """
    rated = 0
    for pid in palace_ids:
        ensure_units(session, pid)
        pending = _never_rated_units(session, pid)
        if not pending:
            continue  # 每个分支都评过了：每次打开刷题流都不用再算这座宫殿
        per_unit = _unit_questions(session, pid)
        all_q = sorted({q for qs in per_unit.values() for q in qs})
        results = latest_results(session, all_q)
        if not results:
            continue
        for unit_id, qids in per_unit.items():
            if not qids or unit_id not in pending:
                continue
            outcome = rate_unit(unit_id, qids, results, strict=strict)
            if outcome is None or not outcome.ready or not outcome.rating:
                continue
            if apply_quiz_unit_rating(session, unit_id=unit_id, rating=int(outcome.rating), round_id=round_id, now=now):
                rated += 1
    session.commit()
    return rated


def answered_sprint_palaces(session: Session) -> list[int]:
    """冲刺计划里已经做过至少一道题的新宫殿。"""
    raw = session.execute(
        text("SELECT value FROM config WHERE key = 'freestyle_new_palace_sprint_plan'")
    ).scalar()
    try:
        days = json.loads(raw or "{}").get("days") or []
    except (TypeError, ValueError, AttributeError):
        return []
    planned = sorted({int(p) for d in days for p in d.get("palace_ids") or []})
    if not planned:
        return []
    ids = ",".join(str(p) for p in planned)
    rows = session.execute(
        text(
            f"""
            SELECT DISTINCT q.palace_id FROM palace_quiz_questions q
            WHERE q.deleted_at IS NULL AND q.palace_id IN ({ids}) AND (
              q.attempt_count > 0
              OR EXISTS (SELECT 1 FROM question_attempt t WHERE t.question_id = q.id)
              OR EXISTS (SELECT 1 FROM quiz_attempt_events e WHERE e.question_id = q.id)
            )
            """
        )
    ).all()
    return [int(r[0]) for r in rows]


def _spread(seed: str, span: int) -> int:
    digest = hashlib.blake2b(seed.encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(digest, "big") % (span + 1)


def pull_in_after_review_end(session: Session, now: datetime) -> int:
    """收尾日之后才到期的单元：拉回收尾前一周内（按单元编号分散），保证考前再复习一次。"""
    horizon = exam_horizon(session, now)
    if horizon is None:
        return 0
    today = DEFAULT_CALENDAR.study_day_of(now)
    last_due: date = horizon.last_due
    if last_due <= today:
        return 0
    rows = session.execute(
        text(
            "SELECT id FROM review_unit_states WHERE active = 1 AND permanently_removed = 0"
            " AND due_date > :last"
        ),
        {"last": last_due.isoformat()},
    ).all()
    for (unit_id,) in rows:
        span = min(6, (last_due - today).days - 1)
        due = last_due - timedelta(days=_spread(str(unit_id), max(0, span)))
        session.execute(
            text("UPDATE review_unit_states SET due_date = :due WHERE id = :id"),
            {"due": due.isoformat(), "id": unit_id},
        )
        session.execute(
            text("UPDATE unit_schedule SET due_date = :due WHERE unit_id = :id"),
            {"due": due.isoformat(), "id": unit_id},
        )
    if rows:
        session.commit()
    return len(rows)


__all__: list[Any] = [
    "active_unit_ids",
    "answered_sprint_palaces",
    "backfill_answered",
    "ensure_units",
    "pull_in_after_review_end",
    "split_whole_palace_units_once",
]
