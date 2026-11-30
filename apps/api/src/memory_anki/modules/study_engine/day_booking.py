"""一次评分落到哪一天：FSRS 数学 + 产品规则（见 ``day_rules``）。"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from fsrs import Scheduler

from . import day_rules as rules
from .calendar import StudyCalendar
from .fsrs_card import FsrsCard, review
from .horizon import ExamHorizon


@dataclass(frozen=True)
class DayBooking:
    card: FsrsCard
    due_date: date
    passed: bool
    schedule_changed: bool
    raw_interval_days: int
    interval_days: int
    anchor_applied: bool
    guardrail_applied: bool
    early_step: int | None
    lapse_original_days: int | None
    lapse_started_on: date | None


def book_day(
    *,
    card: FsrsCard,
    has_passed: bool,
    rating: int,
    today: date,
    calendar: StudyCalendar,
    schedule_locked: bool,
    locked_due_date: date | None,
    previous_interval_days: int,
    early_step: int | None,
    step_pending: bool,
    lapse_original_days: int | None,
    lapse_started_on: date | None,
    fuzz_key: str | None,
    horizon: ExamHorizon | None,
    scheduler: Scheduler | None = None,
) -> DayBooking:
    """``schedule_locked``：提前复习（还没到期）时的通过只记录、不挪排期，FSRS 也不学。"""
    passed = rating >= 2
    use_fsrs = not (passed and schedule_locked)
    next_card = card
    raw_interval = 0
    if use_fsrs:
        # 评分时刻固定在学习日的 UTC 04:00，预览和提交永远同一天。
        rated_at = datetime.combine(today, time(4), tzinfo=UTC)
        next_card = review(card, rating, at=rated_at, scheduler=scheduler)
        raw_due = calendar.study_day_of(next_card.due_at) if next_card.due_at else today
        raw_interval = max(0, (raw_due - today).days)

    previous = max(0, int(previous_interval_days))
    anchored = early_step is not None and int(early_step) < rules.ANCHOR_GRADUATED_STEP
    next_step = rules.next_anchor_step(
        rating=rating, early_step=early_step, step_pending=step_pending, was_passed=has_passed
    )
    lapse_original = lapse_original_days
    lapse_started = lapse_started_on
    anchor_applied = False
    guardrail_applied = False

    if not passed:
        due = today
        interval = 0
        if not anchored and previous >= rules.LAPSE_MIN_PREVIOUS_DAYS and lapse_original is None:
            lapse_original = previous
            lapse_started = today
    elif schedule_locked:
        due = locked_due_date or today
        interval = max(0, (due - today).days)
    elif anchored:
        interval = rules.anchor_interval_days(
            rating=rating, step_pending=step_pending, was_passed=has_passed
        )
        anchor_applied = True
        due = today + timedelta(days=interval)
    else:
        if lapse_original is not None and lapse_started is not None and today > lapse_started:
            interval = rules.lapse_recovery_days(
                rating=rating, original_interval_days=lapse_original
            )
            lapse_original = None
            lapse_started = None
            guardrail_applied = True
        else:
            interval = max(rules.MIN_PASSED_INTERVAL_DAYS, raw_interval)
            if rating == 2:
                low, high = rules.hard_band_days(previous)
                guarded = min(max(interval, low), high)
                guardrail_applied = guarded != interval
                interval = guarded
            else:
                cap = rules.young_cap_days(rating=rating, previous_interval_days=previous)
                if cap is not None and interval > cap:
                    interval = cap
                    guardrail_applied = True
        if fuzz_key and interval >= rules.FUZZ_MIN_INTERVAL_DAYS:
            offset = rules.fuzz_offset(interval, f"{fuzz_key}:fsrs")
            if offset:
                interval = max(1, interval + offset)
        due = today + timedelta(days=interval)
        if horizon is not None:
            due = horizon.schedule(interval, today=today, seed=fuzz_key)
            interval = max(1, (due - today).days)

    return DayBooking(
        card=next_card,
        due_date=due,
        passed=passed,
        schedule_changed=not (passed and schedule_locked),
        raw_interval_days=raw_interval,
        interval_days=interval,
        anchor_applied=anchor_applied,
        guardrail_applied=guardrail_applied,
        early_step=next_step,
        lapse_original_days=lapse_original,
        lapse_started_on=lapse_started,
    )


def project_stage(*, current_stage: int, rating: int, booking: DayBooking) -> int:
    """旧阶梯显示位置（只给界面上的「N 天级」标签用）。"""
    stage = rules.clamp_stage(current_stage)
    if not booking.schedule_changed:
        return stage
    if rating == 1:
        return 0
    interval = (
        booking.interval_days
        if booking.anchor_applied or booking.guardrail_applied
        else booking.raw_interval_days
    )
    return max(rules.MIN_PASSED_STAGE_INDEX, rules.stage_for_interval(interval))
