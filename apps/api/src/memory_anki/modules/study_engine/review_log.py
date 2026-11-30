"""复习记录流 → 当前排期。

记录只追加：``baseline``（起点）、``rating``（一次评分，带评分后的排期）、
``undo``（撤销某一行）、``history``（迁移来的旧评分，只供分析）。

当前排期 = 最后一条仍有效的 baseline/rating 行里存的排期。撤销一行就退回到
它之前那条有效行——不需要重算 FSRS，也不会因为规则调整而改写历史。
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

SCHEDULE_KINDS = frozenset({"baseline", "rating"})


@dataclass(frozen=True)
class LogEntry:
    event_id: str
    kind: str
    schedule: dict[str, Any] | None = None
    target_event_id: str | None = None


def effective_entries(entries: Iterable[LogEntry]) -> list[LogEntry]:
    """按顺序应用后仍然有效的排期行（撤销过的去掉）。"""
    effective: list[LogEntry] = []
    for entry in entries:
        if entry.kind == "undo" and entry.target_event_id:
            effective = [e for e in effective if e.event_id != entry.target_event_id]
        elif entry.kind in SCHEDULE_KINDS:
            effective.append(entry)
    return effective


def current_schedule(entries: Iterable[LogEntry]) -> dict[str, Any] | None:
    effective = effective_entries(entries)
    return effective[-1].schedule if effective else None
