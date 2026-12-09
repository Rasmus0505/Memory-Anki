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
