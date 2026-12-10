"""把做题记录按时间顺序“折叠”成引擎状态（事件溯源：状态永远可以从记录重算）。

每一次作答产出一个 Moment，供前端在答后反馈区呈现：涟漪、里程碑、新点解锁、病根诊断、错因治好。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta

from fsrs import Scheduler

from ..calendar import DEFAULT_CALENDAR, as_utc
from .genes import Gene, avoid, trigger
from .grading import AGAIN, Baseline, Grade, grade
from .memory import PointMemory, explicit_review, implicit_credit, promote_depth, recall, suspect
from .model import Attempt, Graph, QuestionInfo
from .predict import OnlineCalibrator, PredictParams, predict, update_bias
from .ripple import ripple_credits

MILESTONE_DAYS = (7, 30, 90, 180)
FORM_PRIOR = 0.8
FORM_RATE = 0.4
RETIRE_STREAK = 3
# 回马枪三连：2–3 题后 · 隔天 · 4 天后
RETEST_AFTER_ANSWERS = 3
RETEST_DAY_OFFSETS = (1, 4)
RETEST_FORGET = timedelta(days=30)


@dataclass(frozen=True)
class QuestionStat:
    attempts: int = 0
    last_correct: bool | None = None
    last_at: datetime | None = None
    fast_streak: int = 0
    retired: bool = False


@dataclass(frozen=True)
class Retest:
    source_question_id: int
    point_ids: tuple[str, ...]
    # 1 = 本轮 2–3 题后；2 = 隔天；3 = 几天后
    stage: int
    due_index: int | None = None
    due_day: str | None = None
    created_at: datetime | None = None
    reason: str = "wrong"


@dataclass
class Moment:
    event_id: str
    question_id: int
    rating: int
    evidence: str
    predicted: float
    correct: bool | None
    ripple: list[dict] = field(default_factory=list)
    milestones: list[dict] = field(default_factory=list)
    unlocked: list[str] = field(default_factory=list)
    depth_up: list[dict] = field(default_factory=list)
    cured: list[dict] = field(default_factory=list)
    diagnosis: dict | None = None
    retired: bool = False


@dataclass
class EngineState:
    memories: dict[str, PointMemory] = field(default_factory=dict)
    genes: dict[tuple[str, str], Gene] = field(default_factory=dict)
    questions: dict[int, QuestionStat] = field(default_factory=dict)
    retests: list[Retest] = field(default_factory=list)
    baseline: Baseline = field(default_factory=Baseline)
    answers: int = 0
    study_days: set[str] = field(default_factory=set)
    # 按学习日统计（成长报告、教练、引擎体检用）
    daily: dict[str, dict[str, float]] = field(default_factory=dict)
    ripple_credits: int = 0
    item_bias: dict[int, float] = field(default_factory=dict)
    calibrator: OnlineCalibrator = field(default_factory=OnlineCalibrator)
    # 知识点的近期状态（指数平滑的答对率，跨题共享）
    point_form: dict[str, float] = field(default_factory=dict)
    # 学习日 → 当天被显式或涟漪处理过的知识点（今日达标用）
    touched: dict[str, set[str]] = field(default_factory=dict)
    # 学习日 → 当天的高光（里程碑 / 升层 / 治好错因），每天最多留 HIGHLIGHTS_PER_DAY 条，达标卡用
    highlights: dict[str, list[dict]] = field(default_factory=dict)

    def features(
        self,
        question: QuestionInfo,
        at: datetime,
        scheduler: Scheduler | None = None,
        params: PredictParams = PredictParams(),
        priors: Mapping[str, float] | None = None,
    ) -> list[float]:
        base = predict(question, lambda pid: self.recall(pid, at, scheduler), params, priors)
        stat = self.questions.get(question.id)
        gap = (as_utc(at) - as_utc(stat.last_at)).total_seconds() / 86400 if stat and stat.last_at else None
        return OnlineCalibrator.features(
            base,
            last=stat.last_correct if stat else None,
            gap_days=gap,
            seen=stat.attempts if stat else 0,
            item=self.item_bias.get(question.id, 0.0),
            point_form=sum(c.weight * (self.point_form.get(c.point_id, FORM_PRIOR) - FORM_PRIOR) for c in question.coverage),
        )

    def predict(
        self,
        question: QuestionInfo,
        at: datetime,
        scheduler: Scheduler | None = None,
        params: PredictParams = PredictParams(),
        priors: Mapping[str, float] | None = None,
    ) -> float:
        return self.calibrator.p(self.features(question, at, scheduler, params, priors))

    def recall(self, point_id: str, at: datetime, scheduler: Scheduler | None = None) -> float | None:
        memory = self.memories.get(point_id)
        return recall(memory, at, scheduler) if memory and memory.learned else None


def study_day(at: datetime) -> str:
    return DEFAULT_CALENDAR.study_day_of(as_utc(at)).isoformat()


def _posterior(question: QuestionInfo, state: EngineState, at: datetime, error_type: str | None) -> list[dict]:
    raw: list[tuple[str, float]] = []
    for c in question.coverage:
        r = state.recall(c.point_id, at)
        miss = 1.0 - (r if r is not None else 0.5)
        gene = state.genes.get((error_type, c.point_id)) if error_type else None
        boost = 2.0 if gene and gene.active else 1.0
        raw.append((c.point_id, max(0.05, miss) * c.weight * boost))
    total = sum(w for _, w in raw) or 1.0
    return [{"point_id": pid, "p": round(w / total, 3)} for pid, w in sorted(raw, key=lambda x: -x[1])]


HIGHLIGHTS_PER_DAY = 12


def _keep_highlights(state: EngineState, day: str, moment: Moment) -> None:
    for kind, items in (("milestone", moment.milestones), ("depth", moment.depth_up), ("cured", moment.cured)):
        if not items:
            continue
        _bump_daily(state, day, kind, len(items))
        bucket = state.highlights.setdefault(day, [])
        for item in items:
            if len(bucket) < HIGHLIGHTS_PER_DAY:
                bucket.append({"kind": kind, **item})


def _bump_daily(state: EngineState, day: str, key: str, value: float = 1.0) -> None:
    bucket = state.daily.setdefault(day, {})
    bucket[key] = bucket.get(key, 0.0) + value


def apply_attempt(
    state: EngineState,
    attempt: Attempt,
    question: QuestionInfo,
    graph: Graph,
    *,
    scheduler: Scheduler | None = None,
    params: PredictParams = PredictParams(),
    priors: Mapping[str, float] | None = None,
) -> Moment:
    at = as_utc(attempt.at)
    day = study_day(at)
    state.study_days.add(day)
    stat = state.questions.get(question.id, QuestionStat())
    x = state.features(question, at, scheduler, params, priors)
    predicted = state.calibrator.p(x)
    if attempt.correct is not None:
        state.calibrator.update(x, bool(attempt.correct))
        for c in question.coverage:
            prev = state.point_form.get(c.point_id, FORM_PRIOR)
            state.point_form[c.point_id] = prev + FORM_RATE * c.weight * ((1.0 if attempt.correct else 0.0) - prev)
        state.item_bias[question.id] = update_bias(
            state.item_bias.get(question.id, 0.0), stat.attempts, predicted, bool(attempt.correct)
        )
    g: Grade = grade(
        attempt,
        subjective=question.subjective,
        baseline_ms=state.baseline.value(question.subjective),
        previous_correct=stat.last_correct,
    )
    state.baseline.observe(question.subjective, g)
    moment = Moment(attempt.event_id, question.id, g.rating, g.evidence, round(predicted, 4), attempt.correct)
    multi = sum(1 for c in question.coverage if c.weight >= 0.2) >= 2
    primaries = [c.point_id for c in question.coverage if c.primary]

    if attempt.correct is not None or attempt.honest == "unknown":
        _bump_daily(state, day, "answers")
        _bump_daily(state, day, "correct", 1.0 if attempt.correct else 0.0)
        _bump_daily(state, day, "pred_sum", predicted)
        _bump_daily(state, day, "guess", 1.0 if g.evidence == "guess" else 0.0)
        if g.clean_ms is not None and attempt.correct:
            _bump_daily(state, day, "ms_sum", g.clean_ms)
            _bump_daily(state, day, "ms_n")

    wrong_type = None
    if attempt.correct is False and attempt.chosen:
        wrong_type = next((question.distractors.get(o) for o in attempt.chosen if question.distractors.get(o)), None)
    if attempt.honest == "unknown":
        wrong_type = "memory_gap"

    # —— 记忆轴：主考点显式复习 ——
    if g.rating == AGAIN and attempt.correct is False and len(primaries) > 1 and attempt.probe_of is None:
        # 多点题答错：不一刀切，按可能性记嫌疑，等病根追问
        posterior = _posterior(question, state, at, wrong_type)
        moment.diagnosis = {"error_type": wrong_type, "suspects": posterior[:4]}
        for item in posterior:
            pid = item["point_id"]
            memory = state.memories.get(pid, PointMemory())
            if item["p"] >= 0.5 or not memory.learned:
                state.memories[pid] = explicit_review(memory, AGAIN, at, scheduler)
            else:
                state.memories[pid] = suspect(memory, item["p"])
    else:
        for pid in primaries:
            memory = state.memories.get(pid, PointMemory())
            before = memory.stability_days
            if not memory.learned:
                moment.unlocked.append(pid)
            memory = explicit_review(memory, g.rating, at, scheduler)
            if g.retrieved:
                old_depth = memory.depth
                memory = promote_depth(memory, ladder=question.effective_ladder, multi_point=multi, study_day=day)
                if memory.depth > old_depth and old_depth > 0:
                    moment.depth_up.append({"point_id": pid, "depth": memory.depth})
            after = memory.stability_days
            crossed = [m for m in MILESTONE_DAYS if before < m <= after]
            if crossed:
                moment.milestones.append({"point_id": pid, "from_days": round(before, 1), "to_days": round(after, 1)})
            state.memories[pid] = memory
        if attempt.correct is False or g.rating == AGAIN:
            moment.diagnosis = {
                "error_type": wrong_type,
                "suspects": [{"point_id": pid, "p": round(1 / max(1, len(primaries)), 3)} for pid in primaries],
            }

    # —— 涟漪 ——
    if g.retrieved and attempt.correct:
        for credit in ripple_credits(question, graph):
            memory = state.memories.get(credit.point_id)
            if memory is None:
                continue
            updated, given = implicit_credit(memory, credit.weight, at, scheduler)
            if given:
                state.memories[credit.point_id] = updated
                state.ripple_credits += 1
                moment.ripple.append({"point_id": credit.point_id, "weight": credit.weight, "channel": credit.channel})
        if moment.ripple:
            _bump_daily(state, day, "ripple", len(moment.ripple))

    # —— 错因基因 ——
    if attempt.correct is False and wrong_type:
        for pid in primaries:
            key = (wrong_type, pid)
            state.genes[key] = trigger(state.genes.get(key, Gene(wrong_type, pid)), at, confident=g.confident_error)
    elif g.retrieved:
        for pid in primaries:
            for key, gene in list(state.genes.items()):
                if key[1] == pid and gene.weight > 0:
                    updated, cured = avoid(gene, at, day)
                    state.genes[key] = updated
                    if cured:
                        moment.cured.append({"error_type": key[0], "point_id": pid})

    _keep_highlights(state, day, moment)
    touched = state.touched.setdefault(day, set())
    touched.update(primaries)
    touched.update(item["point_id"] for item in moment.ripple)
    if moment.unlocked:
        _bump_daily(state, day, "new", len(moment.unlocked))

    # —— 熟题退休与回马枪 ——
    fast = g.evidence == "fast" or (g.evidence == "normal" and stat.last_correct is True)
    streak = stat.fast_streak + 1 if attempt.correct and fast else 0
    retired = stat.retired or streak >= RETIRE_STREAK
    moment.retired = retired and not stat.retired
    state.questions[question.id] = replace(
        stat,
        attempts=stat.attempts + 1,
        last_correct=attempt.correct,
        last_at=at,
        fast_streak=streak,
        retired=retired,
    )
    state.answers += 1
    _settle_retests(state, primaries, g, at, day)
    if g.rating == AGAIN and primaries:
        reason = "guess" if g.evidence == "guess" else ("confident" if g.confident_error else "wrong")
        if g.evidence == "unknown":
            reason = "unknown"
        due_index = state.answers + RETEST_AFTER_ANSWERS
        state.retests.append(Retest(question.id, tuple(primaries), 1, due_index=due_index, created_at=at, reason=reason))
    return moment


def _settle_retests(state: EngineState, primaries: list[str], g: Grade, at: datetime, day: str) -> None:
    keep: list[Retest] = []
    covered = set(primaries)
    for retest in state.retests:
        if retest.created_at is not None and as_utc(at) - as_utc(retest.created_at) > RETEST_FORGET:
            continue  # 一个月都没复考上：交给记忆曲线，不再挂着
        due = (retest.due_index is not None and state.answers >= retest.due_index) or (
            retest.due_day is not None and day >= retest.due_day
        )
        if not covered.intersection(retest.point_ids) or not due:
            keep.append(retest)
            continue
        if g.rating == AGAIN:
            continue  # 回马枪失守：上面会重新挂一条第 1 阶段
        if retest.stage < 3:
            offset = RETEST_DAY_OFFSETS[retest.stage - 1]
            due_day = DEFAULT_CALENDAR.study_day_of(as_utc(at)) + timedelta(days=offset)
            keep.append(replace(retest, stage=retest.stage + 1, due_index=None, due_day=due_day.isoformat()))
    state.retests = keep


def fold(
    attempts: Iterable[Attempt],
    questions: Mapping[int, QuestionInfo],
    graph: Graph,
    *,
    scheduler: Scheduler | None = None,
    params: PredictParams = PredictParams(),
    priors: Mapping[str, float] | None = None,
    keep_moments_after: datetime | None = None,
) -> tuple[EngineState, list[Moment]]:
    state = EngineState()
    moments: list[Moment] = []
    for attempt in sorted(attempts, key=lambda a: (as_utc(a.at), a.event_id)):
        question = questions.get(attempt.question_id)
        if question is None or not question.coverage:
            continue
        moment = apply_attempt(state, attempt, question, graph, scheduler=scheduler, params=params, priors=priors)
        if keep_moments_after is None or as_utc(attempt.at) >= as_utc(keep_moments_after):
            moments.append(moment)
    return state, moments


__all__ = ["EngineState", "Moment", "QuestionStat", "Retest", "apply_attempt", "fold", "study_day"]
