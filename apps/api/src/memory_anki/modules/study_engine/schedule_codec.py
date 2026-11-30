"""排期状态与 JSON 互转（写进 ``review_log.schedule_json``）。时间一律存带 +00:00 的 UTC。"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from .calendar import as_utc
from .fsrs_card import FsrsCard
from .intraday import Intraday
from .rating import UnitSchedule


def _dt(value: datetime | None) -> str | None:
    return as_utc(value).isoformat() if value else None


def _d(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _parse_dt(value: Any) -> datetime | None:
    return as_utc(datetime.fromisoformat(str(value))) if value else None


def _parse_d(value: Any) -> date | None:
    return date.fromisoformat(str(value)[:10]) if value else None


def encode(schedule: UnitSchedule) -> dict[str, Any]:
    card, intraday = schedule.card, schedule.intraday
    return {
        "unit_id": schedule.unit_id,
        "due_date": schedule.due_date.isoformat(),
        "has_passed": schedule.has_passed,
        "stage_index": schedule.stage_index,
        "card": {
            "stability": card.stability,
            "difficulty": card.difficulty,
            "state": card.state,
            "step": card.step,
            "due_at": _dt(card.due_at),
            "last_review": _dt(card.last_review),
        },
        "intraday": {
            "day": _d(intraday.day),
            "due_at": _dt(intraday.due_at),
            "retries": intraday.retries,
            "step_pending": intraday.step_pending,
        },
        "early_step": schedule.early_step,
        "lapse_original_days": schedule.lapse_original_days,
        "lapse_started_on": _d(schedule.lapse_started_on),
        "last_passed_at": _dt(schedule.last_passed_at),
    }


def decode(raw: dict[str, Any]) -> UnitSchedule:
    card = raw.get("card") or {}
    intraday = raw.get("intraday") or {}
    return UnitSchedule(
        unit_id=str(raw["unit_id"]),
        due_date=date.fromisoformat(str(raw["due_date"])[:10]),
        has_passed=bool(raw.get("has_passed")),
        stage_index=int(raw.get("stage_index") or 0),
        card=FsrsCard(
            stability=card.get("stability"),
            difficulty=card.get("difficulty"),
            state=int(card.get("state") or 1),
            step=card.get("step"),
            due_at=_parse_dt(card.get("due_at")),
            last_review=_parse_dt(card.get("last_review")),
        ),
        intraday=Intraday(
            day=_parse_d(intraday.get("day")),
            due_at=_parse_dt(intraday.get("due_at")),
            retries=int(intraday.get("retries") or 0),
            step_pending=bool(intraday.get("step_pending")),
        ),
        early_step=raw.get("early_step"),
        lapse_original_days=raw.get("lapse_original_days"),
        lapse_started_on=_parse_d(raw.get("lapse_started_on")),
        last_passed_at=_parse_dt(raw.get("last_passed_at")),
    )
