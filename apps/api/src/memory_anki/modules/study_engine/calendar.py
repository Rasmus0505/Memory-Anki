"""学习日历：哪一刻属于哪个学习日。

学习日从本地时间凌晨 3 点开始，凌晨 0–3 点仍算前一天。引擎从不读系统
时钟或环境变量——时区和换日小时由调用方传入，所以同一输入永远同一输出。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, timezone, tzinfo

BEIJING = timezone(timedelta(hours=8))
DEFAULT_DAY_START_HOUR = 3
# 当天最后一次重练至少要在换日前 15 分钟排完。
DAY_END_MARGIN = timedelta(minutes=15)


def as_utc(value: datetime) -> datetime:
    """无时区的值按 UTC 理解（旧库的存储约定），统一成带时区的 UTC。"""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


@dataclass(frozen=True)
class StudyCalendar:
    zone: tzinfo = BEIJING
    day_start_hour: int = DEFAULT_DAY_START_HOUR

    def study_day_of(self, instant: datetime) -> date:
        local = as_utc(instant).astimezone(self.zone)
        return (local - timedelta(hours=self.day_start_hour)).date()

    def day_start(self, day: date) -> datetime:
        """学习日 ``day`` 开始的那一刻（UTC）。"""
        local = datetime.combine(day, time(hour=self.day_start_hour), tzinfo=self.zone)
        return local.astimezone(UTC)

    def day_deadline(self, day: date) -> datetime:
        """学习日 ``day`` 里还能安排重练的最晚时刻。"""
        return self.day_start(day + timedelta(days=1)) - DAY_END_MARGIN


DEFAULT_CALENDAR = StudyCalendar()
