from __future__ import annotations

import logging
import os
import re
from datetime import UTC, date, datetime, time, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

logger = logging.getLogger(__name__)

LOCAL_TZ_ENV = "MEMORY_ANKI_LOCAL_TZ"
STUDY_DAY_START_HOUR_ENV = "MEMORY_ANKI_DAY_START_HOUR"
# A study day starts at 03:00 local time, not 00:00. Studying at 00:30 belongs
# to the evening that just ended, so the due queue must not roll forward yet.
DEFAULT_STUDY_DAY_START_HOUR = 3


def utc_now() -> datetime:
    return datetime.now(UTC)


def utc_now_naive() -> datetime:
    return utc_now().replace(tzinfo=None)


def iso_utc_now(timespec: str = "auto") -> str:
    return utc_now().isoformat(timespec=timespec)


def ensure_utc_naive(value: datetime) -> datetime:
    """Normalize any datetime to UTC-naive storage form."""
    if value.tzinfo is None:
        return value.replace(tzinfo=None)
    return value.astimezone(UTC).replace(tzinfo=None)


def to_api_datetime(value: datetime | None, *, timespec: str = "auto") -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        aware = value.replace(tzinfo=UTC)
    else:
        aware = value.astimezone(UTC)
    return aware.isoformat(timespec=timespec)


def resolve_local_timezone() -> tzinfo:
    configured = os.environ.get(LOCAL_TZ_ENV, "").strip()
    if configured:
        resolved = _parse_configured_zone(configured)
        if resolved is not None:
            return resolved
        logger.warning(
            "Ignoring invalid %s=%r; falling back to Beijing time.",
            LOCAL_TZ_ENV,
            configured,
        )
    return timezone(timedelta(hours=8))


def study_day_start_hour() -> int:
    configured = os.environ.get(STUDY_DAY_START_HOUR_ENV, "").strip()
    if configured:
        try:
            hour = int(configured)
        except ValueError:
            hour = -1
        if 0 <= hour <= 23:
            return hour
        logger.warning(
            "Ignoring invalid %s=%r; falling back to %02d:00.",
            STUDY_DAY_START_HOUR_ENV,
            configured,
            DEFAULT_STUDY_DAY_START_HOUR,
        )
    return DEFAULT_STUDY_DAY_START_HOUR


def study_day_of(value: datetime, tz: tzinfo | None = None) -> date:
    zone = tz or resolve_local_timezone()
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    local = value.astimezone(zone)
    return (local - timedelta(hours=study_day_start_hour())).date()


def local_day(tz_name: str | None = None) -> date:
    """Current study day in the request zone, or the product zone when absent."""
    if not tz_name:
        return study_day_of(utc_now(), resolve_local_timezone())
    try:
        zone = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"invalid timezone: {tz_name}") from exc
    return study_day_of(utc_now(), zone)


def _parse_configured_zone(value: str) -> tzinfo | None:
    """Parse ``MEMORY_ANKI_LOCAL_TZ``; return None when it is unusable."""
    normalized = value.strip()
    if not normalized:
        return None
    if normalized.upper() == "UTC":
        return UTC
    # Fixed offsets do not need a tzdata entry, which Windows Python may lack.
    match = re.fullmatch(r"(?P<sign>[+-])(?P<hours>\d{1,2})(?::?(?P<minutes>\d{2}))?", normalized)
    if match:
        sign = 1 if match.group("sign") == "+" else -1
        delta = timedelta(
            hours=int(match.group("hours")),
            minutes=int(match.group("minutes") or 0),
        )
        return timezone(sign * delta)
    try:
        return ZoneInfo(normalized)
    except (ZoneInfoNotFoundError, ValueError, KeyError):
        return None


def local_calendar_day_of(value: datetime, tz: tzinfo | None = None) -> date:
    """Study day of an instant. See :func:`study_day_of`."""
    return study_day_of(value, tz)


def local_calendar_day_bounds_as_utc_naive(
    day: date | None = None,
    tz: tzinfo | None = None,
) -> tuple[datetime, datetime]:
    zone = tz or resolve_local_timezone()
    start_hour = study_day_start_hour()
    target = day or study_day_of(utc_now(), zone)
    start_local = datetime.combine(target, time(hour=start_hour), tzinfo=zone)
    end_local = datetime.combine(target + timedelta(days=1), time(hour=start_hour), tzinfo=zone)
    return (
        start_local.astimezone(UTC).replace(tzinfo=None),
        end_local.astimezone(UTC).replace(tzinfo=None),
    )


def local_calendar_day_start_as_utc_naive(day: date | None = None) -> datetime:
    return local_calendar_day_bounds_as_utc_naive(day)[0]


__all__ = [
    "DEFAULT_STUDY_DAY_START_HOUR",
    "LOCAL_TZ_ENV",
    "STUDY_DAY_START_HOUR_ENV",
    "ensure_utc_naive",
    "iso_utc_now",
    "local_calendar_day_bounds_as_utc_naive",
    "local_calendar_day_of",
    "local_calendar_day_start_as_utc_naive",
    "local_day",
    "resolve_local_timezone",
    "study_day_of",
    "study_day_start_hour",
    "to_api_datetime",
    "utc_now",
    "utc_now_naive",
]
