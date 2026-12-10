from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from fsrs import Card, Rating, Scheduler, State

from .calendar import as_utc

DEFAULT_RETENTION = 0.9
MAXIMUM_INTERVAL_DAYS = 365
# 旧阶梯（只作显示用的 stage 投影，不参与排期）。
LEGACY_STAGE_INTERVALS: tuple[int, ...] = (0, 1, 3, 7, 14, 30, 60, 120, 240, 365)

FSRS_RATINGS: dict[int, Rating] = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy,
}


@dataclass(frozen=True)
class FsrsCard:
    stability: float | None = None
    difficulty: float | None = None
    state: int = int(State.Learning)
    step: int | None = 0
    due_at: datetime | None = None
    last_review: datetime | None = None

    def is_empty(self) -> bool:
        """从没评过分（继承来的单元、或切换 FSRS 前的旧行）。"""
        return self.stability is None and self.last_review is None

    @classmethod
    def from_legacy(cls, *, stage_index: int, has_passed: bool, due_date: date) -> FsrsCard:
        """只有旧阶梯位置的单元：按阶梯间隔估一张像样的卡，免得成熟单元被当成新卡。"""
        stage = max(0, min(int(stage_index), len(LEGACY_STAGE_INTERVALS) - 1))
        if not has_passed and stage == 0:
            return cls()
        interval = max(1, LEGACY_STAGE_INTERVALS[stage])
        due_at = datetime.combine(due_date, time(4), tzinfo=UTC)
        return cls(
            stability=float(interval),
            difficulty=5.0,
            state=int(State.Review),
            step=None,
            due_at=due_at,
            last_review=due_at - timedelta(days=interval),
        )


def build_scheduler(
    *,
    retention: float = DEFAULT_RETENTION,
    maximum_interval: int = MAXIMUM_INTERVAL_DAYS,
) -> Scheduler:
    """确定性的 FSRS：关掉库自带的随机抖动（产品在外面用按单元稳定的抖动）。"""
    return Scheduler(
        desired_retention=retention,
        maximum_interval=maximum_interval,
        learning_steps=(),
        relearning_steps=(),
        enable_fuzzing=False,
    )


_DEFAULT_SCHEDULER: Scheduler | None = None


def default_scheduler() -> Scheduler:
    global _DEFAULT_SCHEDULER
    if _DEFAULT_SCHEDULER is None:
        _DEFAULT_SCHEDULER = build_scheduler()
    return _DEFAULT_SCHEDULER


def review(
    card: FsrsCard,
    rating: int,
    *,
    at: datetime,
    scheduler: Scheduler | None = None,
) -> FsrsCard:
    reviewed, _ = (scheduler or default_scheduler()).review_card(
        _to_library(card),
        FSRS_RATINGS[int(rating)],
        review_datetime=as_utc(at),
    )
    return FsrsCard(
        stability=reviewed.stability,
        difficulty=reviewed.difficulty,
        state=int(reviewed.state),
        step=reviewed.step,
        due_at=as_utc(reviewed.due) if reviewed.due else None,
        last_review=as_utc(reviewed.last_review) if reviewed.last_review else None,
    )


def _to_library(card: FsrsCard) -> Card:
    return Card(
        card_id=0,
        state=State(int(card.state)),
        step=card.step,
        stability=card.stability,
        difficulty=card.difficulty,
        due=as_utc(card.due_at) if card.due_at else None,
        last_review=as_utc(card.last_review) if card.last_review else None,
    )


def retrievability(card: FsrsCard, *, at: datetime, scheduler: Scheduler | None = None) -> float:
    """此刻想起它的把握（FSRS 可提取性 R）。从没复习过的卡返回 0。"""
    if card.stability is None or card.last_review is None:
        return 0.0
    return float((scheduler or default_scheduler()).get_card_retrievability(_to_library(card), as_utc(at)))
