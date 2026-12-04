"""近期答对过的题不再重出（纯计算）。

复习单元到期时，原来会把单元里的题全部再出一遍：昨天刚答对的题今天又来一遍，既没有
复习价值又浪费时间。这里按每道题自己的最近一次作答来筛：

- 最近一次作答（其他轮次、更早的学习日）是答对、且距今不到 ``days`` 个学习日 → 这次不出；
- 答错过的、从没做过的、很久没见的题照常出；
- 一个单元的题全被筛掉时，抽 ``keep_per_unit`` 道最久没见的题做抽查，单元照样能评分；
- 本轮已经作答过的题（``pinned``）永远留在题池里，作答记录不会因为改设置而消失。

``history``：题目 → (距今第几个学习日, 最近一次是否答对)。只含其他轮次的作答。
"""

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
    skip = {
        q.id
        for q in questions
        if q.id not in pinned and is_recent_correct(history.get(q.id), days)
    }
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
