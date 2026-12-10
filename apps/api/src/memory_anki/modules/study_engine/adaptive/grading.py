"""把一次作答折算成记忆评分（白皮书 3.3）：对错 + 用时 + 犹豫 + 改答案 + 「不会 / 蒙的」。

依据（用户自己的数据）：8 秒内答对 → 下次正确率 90.5%；20 秒以上才答对 → 82%；答错 → 63%。
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from .model import Attempt

AGAIN, HARD, GOOD, EASY = 1, 2, 3, 4

# 正常思考窗口：窗口外的用时视为离开 / 误触，不参与快慢判断（北极星 4.2）
OBJECTIVE_WINDOW_MS = (1_000, 45_000)
SUBJECTIVE_WINDOW_MS = (3_000, 240_000)
DEFAULT_BASELINE_MS = {False: 12_000, True: 60_000}
SLOW_FACTOR = 1.6
FAST_FACTOR = 0.6


@dataclass(frozen=True)
class Grade:
    rating: int
    # wrong | unknown | guess | slow | changed | normal | fast | untimed
    evidence: str
    # 用时在正常窗口内（参与速度统计）
    clean_ms: int | None
    # 又快又错（高置信错误）：订正后超矫正，优先回马枪
    confident_error: bool = False

    @property
    def retrieved(self) -> bool:
        """真正把它想起来了（才能传涟漪、才能升深度）。"""
        return self.rating >= HARD and self.evidence not in {"guess", "unknown"}


def clean_duration(duration_ms: int | None, *, subjective: bool) -> int | None:
    if duration_ms is None:
        return None
    low, high = SUBJECTIVE_WINDOW_MS if subjective else OBJECTIVE_WINDOW_MS
    value = int(duration_ms)
    return value if low <= value <= high else None


def grade(
    attempt: Attempt,
    *,
    subjective: bool,
    baseline_ms: float | None,
    previous_correct: bool | None,
) -> Grade:
    clean = clean_duration(attempt.duration_ms, subjective=subjective)
    base = float(baseline_ms or DEFAULT_BASELINE_MS[subjective])
    if attempt.honest == "unknown":
        return Grade(AGAIN, "unknown", None)
    if attempt.correct is not True:
        fast = clean is not None and clean < base * FAST_FACTOR
        return Grade(AGAIN, "wrong", clean, confident_error=bool(fast and attempt.correct is False))
    if attempt.honest == "guess":
        return Grade(AGAIN, "guess", clean)
    if attempt.changes > 0:
        return Grade(HARD, "changed", clean)
    if clean is None:
        return Grade(GOOD, "untimed", None)
    if clean > base * SLOW_FACTOR:
        return Grade(HARD, "slow", clean)
    if clean < base * FAST_FACTOR and previous_correct is True:
        return Grade(EASY, "fast", clean)
    return Grade(GOOD, "normal", clean)


class Baseline:
    """个人用时基准：同类题（客观 / 主观）最近答对用时的中位数，滚动更新。"""

    WINDOW = 200

    def __init__(self) -> None:
        self._samples: dict[bool, list[int]] = {False: [], True: []}

    def value(self, subjective: bool) -> float | None:
        samples = self._samples[subjective]
        if len(samples) < 20:
            return None
        ordered = sorted(samples)
        return float(ordered[len(ordered) // 2])

    def observe(self, subjective: bool, grade_: Grade) -> None:
        if grade_.clean_ms is None or grade_.evidence in {"wrong", "unknown", "guess"}:
            return
        samples = self._samples[subjective]
        samples.append(grade_.clean_ms)
        if len(samples) > self.WINDOW:
            del samples[0]

    def snapshot(self) -> dict[str, float | None]:
        return {"objective": self.value(False), "subjective": self.value(True)}


def median(values: Iterable[float]) -> float | None:
    ordered = sorted(values)
    if not ordered:
        return None
    mid = len(ordered) // 2
    return float(ordered[mid]) if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2


__all__ = ["AGAIN", "EASY", "GOOD", "HARD", "Baseline", "Grade", "clean_duration", "grade", "median"]
