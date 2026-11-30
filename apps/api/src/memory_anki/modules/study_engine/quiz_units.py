"""刷题结果 → 复习单元评分（「自动入排期」用）。

一道题属于某个单元：它在本宫殿里绑定的节点和单元的节点有交集，或者它只绑在
宫殿根上（根上的题算每个单元的）。

评分（与旧版一致）：
- 没有错题 → 记得（3）
- 只错 1 题、单元至少 3 题、正确率 ≥ 60%、且没开严格模式 → 困难（2）
- 其他 → 忘记（1）
- 补漏把这个单元的错题全部解决 → 记得（3）

单元在以下情况才算"可以写入排期"：有错题、或单元的题全部答完、或补漏已解决。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from .quiz_pool import QuestionRef, UnitRegion


@dataclass(frozen=True)
class UnitMember:
    unit_id: str
    region: UnitRegion


@dataclass(frozen=True)
class UnitResult:
    unit_id: str
    total: int
    answered: int
    wrong: int
    rating: int
    ready: bool


def unit_question_ids(
    units: Sequence[UnitMember],
    questions: Iterable[QuestionRef],
    roots: Mapping[int, str],
) -> dict[str, list[int]]:
    by_palace: dict[int, list[QuestionRef]] = {}
    for q in questions:
        by_palace.setdefault(q.palace_id, []).append(q)
    result: dict[str, list[int]] = {}
    for unit in units:
        members = set(unit.region.node_uids)
        root = roots.get(unit.region.palace_id)
        ids = []
        for q in by_palace.get(unit.region.palace_id, ()):
            only_root = bool(root) and q.own_nodes == frozenset({root})
            if only_root or bool(q.own_nodes & members):
                ids.append(q.id)
        result[unit.unit_id] = ids
    return result


def rate_unit(
    unit_id: str,
    question_ids: Sequence[int],
    results: Mapping[int, bool],
    *,
    strict: bool = False,
    remediated: bool = False,
) -> UnitResult | None:
    """``results``：已作答题目的对错。没有任何作答时返回 None。"""
    answered = [q for q in question_ids if q in results]
    if not answered and not remediated:
        return None
    wrong = sum(1 for q in answered if results[q] is False)
    total = len(question_ids)
    accuracy = (len(answered) - wrong) / len(answered) if answered else 1.0
    light = wrong == 1 and total >= 3 and accuracy >= 0.6
    if remediated or wrong == 0:
        rating = 3
    elif light and not strict:
        rating = 2
    else:
        rating = 1
    ready = remediated or wrong > 0 or len(answered) == total
    return UnitResult(
        unit_id=unit_id,
        total=total,
        answered=len(answered),
        wrong=wrong,
        rating=rating,
        ready=ready,
    )
