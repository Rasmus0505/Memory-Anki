"""自适应引擎的基础类型：知识点、关系、题-点覆盖、一次作答的观测。纯数据，零 I/O。"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime

POINT_KINDS = ("fact", "concept", "process", "causal")

PREREQ_HARD = "prereq_hard"
PREREQ_SOFT = "prereq_soft"
CONTAINS = "contains"
CONFUSABLE = "confusable"
CONTRAST = "contrast"
CAUSAL = "causal"
EDGE_KINDS = (PREREQ_HARD, PREREQ_SOFT, CONTAINS, CONFUSABLE, CONTRAST, CAUSAL)
SYMMETRIC_KINDS = frozenset({CONFUSABLE, CONTRAST})

# 错因类型（文科通用，可按学科扩展）。
ERROR_TYPES = (
    "memory_gap",  # 记忆空白
    "confusion",  # 易混串台
    "misattribution",  # 张冠李戴
    "relation_flip",  # 关系倒置
    "qualifier_trap",  # 限定词陷阱
    "misread",  # 审题偏差
    "reasoning_gap",  # 推理断链
)

# 题型层级：1 基础记忆 · 2 对比关联 · 3 综合应用 · 4 落地实践
LADDER_RECALL, LADDER_RELATE, LADDER_INTEGRATE, LADDER_TRANSFER = 1, 2, 3, 4

PRIMARY_MIN_WEIGHT = 0.5
SECONDARY_MIN_WEIGHT = 0.2


@dataclass(frozen=True)
class PointInfo:
    id: str
    palace_id: int
    unit_id: str | None = None
    name: str = ""
    kind: str = "concept"


@dataclass(frozen=True)
class Edge:
    src: str
    dst: str
    kind: str


@dataclass(frozen=True)
class Coverage:
    point_id: str
    weight: float
    primary: bool


@dataclass(frozen=True)
class QuestionInfo:
    id: int
    palace_id: int
    coverage: tuple[Coverage, ...] = ()
    subjective: bool = False
    option_count: int = 4
    ladder: int | None = None
    # 选项 id → 错因类型（AI 出题时标注；老题第一次答错时补标）
    distractors: Mapping[str, str] = field(default_factory=dict)
    origin: str = "bank"
    unit_id: str | None = None

    @property
    def effective_ladder(self) -> int:
        return int(self.ladder) if self.ladder in (1, 2, 3, 4) else LADDER_RECALL

    @property
    def point_ids(self) -> tuple[str, ...]:
        return tuple(c.point_id for c in self.coverage)


@dataclass(frozen=True)
class Attempt:
    """一次作答（来自 question_attempt；新字段都在 answer_json 里，旧记录缺省即可）。"""

    event_id: str
    question_id: int
    at: datetime
    correct: bool | None
    duration_ms: int | None = None
    hesitation_ms: int | None = None
    changes: int = 0
    # unknown（诚实按了「不会」）| guess（答对后按了「蒙的」）| None
    honest: str | None = None
    chosen: tuple[str, ...] = ()
    # 诊断追问（病根追问）时附带的原错题，用来把错误归到断掉的点上
    probe_of: int | None = None


class Graph:
    """知识点 + 关系的只读邻接表。"""

    def __init__(self, points: Iterable[PointInfo], edges: Iterable[Edge]):
        self.points: dict[str, PointInfo] = {p.id: p for p in points}
        self.edges: list[Edge] = [e for e in edges if e.src in self.points and e.dst in self.points and e.src != e.dst]
        self._prereqs: dict[str, list[tuple[str, str]]] = {}
        self._dependents: dict[str, list[tuple[str, str]]] = {}
        self._links: dict[str, dict[str, set[str]]] = {}
        for e in self.edges:
            if e.kind in (PREREQ_HARD, PREREQ_SOFT):
                # src 是 dst 的前置
                self._prereqs.setdefault(e.dst, []).append((e.src, e.kind))
                self._dependents.setdefault(e.src, []).append((e.dst, e.kind))
            self._links.setdefault(e.src, {}).setdefault(e.kind, set()).add(e.dst)
            if e.kind in SYMMETRIC_KINDS:
                self._links.setdefault(e.dst, {}).setdefault(e.kind, set()).add(e.src)

    def parents(self, point_id: str) -> set[str]:
        """导图层级里直接包含这个点的上级点。"""
        if not hasattr(self, "_parents"):
            parents: dict[str, set[str]] = {}
            for e in self.edges:
                if e.kind == CONTAINS:
                    parents.setdefault(e.dst, set()).add(e.src)
            self._parents = parents
        return self._parents.get(point_id, set())

    def prereqs(self, point_id: str) -> list[tuple[str, str]]:
        return self._prereqs.get(point_id, [])

    def dependents(self, point_id: str) -> list[tuple[str, str]]:
        return self._dependents.get(point_id, [])

    def linked(self, point_id: str, kind: str) -> set[str]:
        return self._links.get(point_id, {}).get(kind, set())

    def degree(self, point_id: str) -> int:
        return len(self.dependents(point_id)) + len(self.linked(point_id, CONTAINS))

    def hub_threshold(self) -> int:
        """“枢纽点”：被依赖数排在前 10% 且至少 3。"""
        degrees = sorted((len(self.dependents(p)) for p in self.points), reverse=True)
        if not degrees:
            return 3
        cut = degrees[max(0, len(degrees) // 10 - 1)]
        return max(3, cut)


def normalize_coverage(raw: Iterable[tuple[str, float]]) -> tuple[Coverage, ...]:
    """把 (点, 原始权重) 归一化：Σw = 1；≥0.5 或并列最大者为主考点。"""
    merged: dict[str, float] = {}
    for pid, w in raw:
        if pid:
            merged[pid] = merged.get(pid, 0.0) + max(0.0, float(w))
    total = sum(merged.values())
    if total <= 0:
        return ()
    weights = {pid: w / total for pid, w in merged.items()}
    top = max(weights.values())
    return tuple(
        Coverage(point_id=pid, weight=round(w, 4), primary=w >= PRIMARY_MIN_WEIGHT or abs(w - top) < 1e-9)
        for pid, w in sorted(weights.items(), key=lambda item: (-item[1], item[0]))
    )


__all__ = [
    "CAUSAL",
    "CONFUSABLE",
    "CONTAINS",
    "CONTRAST",
    "EDGE_KINDS",
    "ERROR_TYPES",
    "LADDER_INTEGRATE",
    "LADDER_RECALL",
    "LADDER_RELATE",
    "LADDER_TRANSFER",
    "POINT_KINDS",
    "PREREQ_HARD",
    "PREREQ_SOFT",
    "PRIMARY_MIN_WEIGHT",
    "SECONDARY_MIN_WEIGHT",
    "SYMMETRIC_KINDS",
    "Attempt",
    "Coverage",
    "Edge",
    "Graph",
    "PointInfo",
    "QuestionInfo",
    "normalize_coverage",
]
