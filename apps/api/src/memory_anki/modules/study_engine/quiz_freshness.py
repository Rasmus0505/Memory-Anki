from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # quiz_pool 反过来用这里的筛选，类型只在检查时引入
    from .quiz_pool import PalaceTree, QuestionRef, UnitRegion

KEEP_PER_UNIT = 2


@dataclass(frozen=True)
class SeenRecord:
    age_days: int
    correct: bool


def is_recent_correct(record: SeenRecord | None, days: int) -> bool:
    return record is not None and record.correct and 0 <= record.age_days < days


def _unit_members(
    units: Sequence[UnitRegion], trees: Mapping[int, PalaceTree], questions: Iterable[QuestionRef]
) -> list[list[QuestionRef]]:
    """每个单元里有哪些题（规则与评分时一致：绑在单元节点上，或只绑在宫殿根上）。"""
    by_palace: dict[int, list[QuestionRef]] = {}
    for q in questions:
        by_palace.setdefault(q.palace_id, []).append(q)
    groups: list[list[QuestionRef]] = []
    for unit in units:
        members = set(unit.node_uids)
        tree = trees.get(unit.palace_id)
        root = tree.root_uid if tree else ""
        groups.append(
            [
                q
                for q in by_palace.get(unit.palace_id, ())
                if (root and q.own_nodes == frozenset({root})) or bool(q.own_nodes & members)
            ]
        )
    return groups


def drop_recent_correct(
    questions: Sequence[QuestionRef],
    *,
    history: Mapping[int, SeenRecord],
    days: int,
    units: Sequence[UnitRegion] = (),
    trees: Mapping[int, PalaceTree] | None = None,
    pinned: frozenset[int] = frozenset(),
    keep_per_unit: int = KEEP_PER_UNIT,
) -> tuple[list[QuestionRef], list[int]]:
    """返回 (留下的题, 被跳过的题号)。顺序保持输入顺序。"""
    if days <= 0 or not history:
        return list(questions), []
    skip = {q.id for q in questions if q.id not in pinned and is_recent_correct(history.get(q.id), days)}
    if not skip:
        return list(questions), []
    # 整个单元都被筛掉：抽最久没见的几道（同样久按题号）留下做抽查。
    for members in _unit_members(units, trees or {}, questions):
        if not members or any(q.id not in skip for q in members):
            continue
        oldest = sorted(members, key=lambda q: (-history[q.id].age_days, q.id))[:keep_per_unit]
        skip.difference_update(q.id for q in oldest)
    kept = [q for q in questions if q.id not in skip]
    return kept, [q.id for q in questions if q.id in skip]


__all__ = ["KEEP_PER_UNIT", "SeenRecord", "drop_recent_correct", "is_recent_correct"]
