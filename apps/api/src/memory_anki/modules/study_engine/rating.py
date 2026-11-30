"""对一个复习单元评分：输入"当前排期 + 评分 + 此刻"，输出"新排期 + 这次的效果"。

纯函数，不碰数据库、不读时钟。预览四个按钮就是对同一排期各算一次。
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import date, datetime

from fsrs import Scheduler

from . import day_rules as rules
from .calendar import DEFAULT_CALENDAR, StudyCalendar, as_utc
from .day_booking import book_day, project_stage
from .fsrs_card import FsrsCard
from .horizon import ExamHorizon
from .intraday import Intraday, IntradayKind, minutes_until, plan_intraday

RATING_LABELS: dict[int, str] = {1: "忘记", 2: "困难", 3: "记得", 4: "轻松"}


@dataclass(frozen=True)
class UnitSchedule:
    """一个复习单元的全部排期状态（迁移后存进 ``unit_schedule``）。"""

    unit_id: str
    due_date: date
    has_passed: bool = False
    stage_index: int = 0
    card: FsrsCard = field(default_factory=FsrsCard)
    intraday: Intraday = field(default_factory=Intraday)
    early_step: int | None = None
    lapse_original_days: int | None = None
    lapse_started_on: date | None = None
    last_passed_at: datetime | None = None


@dataclass(frozen=True)
class RatingOutcome:
    rating: int
    schedule: UnitSchedule
    passed: bool
    due_date: date
    intraday_kind: IntradayKind | None
    intraday_due_at: datetime | None
    intraday_exhausted: bool
    retry_after_minutes: int | None
    schedule_changed: bool


def _effective_card(schedule: UnitSchedule) -> FsrsCard:
    if not schedule.card.is_empty():
        return schedule.card
    return FsrsCard.from_legacy(
        stage_index=schedule.stage_index,
        has_passed=schedule.has_passed,
        due_date=schedule.due_date,
    )


def _effective_early_step(
    schedule: UnitSchedule, *, previous_interval: int, card: FsrsCard, today: date
) -> int:
    if schedule.early_step is not None:
        return int(schedule.early_step)
    if not schedule.has_passed:
        return rules.ANCHOR_PHASE_STEP
    gap = previous_interval if card.last_review is not None else (schedule.due_date - today).days
    nominal = rules.LEGACY_STAGE_INTERVALS[rules.clamp_stage(schedule.stage_index)]
    legacy = rules.infer_legacy_early_step(booked_gap_days=max(max(0, gap), nominal))
    return rules.migrate_legacy_early_step(legacy)


def rate(
    schedule: UnitSchedule,
    rating: int,
    *,
    now: datetime,
    calendar: StudyCalendar = DEFAULT_CALENDAR,
    horizon: ExamHorizon | None = None,
    scheduler: Scheduler | None = None,
) -> RatingOutcome:
    rating = int(rating)
    if rating not in RATING_LABELS:
        raise ValueError("rating must be 1-4")
    now = as_utc(now)
    today = calendar.study_day_of(now)
    booked_due = schedule.due_date
    locked = booked_due > today
    card = _effective_card(schedule)
    reviewed_on = calendar.study_day_of(card.last_review) if card.last_review else None
    previous_interval = max(0, (booked_due - reviewed_on).days) if reviewed_on else 0
    step = _effective_early_step(
        schedule, previous_interval=previous_interval, card=card, today=today
    )
    intraday = schedule.intraday

    booking = book_day(
        card=card,
        has_passed=schedule.has_passed,
        rating=rating,
        today=today,
        calendar=calendar,
        schedule_locked=locked,
        locked_due_date=booked_due,
        previous_interval_days=previous_interval,
        early_step=step,
        step_pending=intraday.step_pending,
        lapse_original_days=schedule.lapse_original_days,
        lapse_started_on=schedule.lapse_started_on,
        fuzz_key=schedule.unit_id,
        horizon=horizon,
        scheduler=scheduler,
    )
    plan = plan_intraday(
        state=intraday,
        today=today,
        now=now,
        rating=rating,
        was_passed=schedule.has_passed,
        schedule_locked=locked,
        day_due_date=booking.due_date,
        day_deadline=calendar.day_deadline(today),
    )
    # 只排了 20 分钟复查时，锚定计数器还没真正落定；提前复习也不动它。
    persisted_step = (
        step if not booking.schedule_changed or plan.kind == "step" else booking.early_step
    )
    next_schedule = replace(
        schedule,
        due_date=plan.due_date,
        has_passed=schedule.has_passed or booking.passed,
        stage_index=project_stage(
            current_stage=schedule.stage_index, rating=rating, booking=booking
        ),
        card=booking.card,
        intraday=Intraday(
            day=today, due_at=plan.due_at, retries=plan.retries, step_pending=plan.step_pending
        ),
        early_step=persisted_step,
        lapse_original_days=booking.lapse_original_days,
        lapse_started_on=booking.lapse_started_on,
        last_passed_at=now if booking.passed else schedule.last_passed_at,
    )
    return RatingOutcome(
        rating=rating,
        schedule=next_schedule,
        passed=booking.passed,
        due_date=plan.due_date,
        intraday_kind=plan.kind,
        intraday_due_at=plan.due_at,
        intraday_exhausted=plan.exhausted,
        retry_after_minutes=minutes_until(plan.due_at, now),
        schedule_changed=booking.schedule_changed,
    )


def preview(
    schedule: UnitSchedule,
    *,
    now: datetime,
    calendar: StudyCalendar = DEFAULT_CALENDAR,
    horizon: ExamHorizon | None = None,
) -> list[RatingOutcome]:
    """四个评分按钮各自的结果，共用同一时刻。"""
    return [
        rate(schedule, rating, now=now, calendar=calendar, horizon=horizon)
        for rating in RATING_LABELS
    ]


def interval_label_days(outcome: RatingOutcome, *, today: date) -> int:
    return max(0, (outcome.due_date - today).days)


__all__ = [
    "RATING_LABELS",
    "RatingOutcome",
    "UnitSchedule",
    "interval_label_days",
    "preview",
    "rate",
]
