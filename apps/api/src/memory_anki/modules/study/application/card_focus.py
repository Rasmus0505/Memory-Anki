"""刷卡「只看某几个宫殿」：从宫殿菜单 / 章节菜单 / 编辑页进来时用。

- 只读：告诉前端这些宫殿在本轮里有哪些卡、还有几张没到期（不在本轮）。
- 「提前复习」：把这些没到期的卡加进本轮刷卡队列（存 scope.card_extra_unit_ids）。
  只影响刷卡，不改刷题流的范围——刷题的题池和进度不会因此重算。
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import StudyRound

from .quiz_round_store import round_scope

EXTRA_KEY = "card_extra_unit_ids"


def card_unit_ids(row: StudyRound) -> list[str]:
    """本轮刷卡的单元：到期的 + 提前加进来的（去重保序）。"""
    scope = round_scope(row)
    seen: dict[str, None] = {}
    for uid in [*(scope.get("review_unit_ids") or []), *(scope.get(EXTRA_KEY) or [])]:
        seen.setdefault(str(uid), None)
    return list(seen)


def sprint_new_unit_ids(session: Session, row: StudyRound, now: datetime) -> list[str]:
    """今天的新宫冲刺：这些宫殿里还没学过的卡自动进刷卡队列（和刷题流一致）。"""
    from .quiz_flow_service import _sprint_ids

    palace_ids = _sprint_ids(session, row, now)
    if not palace_ids:
        return []
    marks = ",".join(str(int(p)) for p in palace_ids)
    rows = session.execute(
        text(
            f"""
            SELECT u.id FROM review_unit_states u
            JOIN palaces p ON p.id = u.palace_id
            WHERE u.active = 1 AND u.has_passed = 0 AND p.deleted_at IS NULL
              AND u.palace_id IN ({marks})
            ORDER BY p.group_sort_order, p.id, u.topology_order, u.id
            """
        )
    ).all()
    return [str(r[0]) for r in rows]


def round_card_unit_ids(session: Session, row: StudyRound, now: datetime) -> tuple[list[str], int]:
    """刷卡队列里的单元 + 其中有几张是冲刺自动加进来的。"""
    base = card_unit_ids(row)
    seen = set(base)
    sprint = [uid for uid in sprint_new_unit_ids(session, row, now) if uid not in seen]
    return base + sprint, len(sprint)


def resolve_palace_ids(
    session: Session, *, palace_ids: list[int], chapter_id: int | None
) -> list[int]:
    """章节 → 它和所有子章节里的宫殿；再并上直接给的宫殿。"""
    result = {int(p) for p in palace_ids if int(p) > 0}
    if chapter_id:
        rows = session.execute(text("SELECT id, parent_id FROM chapters")).all()
        children: dict[int, list[int]] = {}
        for cid, parent in rows:
            if parent is not None:
                children.setdefault(int(parent), []).append(int(cid))
        stack, subtree = [int(chapter_id)], set()
        while stack:
            cid = stack.pop()
            if cid in subtree:
                continue
            subtree.add(cid)
            stack.extend(children.get(cid, []))
        if subtree:
            marks = ",".join(str(c) for c in sorted(subtree))
            linked = session.execute(
                text(
                    f"SELECT DISTINCT cp.palace_id FROM chapter_palaces cp "
                    f"JOIN palaces p ON p.id = cp.palace_id "
                    f"WHERE cp.chapter_id IN ({marks}) AND p.deleted_at IS NULL"
                )
            ).all()
            result.update(int(r[0]) for r in linked)
    return sorted(result)


def _palace_units(session: Session, palace_ids: list[int]) -> list[tuple[str, int]]:
    if not palace_ids:
        return []
    marks = ",".join(str(int(p)) for p in palace_ids)
    rows = session.execute(
        text(
            f"""
            SELECT u.id, u.palace_id FROM review_unit_states u
            JOIN palaces p ON p.id = u.palace_id
            WHERE u.active = 1 AND p.deleted_at IS NULL AND u.palace_id IN ({marks})
            ORDER BY p.group_sort_order, p.id, u.topology_order, u.id
            """
        )
    ).all()
    return [(str(r[0]), int(r[1])) for r in rows]


def focus_info(session: Session, row: StudyRound, palace_ids: list[int]) -> dict[str, Any]:
    in_round = set(card_unit_ids(row))
    units = _palace_units(session, palace_ids)
    titles: dict[int, str] = {}
    if palace_ids:
        marks = ",".join(str(int(p)) for p in palace_ids)
        titles = {
            int(r[0]): str(r[1] or "")
            for r in session.execute(
                text(f"SELECT id, title FROM palaces WHERE id IN ({marks})")
            ).all()
        }
    return {
        "palace_ids": palace_ids,
        "titles": [titles.get(p, f"宫殿 {p}") for p in palace_ids],
        "outside_count": sum(1 for uid, _ in units if uid not in in_round),
    }


def add_palaces_early(session: Session, row: StudyRound, palace_ids: list[int]) -> int:
    """把这些宫殿里不在本轮的卡加进本轮刷卡队列，返回加了几张。"""
    scope = round_scope(row)
    in_round = set(card_unit_ids(row))
    extra = [str(u) for u in scope.get(EXTRA_KEY) or []]
    added = [uid for uid, _ in _palace_units(session, palace_ids) if uid not in in_round]
    if not added:
        return 0
    scope[EXTRA_KEY] = extra + added
    row.scope_json = json.dumps(scope, ensure_ascii=False)
    session.flush()
    return len(added)
