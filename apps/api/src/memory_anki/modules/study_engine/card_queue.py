from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from .calendar import as_utc

CardStatus = Literal["unrated", "rated", "waiting", "due"]


@dataclass(frozen=True)
class CardRating:
    unit_id: str
    occurrence: int
    rating: int
    # 这次评分之后当天还要不要再出现：'step'（复查）/ 'retry'（重练）/ None
    reappear: str | None
    reappear_at: datetime | None


@dataclass(frozen=True)
class CardItem:
    unit_id: str
    occurrence: int
    kind: Literal["source", "step", "retry"]
    status: CardStatus
    rating: int | None
    available_at: datetime | None


def build_queue(
    unit_ids: Sequence[str],
    ratings: Sequence[CardRating],
    *,
    now: datetime,
) -> list[CardItem]:
    """``ratings`` 按评分先后排列；同一次出现评了多次时只保留最后一次（后写覆盖）。"""
    now = as_utc(now)
    latest: dict[tuple[str, int], CardRating] = {}
    order: list[tuple[str, int]] = []
    for rating in ratings:
        key = (rating.unit_id, rating.occurrence)
        if key not in latest:
            order.append(key)
        latest[key] = rating

    items: list[CardItem] = []
    scope = set(unit_ids)
    for unit_id in unit_ids:
        rated = latest.get((unit_id, 0))
        items.append(
            CardItem(
                unit_id,
                0,
                "source",
                "rated" if rated else "unrated",
                rated.rating if rated else None,
                None,
            )
        )
    # 追加的出现：按产生它的那次评分的先后排在队尾。
    for unit_id, occurrence in order:
        if unit_id not in scope:
            continue
        rating = latest[(unit_id, occurrence)]
        if not rating.reappear:
            continue
        follow = latest.get((unit_id, occurrence + 1))
        at = as_utc(rating.reappear_at) if rating.reappear_at else None
        if follow is not None:
            status: CardStatus = "rated"
        elif at is not None and at > now:
            status = "waiting"
        else:
            status = "due"
        items.append(
            CardItem(
                unit_id,
                occurrence + 1,
                "step" if rating.reappear == "step" else "retry",
                status,
                follow.rating if follow else None,
                at,
            )
        )
    return items


def open_index(items: Sequence[CardItem]) -> int:
    for index, item in enumerate(items):
        if item.kind != "source" and item.status == "due":
            return index
    for index, item in enumerate(items):
        if item.status in ("unrated", "due"):
            return index
    return max(0, len(items) - 1)


def next_open_after(items: Sequence[CardItem], index: int) -> int | None:
    """评分后自动翻到哪一张：往后找第一张能做的；后面没有就回头找。"""
    for offset in range(1, len(items)):
        candidate = (index + offset) % len(items)
        if items[candidate].status in ("unrated", "due"):
            return candidate
    return None
