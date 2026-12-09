from __future__ import annotations

from datetime import date, datetime
from typing import Any

from memory_anki.core.time import local_day

DUE_KIND_DUE = "due"
DUE_KIND_OTHER = "other"


def legacy_unpassed_due_counts_as_marked(
    *,
    schedule_passed: bool,
    schedule_due_on: Any,
) -> bool:
    """True when the last stored quiz rating was 忘记 or 困难."""
    if schedule_due_on is None:
        return False
    if isinstance(schedule_due_on, str) and not schedule_due_on.strip():
        return False
    return not bool(schedule_passed)


def parse_due_on(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    text = str(value).strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def schedule_due_kind(due_on: date | None, *, today: date | None = None) -> str:
    current = today or local_day()
    if due_on is not None and due_on <= current:
        return DUE_KIND_DUE
    return DUE_KIND_OTHER


def question_is_due(payload: Any, *, today: date | None = None) -> bool:
    if not isinstance(payload, dict):
        return False
    return schedule_due_kind(parse_due_on(payload.get("schedule_due_on")), today=today) == DUE_KIND_DUE
