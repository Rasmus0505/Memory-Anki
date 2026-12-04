"""刷题流的做题池：这一轮出哪些题、按什么顺序。

范围规则：
- 「本轮单元」（默认）：只出绑定在本轮复习单元上的题，外加从宫殿根到单元锚点
  这条路径上每个节点的题；兄弟分支不出。没有绑定记录的题按绑在宫殿根上算。
- 「整座宫殿」：本轮宫殿的全部题。
- 今天的新宫殿冲刺宫殿永远整宫出题。
- 被「移除本队列」整宫移走的、在做题里删掉的宫殿不出题。
- 默认不出外部 AI 补漏题；客观/主观按勾选过滤。
- 近期答对过的题不再重出（``skip_recent_days`` 个学习日内，见 ``quiz_freshness``）。

顺序：同一宫殿内先按题号，再按设置洗牌（跨宫殿随机 / 单宫殿随机），客观主观
可以混排或先后。洗牌由种子决定，同样的输入永远同样的顺序。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from .quiz_freshness import SeenRecord, drop_recent_correct
from .shuffle import deterministic_shuffle

OBJECTIVE = "objective"
SUBJECTIVE = "subjective"
KINDS = (OBJECTIVE, SUBJECTIVE)

SCOPE_CROSS = "cross_palace_random"
SCOPE_SINGLE = "single_palace_random"
TYPE_INTERLEAVE = "interleave"
TYPE_OBJECTIVE_FIRST = "objective_then_subjective"
TYPE_SUBJECTIVE_FIRST = "subjective_then_objective"
NEST_PALACE_THEN_TYPE = "palace_then_type"
RANGE_WHOLE_PALACE = "whole_palace"


def question_kind(question_type: str | None) -> str:
    return SUBJECTIVE if str(question_type or "").strip() == "short_answer" else OBJECTIVE


@dataclass(frozen=True)
class QuestionRef:
    id: int
    palace_id: int
    kind: str
    is_ai: bool = False
    # 绑在本宫殿里的节点（跨宫殿的绑定不让题目进别的宫殿的范围）。
    own_nodes: frozenset[str] = frozenset()


@dataclass(frozen=True)
class UnitRegion:
    palace_id: int
    anchor_uid: str
    node_uids: tuple[str, ...]


@dataclass(frozen=True)
class PalaceTree:
    root_uid: str
    parents: Mapping[str, str]


@dataclass(frozen=True)
class PoolSettings:
    range_mode: str = "round_units"
    include_ai: bool = False
    kinds: frozenset[str] = frozenset(KINDS)
    quiz_scope: str = SCOPE_CROSS
    type_order: str = TYPE_INTERLEAVE
    nesting: str = NEST_PALACE_THEN_TYPE
    seed: int = 0
    # 最近一次作答是答对、且不到这么多个学习日的题，这一轮不再出（0 = 关）。
    skip_recent_days: int = 3


@dataclass(frozen=True)
class PoolRequest:
    palace_ids: Sequence[int]
    questions: Sequence[QuestionRef]
    units: Sequence[UnitRegion] = ()
    trees: Mapping[int, PalaceTree] = field(default_factory=dict)
    removed_palace_ids: frozenset[int] = frozenset()
    skipped_palace_ids: frozenset[int] = frozenset()
    whole_palace_ids: frozenset[int] = frozenset()
    settings: PoolSettings = field(default_factory=PoolSettings)
    # 每道题在其他轮次里的最近一次作答；本轮已作答的题（pinned）永远留下。
    history: Mapping[int, SeenRecord] = field(default_factory=dict)
    pinned_ids: frozenset[int] = frozenset()


@dataclass(frozen=True)
class QuizPool:
    question_ids: list[int]
    question_palace_ids: dict[int, int]
    kind_counts: dict[str, int]
    in_range_counts: dict[int, dict[str, int]]
    palace_counts: dict[int, dict[str, int]]
    ai_question_count: int
    pool_palace_ids: list[int]
    ordered_palace_ids: list[int]
    unit_scope_active: bool
    # 因为近期答对过而这一轮没出的题
    skipped_recent_ids: list[int] = field(default_factory=list)


def unique_positive(values: Iterable[int]) -> list[int]:
    seen: set[int] = set()
    out: list[int] = []
    for value in values:
        number = int(value)
        if number > 0 and number not in seen:
            seen.add(number)
            out.append(number)
    return out


def unit_scope(
    units: Sequence[UnitRegion], trees: Mapping[int, PalaceTree], palace_ids: Iterable[int]
) -> tuple[dict[int, set[str]], dict[int, str]]:
    """每座宫殿里本轮能出题的节点（单元自身 + 根到锚点的路径），以及各宫殿的根。"""
    scheduled = set(palace_ids)
    roots = {
        pid: tree.root_uid for pid, tree in trees.items() if pid in scheduled and tree.root_uid
    }
    scope: dict[int, set[str]] = {}
    for unit in units:
        if unit.palace_id not in scheduled:
            continue
        tree = trees.get(unit.palace_id) or PalaceTree(root_uid="", parents={})
        nodes = scope.setdefault(unit.palace_id, set())
        nodes.update(uid for uid in unit.node_uids if uid.strip())
        if tree.root_uid:
            nodes.add(tree.root_uid)
        current, seen = unit.anchor_uid, set()
        while current and current not in seen:
            seen.add(current)
            nodes.add(current)
            current = str(tree.parents.get(current) or "")
        if (
            unit.palace_id not in roots
            and unit.anchor_uid
            and not tree.parents.get(unit.anchor_uid)
        ):
            roots[unit.palace_id] = unit.anchor_uid
    return scope, roots


def _in_scope(question: QuestionRef, scope: dict[int, set[str]], roots: dict[int, str]) -> bool:
    nodes = scope.get(question.palace_id)
    if not nodes:
        return False
    if question.own_nodes:
        return bool(question.own_nodes & nodes)
    root = roots.get(question.palace_id)
    return bool(root and root in nodes)


def _order_by_scope(
    by_palace: Mapping[int, list[QuestionRef]], palace_ids: Sequence[int], *, scope: str, seed: int
) -> list[QuestionRef]:
    if scope == SCOPE_SINGLE:
        result: list[QuestionRef] = []
        for pid in palace_ids:
            result.extend(
                deterministic_shuffle(list(by_palace.get(pid, ())), seed=seed, salt=f"palace:{pid}")
            )
        return result
    flat = [q for pid in palace_ids for q in by_palace.get(pid, ())]
    return deterministic_shuffle(flat, seed=seed, salt="cross")


def order_questions(
    questions: Sequence[QuestionRef], palace_ids: Sequence[int], settings: PoolSettings
) -> list[QuestionRef]:
    by_palace: dict[int, list[QuestionRef]] = {int(pid): [] for pid in palace_ids}
    for q in questions:
        by_palace.setdefault(q.palace_id, []).append(q)
    sequential = settings.type_order in {TYPE_OBJECTIVE_FIRST, TYPE_SUBJECTIVE_FIRST}
    if not sequential or len({q.kind for q in questions}) < 2:
        return _order_by_scope(by_palace, palace_ids, scope=settings.quiz_scope, seed=settings.seed)
    first = SUBJECTIVE if settings.type_order == TYPE_SUBJECTIVE_FIRST else OBJECTIVE
    kind_order = (first, OBJECTIVE if first == SUBJECTIVE else SUBJECTIVE)
    result: list[QuestionRef] = []
    if settings.quiz_scope == SCOPE_SINGLE and settings.nesting == NEST_PALACE_THEN_TYPE:
        for pid in palace_ids:
            for kind in kind_order:
                cards = [q for q in by_palace.get(pid, ()) if q.kind == kind]
                result.extend(
                    deterministic_shuffle(cards, seed=settings.seed, salt=f"palace:{pid}:{kind}")
                )
        return result
    for kind in kind_order:
        kind_by_palace = {
            pid: [q for q in by_palace.get(pid, ()) if q.kind == kind] for pid in palace_ids
        }
        result.extend(
            _order_by_scope(
                kind_by_palace, palace_ids, scope=settings.quiz_scope, seed=settings.seed
            )
        )
    return result


def build_pool(request: PoolRequest) -> QuizPool:
    settings = request.settings
    scheduled = unique_positive(request.palace_ids)
    ordered_palaces = [
        pid
        for pid in scheduled
        if pid not in request.removed_palace_ids and pid not in request.skipped_palace_ids
    ]
    unit_scope_active = settings.range_mode != RANGE_WHOLE_PALACE
    scope, roots = (
        unit_scope(request.units, request.trees, scheduled) if unit_scope_active else ({}, {})
    )

    def eligible(q: QuestionRef) -> bool:
        if not unit_scope_active or q.palace_id in request.whole_palace_ids:
            return True
        return _in_scope(q, scope, roots)

    scheduled_set = set(scheduled)
    available = [q for q in request.questions if q.palace_id in scheduled_set and q.id > 0]
    eligibility = {q.id: eligible(q) for q in available}
    allowed = set(ordered_palaces)
    in_range = [q for q in available if q.palace_id in allowed and eligibility[q.id]]
    ai_count = sum(1 for q in in_range if q.is_ai)
    drawn = [q for q in in_range if settings.include_ai or not q.is_ai]

    in_range_counts: dict[int, dict[str, int]] = {}
    palace_counts: dict[int, dict[str, int]] = {}
    for q in available:
        if q.is_ai and not settings.include_ai:
            continue
        totals = palace_counts.setdefault(q.palace_id, {OBJECTIVE: 0, SUBJECTIVE: 0})
        totals[q.kind] += 1
        if eligibility[q.id]:
            counts = in_range_counts.setdefault(q.palace_id, {OBJECTIVE: 0, SUBJECTIVE: 0})
            counts[q.kind] += 1

    kind_counts = {OBJECTIVE: 0, SUBJECTIVE: 0}
    cards: list[QuestionRef] = []
    for pid in ordered_palaces:
        for q in sorted((q for q in drawn if q.palace_id == pid), key=lambda item: item.id):
            kind_counts[q.kind] += 1
            cards.append(q)
    kinds = settings.kinds or frozenset(KINDS)
    filtered, skipped_recent = drop_recent_correct(
        [q for q in cards if q.kind in kinds],
        history=request.history,
        days=max(0, int(settings.skip_recent_days)),
        units=request.units,
        trees=request.trees,
        pinned=request.pinned_ids,
    )
    ordered = order_questions(filtered, ordered_palaces, settings)
    return QuizPool(
        question_ids=[q.id for q in ordered],
        question_palace_ids={q.id: q.palace_id for q in ordered},
        kind_counts=kind_counts,
        in_range_counts=in_range_counts,
        palace_counts=palace_counts,
        ai_question_count=ai_count,
        pool_palace_ids=sorted({q.palace_id for q in filtered}),
        ordered_palace_ids=ordered_palaces,
        unit_scope_active=unit_scope_active,
        skipped_recent_ids=skipped_recent,
    )
