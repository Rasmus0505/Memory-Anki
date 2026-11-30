"""冻结时钟：让旧版服务在固定时刻运行，录出可复现的行为快照。

不依赖 freezegun：把已加载的 memory_anki 模块里的 ``datetime`` / ``date``
全局名替换成"现在"可控的子类。``isinstance`` 通过元类仍认真实类型。
"""

from __future__ import annotations

import sys
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC
from datetime import date as _real_date
from datetime import datetime as _real_datetime

_INSTANT: list[_real_datetime] = []


def _now_utc() -> _real_datetime:
    if not _INSTANT:
        return _real_datetime.now(UTC)
    return _INSTANT[-1]


class _DatetimeMeta(type):
    def __instancecheck__(cls, obj: object) -> bool:
        return isinstance(obj, _real_datetime)


class _DateMeta(type):
    def __instancecheck__(cls, obj: object) -> bool:
        return isinstance(obj, _real_date)


class FrozenDatetime(_real_datetime, metaclass=_DatetimeMeta):
    @classmethod
    def now(cls, tz=None):  # type: ignore[override]
        moment = _now_utc()
        if tz is None:
            return moment.astimezone().replace(tzinfo=None)
        return moment.astimezone(tz)

    @classmethod
    def utcnow(cls):  # type: ignore[override]
        return _now_utc().replace(tzinfo=None)

    @classmethod
    def today(cls):  # type: ignore[override]
        return cls.now()


class FrozenDate(_real_date, metaclass=_DateMeta):
    @classmethod
    def today(cls):  # type: ignore[override]
        return _now_utc().astimezone().date()


def _patch_modules() -> list[tuple[object, str, object]]:
    patched: list[tuple[object, str, object]] = []
    for name, module in list(sys.modules.items()):
        if module is None or not name.startswith("memory_anki"):
            continue
        namespace = getattr(module, "__dict__", {})
        for attr, value in list(namespace.items()):
            if value is _real_datetime:
                patched.append((module, attr, value))
                setattr(module, attr, FrozenDatetime)
            elif value is _real_date:
                patched.append((module, attr, value))
                setattr(module, attr, FrozenDate)
    return patched


@contextmanager
def frozen_at(instant: _real_datetime) -> Iterator[None]:
    """在 ``instant``（带时区）冻结 memory_anki 内的"现在"。"""
    if instant.tzinfo is None:
        raise ValueError("instant must be timezone-aware")
    _INSTANT.append(instant.astimezone(UTC))
    patched = _patch_modules()
    try:
        yield
    finally:
        for module, attr, value in patched:
            setattr(module, attr, value)
        _INSTANT.pop()
