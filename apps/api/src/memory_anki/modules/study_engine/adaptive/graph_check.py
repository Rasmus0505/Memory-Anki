"""关系网自动体检（白皮书 3.1 第 3 步）：AI 挖出的关系合格才入库。

- 前置 + 包含不能有环（有环就把环上最后加入的那条降级为软前置 / 删除）
- 去掉可由 2–3 跳前置路径推出的多余硬前置边（传递约简）
- 两端都必须存在；易混 / 对比自动补成双向语义（存一条即可）
- 报告：孤立点比例（目标 < 5%）、平均每点边数（目标 1.5–2）、单点硬前置 > 8 的报警
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from .model import CONTAINS, EDGE_KINDS, PREREQ_HARD, PREREQ_SOFT, SYMMETRIC_KINDS, Edge

ACYCLIC_KINDS = frozenset({PREREQ_HARD, PREREQ_SOFT, CONTAINS})
MAX_HARD_FAN_IN = 8


@dataclass
class CheckReport:
    accepted: list[Edge]
    dropped: list[tuple[Edge, str]] = field(default_factory=list)
    demoted: list[Edge] = field(default_factory=list)
    orphan_ratio: float = 0.0
    edges_per_point: float = 0.0
    fan_in_alerts: list[str] = field(default_factory=list)

    @property
    def healthy(self) -> bool:
        return self.orphan_ratio < 0.05 and 1.0 <= self.edges_per_point <= 3.0 and not self.fan_in_alerts


def _reaches(adj: dict[str, set[str]], start: str, goal: str, max_hops: int | None = None) -> bool:
    frontier, seen, hops = {start}, {start}, 0
    while frontier and (max_hops is None or hops < max_hops):
        hops += 1
        nxt = set()
        for node in frontier:
            for child in adj.get(node, ()):
                if child == goal:
                    return True
                if child not in seen:
                    seen.add(child)
                    nxt.add(child)
        frontier = nxt
    return False


def check(points: Iterable[str], edges: Iterable[Edge]) -> CheckReport:
    ids = set(points)
    report = CheckReport(accepted=[])
    seen: set[tuple[str, str, str]] = set()
    adj: dict[str, set[str]] = {}
    for e in edges:
        if e.kind not in EDGE_KINDS:
            report.dropped.append((e, "unknown_kind"))
            continue
        if e.src not in ids or e.dst not in ids or e.src == e.dst:
            report.dropped.append((e, "dangling"))
            continue
        a, b = (sorted((e.src, e.dst)) if e.kind in SYMMETRIC_KINDS else (e.src, e.dst))
        key = (a, b, e.kind)
        if key in seen:
            report.dropped.append((e, "duplicate"))
            continue
        edge = Edge(a, b, e.kind)
        if edge.kind in ACYCLIC_KINDS and _reaches(adj, edge.dst, edge.src):
            if edge.kind == PREREQ_HARD:
                report.demoted.append(edge)
                edge = Edge(edge.src, edge.dst, PREREQ_SOFT)
                if _reaches(adj, edge.dst, edge.src):
                    report.dropped.append((e, "cycle"))
                    continue
            else:
                report.dropped.append((e, "cycle"))
                continue
        seen.add(key)
        report.accepted.append(edge)
        if edge.kind in ACYCLIC_KINDS:
            adj.setdefault(edge.src, set()).add(edge.dst)

    # 传递约简：A→C 若存在 A→…→C（2–3 跳，只看硬前置）则删掉 A→C
    hard = [e for e in report.accepted if e.kind == PREREQ_HARD]
    hard_adj: dict[str, set[str]] = {}
    for e in hard:
        hard_adj.setdefault(e.src, set()).add(e.dst)
    redundant = set()
    for e in hard:
        hard_adj[e.src].discard(e.dst)
        if _reaches(hard_adj, e.src, e.dst, max_hops=3):
            redundant.add((e.src, e.dst))
        else:
            hard_adj[e.src].add(e.dst)
    if redundant:
        kept = []
        for e in report.accepted:
            if e.kind == PREREQ_HARD and (e.src, e.dst) in redundant:
                report.dropped.append((e, "transitive"))
            else:
                kept.append(e)
        report.accepted = kept

    linked = {p for e in report.accepted for p in (e.src, e.dst)}
    report.orphan_ratio = (len(ids - linked) / len(ids)) if ids else 0.0
    report.edges_per_point = (len(report.accepted) / len(ids)) if ids else 0.0
    fan_in: dict[str, int] = {}
    for e in report.accepted:
        if e.kind == PREREQ_HARD:
            fan_in[e.dst] = fan_in.get(e.dst, 0) + 1
    report.fan_in_alerts = sorted(pid for pid, n in fan_in.items() if n > MAX_HARD_FAN_IN)
    return report


__all__ = ["CheckReport", "check"]
