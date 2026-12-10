"""错因基因库（北极星 6.2 / 白皮书 4.1）：你在哪个点上常犯哪类错。

- 踩中：权重 +1（又快又错再 +0.5，高置信错误订正后记得最牢，值得盯）。
- 避开：答对一道覆盖该点的题，权重 ×0.7。
- 休眠：权重 < 0.25；曾经活跃（峰值 ≥ 1）且休眠后在 ≥2 个不同学习日避开过 → “治好了”。
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime

TRIGGER = 1.0
CONFIDENT_BONUS = 0.5
AVOID_DECAY = 0.7
DORMANT_BELOW = 0.25
CURE_DAYS = 2


@dataclass(frozen=True)
class Gene:
    error_type: str
    point_id: str
    weight: float = 0.0
    peak: float = 0.0
    triggers: int = 0
    last_trigger: datetime | None = None
    avoid_days_since_trigger: tuple[str, ...] = ()
    cured_at: datetime | None = None

    @property
    def active(self) -> bool:
        return self.weight >= DORMANT_BELOW

    @property
    def key(self) -> tuple[str, str]:
        return (self.error_type, self.point_id)


def trigger(gene: Gene, at: datetime, *, confident: bool) -> Gene:
    weight = gene.weight + TRIGGER + (CONFIDENT_BONUS if confident else 0.0)
    return replace(
        gene,
        weight=weight,
        peak=max(gene.peak, weight),
        triggers=gene.triggers + 1,
        last_trigger=at,
        avoid_days_since_trigger=(),
        cured_at=None,
    )


def avoid(gene: Gene, at: datetime, study_day: str) -> tuple[Gene, bool]:
    """返回 (新基因, 是否刚刚被“治好”)。"""
    days = tuple(sorted({*gene.avoid_days_since_trigger, study_day}))
    weight = gene.weight * AVOID_DECAY
    cured_now = (
        gene.cured_at is None
        and gene.peak >= TRIGGER
        and weight < DORMANT_BELOW
        and len(days) >= CURE_DAYS
    )
    return replace(gene, weight=weight, avoid_days_since_trigger=days, cured_at=at if cured_now else gene.cured_at), (
        cured_now
    )


__all__ = ["Gene", "avoid", "trigger"]
