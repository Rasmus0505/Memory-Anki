"""选题器（白皮书 3.7）：每道候选题打“每秒钟的学习收益”分，贪心排出一轮的顺序，附白盒标签。

收益 = 记忆收益（黄金抢救期最高）+ 诊断收益（嫌疑）+ 深度收益 + 错因收益 + 回马枪 / 新点；
成本 = 预计用时。节奏约束：同单元不连出 3 题、易混点至少隔 3 题、耗脑题之后偶尔插秒杀题。
"""

from __future__ import annotations

import random
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from fsrs import Scheduler

from .fold import EngineState, Retest, study_day
from .grading import DEFAULT_BASELINE_MS
from .model import CONFUSABLE, PREREQ_HARD, Graph, QuestionInfo

TARGET_NORMAL, TARGET_HUB, TARGET_LEAF = 0.90, 0.93, 0.87
GOLDEN = (0.5, 0.75)
RELEARN_BELOW = 0.2
NEW_PER_DAY = 12
FRINGE_READY_R = 0.75
CRIT_AFTER_HEAVY = 3
CRIT_CHANCE = 0.5
ACTIVE_SET = 160
GREEDY_PICKS = 80
RETEST_STALE_DAYS = 7
CAPACITY_FLOOR = 20

TAG_LABELS = {
    "retest": "回马枪",
    "probe": "病根追问",
    "guess_check": "蒙对复验",
    "sweep": "涟漪抽检",
    "golden": "快忘了",
    "discriminate": "易混切割",
    "new": "新点",
    "deepen": "升级挑战",
    "crit": "秒杀",
    "extra": "额外",
    "review": "巩固",
}


@dataclass(frozen=True)
class Pick:
    question_id: int
    tag: str
    score: float
    points: tuple[str, ...]
    reason: dict = field(default_factory=dict)


@dataclass
class Plan:
    picks: list[Pick]
    goal_total: int
    goal_done: int
    goal_reached: bool
    due_points: list[str]
    new_quota: int


def retention_target(graph: Graph, point_id: str, hub_cut: int) -> float:
    dependents = len(graph.dependents(point_id))
    if dependents >= hub_cut:
        return TARGET_HUB
    if dependents == 0 and graph.prereqs(point_id):
        return TARGET_LEAF
    return TARGET_NORMAL


def memory_value(r: float | None, target: float) -> float:
    if r is None:
        return 0.0
    if r < RELEARN_BELOW:
        return 0.5
    if r < GOLDEN[0]:
        return 0.8
    if r <= GOLDEN[1]:
        return 1.0
    if r < target:
        return 0.6
    return 0.0 if r >= 0.95 else 0.05


def in_fringe(graph: Graph, state: EngineState, point_id: str, at: datetime, scheduler: Scheduler | None) -> bool:
    for src, kind in graph.prereqs(point_id):
        if kind != PREREQ_HARD:
            continue
        memory = state.memories.get(src)
        if memory is None or not memory.learned or memory.depth < 1:
            return False
        if (state.recall(src, at, scheduler) or 0.0) < FRINGE_READY_R:
            return False
    return True


class Selector:
    def __init__(
        self,
        state: EngineState,
        graph: Graph,
        *,
        now: datetime,
        scheduler: Scheduler | None = None,
        focus_palace_ids: Iterable[int] | None = None,
        seed: int = 0,
    ):
        self.state, self.graph, self.now, self.scheduler = state, graph, now, scheduler
        self.focus = set(focus_palace_ids or ())
        self.rng = random.Random(seed)
        self.hub_cut = graph.hub_threshold()
        self.day = study_day(now)
        self._recall: dict[str, float | None] = {}

    def recall(self, pid: str) -> float | None:
        if pid not in self._recall:
            self._recall[pid] = self.state.recall(pid, self.now, self.scheduler)
        return self._recall[pid]

    def target(self, pid: str) -> float:
        return retention_target(self.graph, pid, self.hub_cut)

    def due_points(self, universe: Iterable[str]) -> list[str]:
        touched = self.state.touched.get(self.day, set())
        due = []
        for pid in universe:
            r = self.recall(pid)
            if r is not None and r < self.target(pid) and pid not in touched:
                due.append(pid)
        return due

    def new_quota(self, due_count: int) -> int:
        scale = max(0.2, min(1.0, 1.0 - due_count / 150.0))
        done = int(self.state.daily.get(self.day, {}).get("new", 0))
        return max(0, round(NEW_PER_DAY * scale) - done)

    def capacity(self) -> int:
        """近 14 个学习日里，每天处理知识点数的中位数 × 1.2（至少 20）。"""
        days = sorted(d for d in self.state.touched if d < self.day)[-14:]
        counts = sorted(len(self.state.touched[d]) for d in days)
        median = counts[len(counts) // 2] if counts else 0
        return max(CAPACITY_FLOOR, round(median * 1.2))

    def due_retests(self) -> list[Retest]:
        """到期的回马枪。过期太久（> RETEST_STALE_DAYS）的不再算回马枪，交给记忆曲线照常复习。"""
        oldest = (date.fromisoformat(self.day) - timedelta(days=RETEST_STALE_DAYS)).isoformat()
        due = []
        for r in self.state.retests:
            if r.due_index is not None:
                born = study_day(r.created_at) if r.created_at else self.day
                if born >= oldest:
                    due.append(r)
            elif r.due_day is not None and oldest <= r.due_day <= self.day:
                due.append(r)
        return due

    # —— 打分 ——
    def score(self, q: QuestionInfo, handled: set[str], retests: list[Retest], new_left: int) -> tuple[float, str, dict]:
        stat = self.state.questions.get(q.id)
        value, tag, reason = 0.0, "review", {}
        due_cover = []
        golden = []
        for c in q.coverage:
            if c.point_id in handled:
                continue
            r = self.recall(c.point_id)
            mv = memory_value(r, self.target(c.point_id)) * (1.0 if c.primary else 0.5)
            value += c.weight * mv
            if r is not None and r < self.target(c.point_id):
                due_cover.append(c.point_id)
            if r is not None and GOLDEN[0] <= r <= GOLDEN[1]:
                golden.append((c.point_id, r))
        primaries = [c.point_id for c in q.coverage if c.primary]
        suspicion = sum(
            c.weight * self.state.memories[c.point_id].suspicion
            for c in q.coverage
            if c.point_id in self.state.memories
        )
        if suspicion > 0.05:
            value += 1.2 * suspicion
            tag, reason = "probe", {"suspicion": round(suspicion, 2)}
        for retest in retests:
            if set(retest.point_ids) & set(primaries):
                bonus = 1.5 if retest.source_question_id != q.id else 0.8
                value += bonus
                tag = "guess_check" if retest.reason == "guess" else "retest"
                reason = {"source_question_id": retest.source_question_id, "stage": retest.stage}
                break
        unlearned = [pid for pid in primaries if self.recall(pid) is None]
        if unlearned and tag == "review":
            ready = all(in_fringe(self.graph, self.state, pid, self.now, self.scheduler) for pid in unlearned)
            if not ready or new_left <= 0:
                return 0.0, "blocked", {}
            value += 0.7
            tag, reason = "new", {"points": unlearned}
        if tag == "review":
            if len(due_cover) >= 3:
                tag, reason = "sweep", {"due_points": len(due_cover)}
                value += 0.3 * len(due_cover)
            elif golden:
                pid, r = min(golden, key=lambda item: item[1])
                tag, reason = "golden", {"point_id": pid, "recall": round(r, 2)}
            elif self._discriminates(q):
                tag = "discriminate"
                value += 0.2
            else:
                depth_gap = [
                    pid
                    for pid in primaries
                    if pid in self.state.memories
                    and q.effective_ladder == self.state.memories[pid].depth + 1
                    and (self.recall(pid) or 0) >= 0.75
                ]
                if depth_gap:
                    tag, reason = "deepen", {"depth": q.effective_ladder}
                    value += 0.4
        genes = [g for g in self.state.genes.values() if g.active and g.point_id in primaries]
        if genes and (q.distractors or q.effective_ladder >= 2):
            value += 0.3 * min(2, len(genes))
            reason.setdefault("error_types", sorted({g.error_type for g in genes}))
        if stat and stat.retired:
            value *= 0.1
        base_ms = self.state.baseline.value(q.subjective) or DEFAULT_BASELINE_MS[q.subjective]
        cost = base_ms / 1000.0 * (1.0 + 0.5 * max(0, len(q.coverage) - 1))
        return value / max(1.0, cost / 12.0), tag, reason

    def _discriminates(self, q: QuestionInfo) -> bool:
        ids = set(q.point_ids)
        return any(self.graph.linked(pid, CONFUSABLE) & ids for pid in ids)

    def _confusable_with_recent(self, q: QuestionInfo, recent: list[QuestionInfo]) -> bool:
        if self._discriminates(q):
            return False
        mine = set(q.point_ids)
        for other in recent[-3:]:
            for pid in other.point_ids:
                if self.graph.linked(pid, CONFUSABLE) & mine:
                    return True
        return False

    # —— 排序 ——
    def plan(self, candidates: Iterable[QuestionInfo], *, limit: int | None = None) -> Plan:
        pool = [q for q in candidates if q.coverage]
        universe = {c.point_id for q in pool for c in q.coverage}
        due = self.due_points(universe)
        quota = self.new_quota(len(due))
        retests = self.due_retests()
        handled: set[str] = set()
        new_left = quota
        picks: list[Pick] = []
        recent: list[QuestionInfo] = []
        used: set[int] = set()
        heavy_run = 0
        goal_left = set(due)
        touched_today = len(self.state.touched.get(self.day, set()))
        # 今日目标 = 到期点 + 回马枪 + 新点名额，但不超过你平时一天的量（否则积压时目标永远达不到）
        goal_left_n = min(len(due) + len(retests) + quota, max(0, self.capacity() - touched_today))
        crit_pool = [
            q
            for q in pool
            if (s := self.state.questions.get(q.id)) is not None and s.retired and len(q.coverage) == 1
        ]
        # 只在初始得分最高的一批里做贪心（保证一次排序几十毫秒），其余按初始得分接在后面。
        initial = sorted(pool, key=lambda q: -self.score(q, set(), retests, new_left)[0])
        active, tail = initial[:ACTIVE_SET], initial[ACTIVE_SET:]
        pool = active
        cap = min(limit or GREEDY_PICKS, len(pool))
        while len(picks) < cap:
            best: tuple[float, QuestionInfo, str, dict] | None = None
            for q in pool:
                if q.id in used:
                    continue
                s, tag, reason = self.score(q, handled, retests, new_left)
                if tag == "blocked":
                    continue
                units = [r.unit_id for r in recent[-2:]]
                if q.unit_id and len(units) == 2 and all(u == q.unit_id for u in units):
                    s *= 0.3
                if self._confusable_with_recent(q, recent):
                    s *= 0.4
                if best is None or s > best[0]:
                    best = (s, q, tag, reason)
            if best is None:
                break
            s, q, tag, reason = best
            if not goal_left and not retests and new_left <= 0 and tag in ("review", "golden", "deepen"):
                tag = "extra"
            if heavy_run >= CRIT_AFTER_HEAVY and crit_pool and self.rng.random() < CRIT_CHANCE:
                crit = next((c for c in crit_pool if c.id not in used), None)
                if crit is not None:
                    used.add(crit.id)
                    picks.append(Pick(crit.id, "crit", 0.0, crit.point_ids))
                    heavy_run = 0
                    continue
            used.add(q.id)
            picks.append(Pick(q.id, tag, round(s, 4), q.point_ids, reason))
            recent.append(q)
            heavy_run = heavy_run + 1 if (q.subjective or len(q.coverage) >= 3) else 0
            covered = {c.point_id for c in q.coverage}
            handled |= covered
            goal_left -= covered
            if tag == "new":
                new_left -= 1
            retests = [r for r in retests if not set(r.point_ids) & covered]
        # 其余按分数接在后面（新点仍受今日名额约束；超出名额 / 前置没学的不排，由调用方放到最后）
        for q in [*active, *tail]:
            if q.id not in used:
                s, tag, reason = self.score(q, handled, retests, new_left)
                if tag == "blocked":
                    continue
                if tag == "new":
                    new_left -= 1
                picks.append(Pick(q.id, "extra" if not goal_left else tag, round(s, 4), q.point_ids, reason))
        return Plan(
            picks=picks,
            goal_total=goal_left_n + touched_today,
            goal_done=touched_today,
            goal_reached=goal_left_n == 0,
            due_points=due,
            new_quota=quota,
        )


# “不必再出”还要求预测答对概率足够高（题目难度也算进去）
SKIP_MIN_P = 0.905


def skippable(
    state: EngineState,
    graph: Graph,
    q: QuestionInfo,
    at: datetime,
    p_correct: float,
    *,
    hub_cut: int,
    scheduler: Scheduler | None = None,
) -> bool:
    """这道题此刻可以不出：覆盖点全部学过且都在目标保持率之上、没有嫌疑、没有待复考、预测几乎必对。"""
    if not q.coverage or p_correct < SKIP_MIN_P:
        return False
    for c in q.coverage:
        r = state.recall(c.point_id, at, scheduler)
        if r is None or memory_value(r, retention_target(graph, c.point_id, hub_cut)) > 0.05:
            return False
        memory = state.memories.get(c.point_id)
        if memory is not None and memory.suspicion > 0.05:
            return False
    points = set(q.point_ids)
    return not any(set(r.point_ids) & points for r in state.retests)


def tag_label(tag: str) -> str:
    return TAG_LABELS.get(tag, TAG_LABELS["review"])


def plan_order(
    state: EngineState,
    graph: Graph,
    questions: Mapping[int, QuestionInfo],
    candidate_ids: Iterable[int],
    *,
    now: datetime,
    scheduler: Scheduler | None = None,
    seed: int = 0,
) -> Plan:
    selector = Selector(state, graph, now=now, scheduler=scheduler, seed=seed)
    return selector.plan(questions[qid] for qid in candidate_ids if qid in questions)


__all__ = [
    "SKIP_MIN_P",
    "TAG_LABELS",
    "Pick",
    "Plan",
    "Selector",
    "memory_value",
    "plan_order",
    "retention_target",
    "skippable",
    "tag_label",
]
