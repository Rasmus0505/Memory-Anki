"""历史回放（白皮书 8.1）：按时间顺序重放全部作答，每次作答之前让新旧两套规则各自预测，再与实际比较。

旧规则基线 = 现行刷题流实际掌握的信息：只知道“这题上次对不对、隔了几天”（近 3 天答对就跳过）。
它的预测取“上次答错 / 上次答对 / 第一次见”三组在当时之前的历史正确率。

四道门槛（全部达到才允许接管排期）：
1. 新引擎对数损失比基线低 ≥ 5%
2. 校准误差 ≤ 0.05
3. 新引擎认为“不必再出”的作答：实际正确率 ≥ 93%，且占比 ≥ 15%
4. 实际答错的作答里，新引擎当时会优先安排的比例 ≥ 旧规则
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from datetime import timedelta

from fsrs import Scheduler

from ..calendar import as_utc
from . import metrics
from .fold import EngineState, apply_attempt
from .model import Attempt, Graph, QuestionInfo
from .predict import PredictParams
from .selector import skippable

SKIP_RECENT_DAYS = 3
SPACED_GAP = timedelta(hours=12)

GATES = {
    "log_loss_gain": 0.05,
    "ece_max": 0.05,
    "skip_accuracy_min": 0.93,
    "skip_share_min": 0.15,
}


@dataclass
class _Baseline:
    groups: dict[str, list[int]] = field(default_factory=lambda: {"wrong": [0, 0], "right": [0, 0], "new": [0, 0]})
    last: dict[int, tuple[bool, object]] = field(default_factory=dict)

    def predict(self, qid: int) -> float:
        key = "new" if qid not in self.last else ("right" if self.last[qid][0] else "wrong")
        hit, n = self.groups[key]
        prior = {"wrong": 0.63, "right": 0.85, "new": 0.8}[key]
        return (hit + prior * 5) / (n + 5)

    def would_show(self, qid: int, at) -> bool:
        if qid not in self.last:
            return True
        correct, when = self.last[qid]
        return not (correct and (at - when) < timedelta(days=SKIP_RECENT_DAYS))

    def observe(self, qid: int, correct: bool, at) -> None:
        key = "new" if qid not in self.last else ("right" if self.last[qid][0] else "wrong")
        self.groups[key][0] += 1 if correct else 0
        self.groups[key][1] += 1
        self.last[qid] = (correct, at)


@dataclass
class ReplayReport:
    params: PredictParams
    new_all: dict
    old_all: dict
    new_spaced: dict
    old_spaced: dict
    skip_share: float
    skip_accuracy: float | None
    capture_new: float | None
    capture_old: float | None
    calibration: list[dict]
    gates: dict
    passed: bool
    attempts: int


def run(
    attempts: Iterable[Attempt],
    questions: Mapping[int, QuestionInfo],
    graph: Graph,
    *,
    params: PredictParams = PredictParams(),
    scheduler: Scheduler | None = None,
    priors: Mapping[str, float] | None = None,
) -> ReplayReport:
    ordered = sorted(
        (a for a in attempts if a.correct is not None and a.question_id in questions),
        key=lambda a: (as_utc(a.at), a.event_id),
    )
    state = EngineState()
    base = _Baseline()
    hub_cut = graph.hub_threshold()
    new_pairs: list[tuple[float, bool]] = []
    old_pairs: list[tuple[float, bool]] = []
    new_spaced: list[tuple[float, bool]] = []
    old_spaced: list[tuple[float, bool]] = []
    skipped: list[bool] = []
    wrong_new = wrong_old = wrong_total = 0
    for attempt in ordered:
        q = questions[attempt.question_id]
        if not q.coverage:
            continue
        at = as_utc(attempt.at)
        correct = bool(attempt.correct)
        p_new = state.predict(q, at, scheduler, params, priors)
        p_old = base.predict(q.id)
        new_pairs.append((p_new, correct))
        old_pairs.append((p_old, correct))
        stat = state.questions.get(q.id)
        if stat and stat.last_at and at - stat.last_at >= SPACED_GAP:
            new_spaced.append((p_new, correct))
            old_spaced.append((p_old, correct))
        skip = skippable(state, graph, q, at, p_new, hub_cut=hub_cut, scheduler=scheduler)
        if skip:
            skipped.append(correct)
        if not correct:
            wrong_total += 1
            wrong_new += 0 if skip else 1
            wrong_old += 1 if base.would_show(q.id, at) else 0
        apply_attempt(state, attempt, q, graph, scheduler=scheduler, params=params, priors=priors)
        base.observe(q.id, correct, at)

    new_all, old_all = metrics.summary(new_pairs), metrics.summary(old_pairs)
    skip_share = len(skipped) / len(new_pairs) if new_pairs else 0.0
    skip_acc = (sum(skipped) / len(skipped)) if skipped else None
    capture_new = wrong_new / wrong_total if wrong_total else None
    capture_old = wrong_old / wrong_total if wrong_total else None
    gain = None
    if new_all["log_loss"] is not None and old_all["log_loss"]:
        gain = 1 - new_all["log_loss"] / old_all["log_loss"]
    gates = {
        "log_loss": {"value": gain, "need": GATES["log_loss_gain"], "ok": gain is not None and gain >= GATES["log_loss_gain"]},
        "calibration": {
            "value": new_all["ece"],
            "need": GATES["ece_max"],
            "ok": new_all["ece"] is not None and new_all["ece"] <= GATES["ece_max"],
        },
        "skip": {
            "value": {"share": skip_share, "accuracy": skip_acc},
            "need": {"share": GATES["skip_share_min"], "accuracy": GATES["skip_accuracy_min"]},
            "ok": skip_acc is not None
            and skip_acc >= GATES["skip_accuracy_min"]
            and skip_share >= GATES["skip_share_min"],
        },
        "capture": {
            "value": capture_new,
            "need": capture_old,
            "ok": capture_new is not None and capture_old is not None and capture_new >= capture_old,
        },
    }
    return ReplayReport(
        params=params,
        new_all=new_all,
        old_all=old_all,
        new_spaced=metrics.summary(new_spaced),
        old_spaced=metrics.summary(old_spaced),
        skip_share=skip_share,
        skip_accuracy=skip_acc,
        capture_new=capture_new,
        capture_old=capture_old,
        calibration=metrics.calibration_bins(new_pairs),
        gates=gates,
        passed=all(g["ok"] for g in gates.values()),
        attempts=len(new_pairs),
    )


def fit(
    attempts: list[Attempt],
    questions: Mapping[int, QuestionInfo],
    graph: Graph,
    *,
    scheduler: Scheduler | None = None,
    priors: Mapping[str, float] | None = None,
) -> PredictParams:
    """在前一半（按时间）作答上网格搜索三个参数，避免用评测数据调参。"""
    ordered = sorted(attempts, key=lambda a: (as_utc(a.at), a.event_id))
    head = ordered[: max(1, len(ordered) // 2)]
    best: tuple[float, PredictParams] | None = None
    grid = [
        replace(PredictParams(), guess_scale=g, slip=s, unseen_recall=u, recognition_floor=f)
        for g in (1.3, 2.0)
        for s in (0.06, 0.12)
        for u in (0.55, 0.75)
        for f in (0.0, 0.3, 0.5, 0.7)
    ]
    for params in grid:
        report = run(head, questions, graph, params=params, scheduler=scheduler, priors=priors)
        loss = report.new_all["log_loss"]
        if loss is not None and (best is None or loss < best[0]):
            best = (loss, params)
    return best[1] if best else PredictParams()


__all__ = ["GATES", "ReplayReport", "fit", "run"]
