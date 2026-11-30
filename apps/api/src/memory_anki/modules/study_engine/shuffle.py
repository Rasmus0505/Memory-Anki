"""按种子稳定洗牌：同一种子、同一批条目永远得到同一顺序。"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any


def stable_mix(*parts: Any) -> int:
    """FNV-1a 32 位哈希（与旧版完全相同，保证换引擎后题序不变）。"""
    value = 2_166_136_261
    for part in parts:
        for char in str(part):
            value ^= ord(char)
            value = (value * 16_777_619) & 0xFFFFFFFF
    return value


def _item_id(item: Any) -> Any:
    if isinstance(item, dict):
        return item.get("id")
    return getattr(item, "id", None)


def deterministic_shuffle[T](items: Sequence[T], *, seed: int, salt: str = "") -> list[T]:
    indexed = list(enumerate(items))
    indexed.sort(
        key=lambda pair: (stable_mix(seed, "shuffle", salt, pair[0], _item_id(pair[1])), pair[0])
    )
    return [item for _, item in indexed]
