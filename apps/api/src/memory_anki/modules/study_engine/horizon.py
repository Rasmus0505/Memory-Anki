"""考试冲刺上限：开了冲刺模式时，复习不排到考试之后。

间隔会越过考前最后一天时，把这次复习拉回考前一周内，按单元编号稳定地
分散到不同日子，避免所有长间隔单元挤在考前同一天。实在排不下就照常排。
它只缩短间隔，从不拉长。

两个可选的冲刺参数（考研这类「考前最后几天只复习」的场景）：
- ``review_end``：复习收尾日，早于考前一天时以它为准（复习不排到它之后）。
- ``intensive_from``：从这天起进入纯复习期，间隔减半，好让每个单元在收尾前多过几轮。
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
    review_end: date | None = None
    intensive_from: date | None = None

    @property
    def last_due(self) -> date:
        before_exam = self.exam_date - timedelta(days=1)
        if self.review_end is not None and self.review_end < before_exam:
            return self.review_end
        return before_exam

    def intensive(self, today: date) -> bool:
        return self.intensive_from is not None and today >= self.intensive_from

    def schedule(self, interval_days: int, *, today: date, seed: str | None = None) -> date:
        interval = max(1, int(interval_days))
        if self.intensive(today):
            interval = max(1, (interval + 1) // 2)
        due = today + timedelta(days=interval)
        if due <= self.last_due:
            return due
        # 分散天数不超过「今天之后、收尾日之前」还剩的天数，免得拉回到今天又被放弃、排到考后。
        span = min(END_SPREAD_DAYS, (self.last_due - today).days - 1)
        offset = _spread_offset(seed, span) if seed and span > 0 else 0
        pulled = self.last_due - timedelta(days=offset)
        if pulled <= today:
            return due
        return pulled


def _day(value: Any) -> date | None:
    try:
        return date.fromisoformat(str(value or "").strip()[:10]) if value else None
    except ValueError:
        return None


def resolve_horizon(
    *,
    exam_date: Any,
    sprint_mode: bool,
    today: date,
    review_end: Any = None,
    intensive_from: Any = None,
) -> ExamHorizon | None:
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
    return ExamHorizon(
        exam_date=parsed,
        days_left=days_left,
        review_end=_day(review_end),
        intensive_from=_day(intensive_from),
    )
