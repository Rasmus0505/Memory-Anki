from __future__ import annotations

import os


class _DisabledWmi:
    def exec_query(self, *_args: object, **_kwargs: object) -> list[object]:
        raise OSError("WMI disabled")


def disable_hanging_windows_wmi() -> None:
    if os.name != "nt":
        return
    import platform

    platform._wmi = _DisabledWmi()  # type: ignore[attr-defined]
