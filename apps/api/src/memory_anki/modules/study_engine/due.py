"""今天该出哪些单元。

到期 = 排期日不晚于今天。可出 = 到期，且当天的复查/重练时间已经到了
（没到点的单元今天仍算到期，但先不出，免得刚答错就又出现）。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from .calendar import as_utc
from .rating import UnitSchedule


def is_due(schedule: UnitSchedule, *, today: date) -> bool:
    return schedule.due_date <= today


def is_servable(schedule: UnitSchedule, *, today: date, now: datetime) -> bool:
    if not is_due(schedule, today=today):
        return False
    waiting_until = schedule.intraday.due_at
    return waiting_until is None or as_utc(waiting_until) <= as_utc(now)


@dataclass(frozen=True)
class DueOrderKey:
    """出卡顺序：宫殿在书架上的顺序 → 宫殿编号 → 排期日 → 单元在导图里的位置 → 编号。"""

    palace_sort_order: int
    palace_id: int
    due_date: date
    topology_order: int
    unit_id: str

    def as_tuple(self) -> tuple[int, int, date, int, str]:
        return (
            self.palace_sort_order,
            self.palace_id,
            self.due_date,
            self.topology_order,
            self.unit_id,
        )
