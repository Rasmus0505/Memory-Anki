"""当天的再次出现：FSRS 只按天排，同一天里什么时候再出由这里决定。

- 第一次通过（且不是「轻松」）：20 分钟后复查一次；
- 「忘记」：10 分钟、1 小时、3 小时后各重练一次，最多三次，之后排到明天；
- 重练终于通过：直接排明天（隔夜就是确认），不再叠加当天复查；
- 提前复习的通过：当天安排原样不动。

用真实时间而不是"隔几张卡"，所以快刷慢刷间隔都一样。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

STEP_DELAY = timedelta(minutes=20)
RETRY_DELAYS: tuple[timedelta, ...] = (
    timedelta(minutes=10),
    timedelta(minutes=60),
    timedelta(minutes=180),
)
MAX_RETRIES_PER_DAY = len(RETRY_DELAYS)

IntradayKind = Literal["retry", "step"]


@dataclass(frozen=True)
class Intraday:
    day: date | None = None
    due_at: datetime | None = None
    retries: int = 0
    step_pending: bool = False

    def for_day(self, today: date) -> Intraday:
        return self if self.day == today else Intraday(day=today)


@dataclass(frozen=True)
class IntradayPlan:
    due_date: date
    due_at: datetime | None
    retries: int
    step_pending: bool
    kind: IntradayKind | None
    exhausted: bool


def plan_intraday(
    *,
    state: Intraday,
    today: date,
    now: datetime,
    rating: int,
    was_passed: bool,
    schedule_locked: bool,
    day_due_date: date,
    day_deadline: datetime,
) -> IntradayPlan:
    current = state.for_day(today)
    tomorrow = today + timedelta(days=1)
    if rating >= 2:
        if schedule_locked:
            return IntradayPlan(
                day_due_date, current.due_at, current.retries, current.step_pending, None, False
            )
        if current.step_pending:
            return IntradayPlan(max(day_due_date, tomorrow), None, 0, False, None, False)
        first_pass = not was_passed and current.retries == 0
        if first_pass and rating < 4:
            due_at = min(now + STEP_DELAY, day_deadline)
            return IntradayPlan(today, due_at, current.retries, True, "step", False)
        if current.retries > 0:
            return IntradayPlan(tomorrow, None, 0, False, None, False)
        return IntradayPlan(max(day_due_date, tomorrow), None, 0, False, None, False)

    retries = current.retries + 1
    if retries > MAX_RETRIES_PER_DAY:
        return IntradayPlan(tomorrow, None, 0, False, None, True)
    due_at = min(now + RETRY_DELAYS[retries - 1], day_deadline)
    if due_at <= now:
        return IntradayPlan(tomorrow, None, retries, False, None, True)
    return IntradayPlan(today, due_at, retries, False, "retry", False)


def minutes_until(due_at: datetime | None, now: datetime) -> int | None:
    if due_at is None:
        return None
    return max(1, round((due_at - now).total_seconds() / 60))
