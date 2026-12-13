from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from memory_anki.modules.study_engine import intraday
from memory_anki.modules.study_engine.calendar import DAY_END_MARGIN as DAY_END_MARGIN

STEP_DELAY = intraday.STEP_DELAY
RETRY_DELAYS = intraday.RETRY_DELAYS
MAX_RETRIES_PER_DAY = intraday.MAX_RETRIES_PER_DAY
minutes_until = intraday.minutes_until
FAIL_RATING = 1


@dataclass(frozen=True)
class IntradayState(intraday.Intraday):
    """The intra-day fields persisted on a review unit."""

    @classmethod
    def empty(cls) -> IntradayState:
        return cls()

    def for_day(self, today: date) -> IntradayState:
        """A new study day starts from a clean slate."""
        if self.day != today:
            return IntradayState(day=today)
        return self

    def is_waiting(self, now: datetime) -> bool:
        """True while the unit is booked for later today."""
        return self.due_at is not None and self.due_at > now


@dataclass(frozen=True)
class IntradayPlan:
    """What the product should book after one rating."""

    due_date: date
    due_at: datetime | None
    retries: int
    step_pending: bool
    kind: Literal["retry", "step"] | None
    retry_delay: timedelta | None
    exhausted: bool

    @property
    def waiting(self) -> bool:
        return self.due_at is not None and self.kind is not None


def plan_intraday(
    *,
    state: IntradayState,
    today: date,
    now: datetime,
    rating: int,
    was_passed: bool,
    schedule_locked: bool,
    fsrs_due_date: date,
    day_deadline: datetime,
) -> IntradayPlan:
    plan = intraday.plan_intraday(
        state=state,
        today=today,
        now=now,
        rating=int(rating),
        was_passed=was_passed,
        schedule_locked=schedule_locked,
        day_due_date=fsrs_due_date,
        day_deadline=day_deadline,
    )
    delay = None
    if plan.kind == "retry":
        delay = RETRY_DELAYS[plan.retries - 1]
    elif plan.kind == "step":
        delay = STEP_DELAY
    return IntradayPlan(
        due_date=plan.due_date,
        due_at=plan.due_at,
        retries=plan.retries,
        step_pending=plan.step_pending,
        kind=plan.kind,
        retry_delay=delay,
        exhausted=plan.exhausted,
    )


def apply_plan(state: IntradayState, plan: IntradayPlan, *, today: date) -> IntradayState:
    """Persistable state after a plan."""
    return IntradayState(
        day=today,
        due_at=plan.due_at,
        retries=plan.retries,
        step_pending=plan.step_pending,
    )
