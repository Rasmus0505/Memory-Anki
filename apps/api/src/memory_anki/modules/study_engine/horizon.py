"""考试冲刺上限：开了冲刺模式时，复习不排到考试之后。

间隔会越过考前最后一天时，把这次复习拉回考前一周内，按单元编号稳定地
分散到不同日子，避免所有长间隔单元挤在考前同一天。实在排不下就照常排。
它只缩短间隔，从不拉长。
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

END_SPREAD_DAYS = 7


def _spread_offset(seed: str, span: int) -> int:
    if span <= 0:
        return 0
    digest = hashlib.blake2b(seed.encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(digest, "big") % (span + 1)


@dataclass(frozen=True)
class ExamHorizon:
    exam_date: date
    days_left: int

    @property
    def last_due(self) -> date:
        return self.exam_date - timedelta(days=1)

    def schedule(self, interval_days: int, *, today: date, seed: str | None = None) -> date:
        due = today + timedelta(days=max(1, int(interval_days)))
        if due <= self.last_due:
            return due
        offset = _spread_offset(seed, END_SPREAD_DAYS) if seed else 0
        pulled = self.last_due - timedelta(days=offset)
        if pulled <= today:
            return due
        return pulled


def resolve_horizon(*, exam_date: Any, sprint_mode: bool, today: date) -> ExamHorizon | None:
    """冲刺模式关闭、没有考试日或考试日已到时返回 None。"""
    if not sprint_mode:
        return None
    raw = str(exam_date or "").strip()
    if not raw:
        return None
    try:
        parsed = date.fromisoformat(raw[:10])
    except ValueError:
        return None
    days_left = (parsed - today).days
    if days_left <= 0:
        return None
    return ExamHorizon(exam_date=parsed, days_left=days_left)
