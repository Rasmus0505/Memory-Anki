"""知识点的双轴状态（白皮书 3.1 / 北极星 4.1）：记忆轴（FSRS）+ 深度轴（0–4）。

- 显式复习：主考点按四档评分走一次 FSRS。
- 隐式信用（涟漪）：稳定度向“完整复习一次后的值”移动 w，复习时钟也前移 w；w=1 等于一次完整复习。
- 嫌疑：多点题答错但没找到病根时，各点按“是断点的可能性”记嫌疑，压低预测把握，下次答对即清除。
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime

from fsrs import Scheduler

from ..calendar import as_utc
from ..fsrs_card import FsrsCard, retrievability, review
from .grading import GOOD

# 只有此刻把握低于它的点才拿涟漪信用：刚复习过的点再刷一次只会让间隔失真。
CREDIT_MAX_R = 0.9
DEPTH_MAX = 4


@dataclass(frozen=True)
class PointMemory:
    card: FsrsCard = FsrsCard()
    first_seen: datetime | None = None
    last_explicit: datetime | None = None
    reviews: int = 0
    lapses: int = 0
    implicit_credits: int = 0
    depth: int = 0
    # 深度 4 需要在两个不同学习日通过迁移题
    transfer_days: tuple[str, ...] = ()
    suspicion: float = 0.0

    @property
    def learned(self) -> bool:
        return self.card.stability is not None and self.card.last_review is not None

    @property
    def stability_days(self) -> float:
        return float(self.card.stability or 0.0)


def recall(memory: PointMemory, at: datetime, scheduler: Scheduler | None = None) -> float:
    """此刻想起的把握，扣掉嫌疑。"""
    r = retrievability(memory.card, at=at, scheduler=scheduler)
    return max(0.0, r * (1.0 - 0.5 * min(1.0, memory.suspicion)))


def explicit_review(
    memory: PointMemory, rating: int, at: datetime, scheduler: Scheduler | None = None
) -> PointMemory:
    at = as_utc(at)
    was_learned = memory.learned
    card = review(memory.card, rating, at=at, scheduler=scheduler)
    return replace(
        memory,
        card=card,
        first_seen=memory.first_seen or at,
        last_explicit=at,
        reviews=memory.reviews + 1,
        lapses=memory.lapses + (1 if rating == 1 and was_learned else 0),
        suspicion=0.0 if rating >= 2 else memory.suspicion,
    )


def implicit_credit(
    memory: PointMemory, weight: float, at: datetime, scheduler: Scheduler | None = None
) -> tuple[PointMemory, bool]:
    """涟漪信用。返回 (新状态, 是否真的给了信用)。没学过的点、此刻还很牢的点不给。"""
    w = max(0.0, min(1.0, float(weight)))
    if w <= 0 or not memory.learned:
        return memory, False
    at = as_utc(at)
    if retrievability(memory.card, at=at, scheduler=scheduler) >= CREDIT_MAX_R:
        return memory, False
    full = review(memory.card, GOOD, at=at, scheduler=scheduler)
    old_s = float(memory.card.stability or 0.0)
    new_s = old_s + w * (float(full.stability or old_s) - old_s)
    last = as_utc(memory.card.last_review) if memory.card.last_review else at
    moved = last + (at - last) * w
    card = replace(memory.card, stability=new_s, last_review=moved, due_at=full.due_at)
    return replace(memory, card=card, implicit_credits=memory.implicit_credits + 1), True


def suspect(memory: PointMemory, probability: float) -> PointMemory:
    return replace(memory, suspicion=min(1.0, memory.suspicion + max(0.0, probability)))


def promote_depth(memory: PointMemory, *, ladder: int, multi_point: bool, study_day: str) -> PointMemory:
    """深度只靠显式、真正想起来的作答提升；涟漪不动它（一道基础题做 50 遍也升不了层）。"""
    target = 1
    if ladder >= 2 or multi_point:
        target = 2
    if ladder >= 3 and multi_point:
        target = 3
    days = memory.transfer_days
    if ladder >= 4:
        days = tuple(sorted({*days, study_day}))
        target = 4 if len(days) >= 2 else 3
    return replace(memory, depth=max(memory.depth, min(DEPTH_MAX, target)), transfer_days=days)


__all__ = [
    "CREDIT_MAX_R",
    "PointMemory",
    "explicit_review",
    "implicit_credit",
    "promote_depth",
    "recall",
    "suspect",
]
