"""预测“这题你会答对的概率”（白皮书 3.3 / 附录 B.2）。

P(答对 q) = g + (1 − g − s) · Π R_i ^ w_i
g：猜中下限（选择题 ≈ 1/选项数，乘一个可拟合的系数，因为排除法让真实下限更高）
s：失误率。R_i：各覆盖点此刻的把握；从没学过的点用所在单元的记忆作先验。
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from .model import QuestionInfo


@dataclass(frozen=True)
class PredictParams:
    # 默认值 = 2026-12-10 在用户历史前一半作答上拟合的结果（见 replay.fit）
    guess_scale: float = 2.0
    subjective_guess: float = 0.05
    slip: float = 0.12
    # 没有任何先验时，没学过的点按这个把握算（读过导图但没做过题）
    unseen_recall: float = 0.55
    # 选择题“认得出”的底：再认记忆比回忆衰退得慢（Bahrick 1984；用户数据：隔 2–30+ 天正确率都在 85–87%）
    recognition_floor: float = 0.7


def guess_floor(question: QuestionInfo, params: PredictParams) -> float:
    if question.subjective:
        return params.subjective_guess
    options = max(2, int(question.option_count or 4))
    return min(0.6, params.guess_scale / options)


def predict(
    question: QuestionInfo,
    recall_of: Callable[[str], float | None],
    params: PredictParams = PredictParams(),
    prior_of: Mapping[str, float] | None = None,
    item_bias: float = 0.0,
) -> float:
    g = guess_floor(question, params)
    s = params.slip
    if not question.coverage:
        know = params.unseen_recall
    else:
        log_sum = 0.0
        for c in question.coverage:
            r = recall_of(c.point_id)
            if r is None:
                r = (prior_of or {}).get(c.point_id, params.unseen_recall)
            log_sum += c.weight * math.log(max(1e-4, min(1.0, r)))
        know = math.exp(log_sum)
    if not question.subjective:
        know = params.recognition_floor + (1.0 - params.recognition_floor) * know
    # item_bias：这道题本身比“它考的点”难 / 易多少（在线学到的题目难度，类似 IRT 的题目参数）
    return max(0.02, min(0.98, g + (1.0 - g - s) * know + item_bias))


def update_bias(bias: float, n: int, predicted: float, correct: bool) -> float:
    """题目难度的在线更新：残差的收缩平均（前几次作答影响大，之后趋稳）。"""
    residual = (1.0 if correct else 0.0) - predicted
    return max(-0.5, min(0.5, bias + residual / (n + 3)))


def _logit(p: float) -> float:
    p = min(0.999, max(0.001, p))
    return math.log(p / (1 - p))


def _sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


FEATURES = ("bias", "memory", "last", "gap", "seen", "item", "point_form")


@dataclass
class OnlineCalibrator:
    """在线校准层（Platt 缩放 + 题目历史）：用你自己的作答不断校准“记忆模型 → 答对概率”。

    特征：记忆模型的 logit、这题上次对 / 错、距上次的天数、做过几次、题目难度残差、
    这些知识点在“别的题”上的近期表现（知识点层独有的信息：旧规则只看得到同一道题）。
    初始权重让输出等于记忆模型本身；每答一题做一步梯度更新（逐题预测、逐题学习，不偷看未来）。
    """

    weights: list[float] | None = None
    lr: float = 0.03
    l2: float = 0.001

    def __post_init__(self) -> None:
        if self.weights is None:
            self.weights = [0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0]

    @staticmethod
    def features(
        base_p: float, *, last: bool | None, gap_days: float | None, seen: int, item: float, point_form: float = 0.0
    ) -> list[float]:
        return [
            1.0,
            _logit(base_p),
            0.0 if last is None else (1.0 if last else -1.0),
            math.log1p(max(0.0, gap_days)) if gap_days is not None else 0.0,
            min(seen, 10) / 10.0,
            item,
            point_form,
        ]

    def p(self, x: list[float]) -> float:
        assert self.weights is not None
        return min(0.98, max(0.02, _sigmoid(sum(w * v for w, v in zip(self.weights, x, strict=True)))))

    def update(self, x: list[float], correct: bool) -> None:
        assert self.weights is not None
        err = (1.0 if correct else 0.0) - self.p(x)
        self.weights = [
            w + self.lr * (err * v - (self.l2 * w if i > 1 else 0.0))
            for i, (w, v) in enumerate(zip(self.weights, x, strict=True))
        ]


__all__ = ["FEATURES", "OnlineCalibrator", "PredictParams", "guess_floor", "predict", "update_bias"]
