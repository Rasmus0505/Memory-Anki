"""不花 AI 也能起步的知识点层：每个绑了题的导图节点先当成一个知识点，覆盖权重取绑定置信度。

AI 建网（划点 / 挖关系 / 标考点）完成后会替换这一层；在那之前，引擎、回放、地图都能先跑起来。
包含关系直接由导图层级给出（祖先知识点包含后代知识点）。
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from .model import CONTAINS, Edge, PointInfo, normalize_coverage


@dataclass(frozen=True)
class Binding:
    question_id: int
    palace_id: int
    node_uid: str
    confidence: float | None = None


def point_id_for(palace_id: int, node_uid: str) -> str:
    digest = hashlib.sha1(f"{int(palace_id)}:{node_uid}".encode()).hexdigest()[:20]
    return f"kp_{digest}"


def bootstrap(
    bindings: Iterable[Binding],
    *,
    node_text: Mapping[int, Mapping[str, str]],
    parents: Mapping[int, Mapping[str, str]],
    unit_of_node: Mapping[int, Mapping[str, str]],
) -> tuple[list[PointInfo], dict[int, list[tuple[str, float]]], list[Edge]]:
    """返回 (知识点, 题 → [(点, 原始权重)], 包含边)。"""
    points: dict[str, PointInfo] = {}
    coverage: dict[int, list[tuple[str, float]]] = {}
    node_of_point: dict[str, tuple[int, str]] = {}
    for b in bindings:
        texts = node_text.get(b.palace_id, {})
        if b.node_uid not in texts:
            continue
        pid = point_id_for(b.palace_id, b.node_uid)
        if pid not in points:
            name = " ".join(str(texts.get(b.node_uid) or "").split())[:200]
            points[pid] = PointInfo(
                id=pid,
                palace_id=b.palace_id,
                unit_id=unit_of_node.get(b.palace_id, {}).get(b.node_uid),
                name=name or "（无标题节点）",
            )
            node_of_point[pid] = (b.palace_id, b.node_uid)
        weight = float(b.confidence) if b.confidence is not None else 0.8
        coverage.setdefault(b.question_id, []).append((pid, max(0.1, weight)))

    by_node = {(palace, uid): pid for pid, (palace, uid) in node_of_point.items()}
    edges: list[Edge] = []
    for pid, (palace, uid) in node_of_point.items():
        tree = parents.get(palace, {})
        current, seen = tree.get(uid), set()
        while current and current not in seen:
            seen.add(current)
            ancestor = by_node.get((palace, current))
            if ancestor:
                edges.append(Edge(ancestor, pid, CONTAINS))
                break  # 只连最近的知识点祖先，避免可推出的多余边
            current = tree.get(current)
    return list(points.values()), coverage, edges


def coverage_tuple(raw: Iterable[tuple[str, float]]):
    return normalize_coverage(raw)


__all__ = ["Binding", "bootstrap", "coverage_tuple", "point_id_for"]
