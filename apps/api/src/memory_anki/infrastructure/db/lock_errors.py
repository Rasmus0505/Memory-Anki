from __future__ import annotations

from collections.abc import Iterator

_LOCK_MESSAGES = (
    "database is locked",
    "database table is locked",
    "database schema is locked",
)

# Cap on how far we follow an exception chain. Generous for real chains, and a
# hard stop if a library ever builds a cycle.
_MAX_CAUSE_DEPTH = 10


def _iter_causes(exc: BaseException) -> Iterator[BaseException]:
    seen: set[int] = set()
    current: BaseException | None = exc
    depth = 0
    while current is not None and depth < _MAX_CAUSE_DEPTH:
        if id(current) in seen:
            return
        seen.add(id(current))
        yield current
        current = current.__cause__ or current.__context__
        depth += 1


def is_sqlite_lock_error(exc: BaseException) -> bool:
    for candidate in _iter_causes(exc):
        message = str(candidate).lower()
        if any(marker in message for marker in _LOCK_MESSAGES):
            return True
    return False


__all__ = ["is_sqlite_lock_error"]
