"""涟漪（白皮书 3.2）：答对一道题，复习信用沿两条通道扩散。

1. 覆盖通道（主）：题目顺带考到的点（非主考点）按权重拿部分信用。
2. 前置通道（次）：主考点的前置点，硬前置 0.3、软前置 0.15，每多一层 ×0.5，最多两层。
3. 层级通道：导图里直接包含主考点的上级点拿 0.15（答对细节 = 部分复习了它所属的概念），只传一层。
易混 / 对比 / 因果不传信用：答对“A 是什么”不证明你会 B。
"""

from __future__ import annotations

from dataclasses import dataclass

from .model import PREREQ_HARD, Graph, QuestionInfo

PREREQ_WEIGHT = {PREREQ_HARD: 0.3, "prereq_soft": 0.15}
TREE_WEIGHT = 0.1
LAYER_DECAY = 0.5
MAX_LAYERS = 2


@dataclass(frozen=True)
class Credit:
    point_id: str
    weight: float
    # cover | prereq | tree
    channel: str


def ripple_credits(question: QuestionInfo, graph: Graph) -> list[Credit]:
    primaries = {c.point_id for c in question.coverage if c.primary}
    best: dict[str, Credit] = {}

    def offer(credit: Credit) -> None:
        if credit.point_id in primaries or credit.weight <= 0.01:
            return
        current = best.get(credit.point_id)
        if current is None or credit.weight > current.weight:
            best[credit.point_id] = credit

    for c in question.coverage:
        if not c.primary:
            offer(Credit(c.point_id, min(1.0, c.weight * 2), "cover"))

    for pid in primaries:
        for parent in graph.parents(pid):
            offer(Credit(parent, TREE_WEIGHT, "tree"))

    frontier: list[tuple[str, float]] = [(pid, 1.0) for pid in primaries]
    seen = set(primaries)
    for layer in range(MAX_LAYERS):
        nxt: list[tuple[str, float]] = []
        for pid, carried in frontier:
            for src, kind in graph.prereqs(pid):
                weight = carried * PREREQ_WEIGHT.get(kind, 0.0) * (LAYER_DECAY**layer)
                if weight <= 0:
                    continue
                offer(Credit(src, round(weight, 4), "prereq"))
                if src not in seen:
                    seen.add(src)
                    nxt.append((src, weight / max(1e-9, LAYER_DECAY**layer)))
        frontier = nxt
    return sorted(best.values(), key=lambda c: (-c.weight, c.point_id))


__all__ = ["Credit", "ripple_credits"]
