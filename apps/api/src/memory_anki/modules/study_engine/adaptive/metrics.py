"""预测质量指标（引擎体检页与历史回放共用）：对数损失、Brier、校准误差、AUC、校准分箱。"""

from __future__ import annotations

import math
from collections.abc import Sequence


def log_loss(pairs: Sequence[tuple[float, bool]]) -> float | None:
    if not pairs:
        return None
    total = 0.0
    for p, y in pairs:
        p = min(1 - 1e-6, max(1e-6, p))
        total += -math.log(p if y else 1 - p)
    return total / len(pairs)


def brier(pairs: Sequence[tuple[float, bool]]) -> float | None:
    if not pairs:
        return None
    return sum((p - (1.0 if y else 0.0)) ** 2 for p, y in pairs) / len(pairs)


def calibration_bins(pairs: Sequence[tuple[float, bool]], bins: int = 10) -> list[dict]:
    buckets: list[list[tuple[float, bool]]] = [[] for _ in range(bins)]
    for p, y in pairs:
        buckets[min(bins - 1, int(p * bins))].append((p, y))
    out = []
    for i, bucket in enumerate(buckets):
        if not bucket:
            continue
        out.append(
            {
                "from": i / bins,
                "to": (i + 1) / bins,
                "n": len(bucket),
                "predicted": sum(p for p, _ in bucket) / len(bucket),
                "actual": sum(1 for _, y in bucket if y) / len(bucket),
            }
        )
    return out


def calibration_error(pairs: Sequence[tuple[float, bool]], bins: int = 10) -> float | None:
    """期望校准误差（ECE）：各分箱 |预测 − 实际| 按样本量加权。"""
    if not pairs:
        return None
    total = len(pairs)
    return sum(b["n"] / total * abs(b["predicted"] - b["actual"]) for b in calibration_bins(pairs, bins))


def auc(pairs: Sequence[tuple[float, bool]]) -> float | None:
    positives = [p for p, y in pairs if y]
    negatives = [p for p, y in pairs if not y]
    if not positives or not negatives:
        return None
    ranked = sorted([(p, 1) for p in positives] + [(p, 0) for p in negatives])
    rank_sum, i = 0.0, 0
    while i < len(ranked):
        j = i
        while j + 1 < len(ranked) and ranked[j + 1][0] == ranked[i][0]:
            j += 1
        avg_rank = (i + j) / 2 + 1
        rank_sum += avg_rank * sum(1 for k in range(i, j + 1) if ranked[k][1] == 1)
        i = j + 1
    n_pos, n_neg = len(positives), len(negatives)
    return (rank_sum - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg)


def summary(pairs: Sequence[tuple[float, bool]]) -> dict:
    return {
        "n": len(pairs),
        "log_loss": log_loss(pairs),
        "brier": brier(pairs),
        "ece": calibration_error(pairs),
        "auc": auc(pairs),
        "accuracy": (sum(1 for _, y in pairs if y) / len(pairs)) if pairs else None,
    }


__all__ = ["auc", "brier", "calibration_bins", "calibration_error", "log_loss", "summary"]
