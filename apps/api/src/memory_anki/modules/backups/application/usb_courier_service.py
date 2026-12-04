"""Runs the U 盘搬运箱 (see ``core/usb_courier.py``) inside the service process.

* startup: before the ORM opens the database, load the USB snapshot when the
  other computer studied since (or report a conflict);
* while running: every few seconds notice the stick, and shortly after study
  records stop arriving, save a verified snapshot onto it;
* shutdown: one last save so closing the app normally leaves the USB current.
"""

from __future__ import annotations

import logging
import os
import threading
from typing import Any

from memory_anki.core.usb_courier import Courier, CourierError

logger = logging.getLogger(__name__)

POLL_SECONDS = 3.0
_COURIER: Courier | None = None
_STOP = threading.Event()
_THREAD: threading.Thread | None = None
_INIT_LOCK = threading.Lock()


def _enabled() -> bool:
    if os.environ.get("MEMORY_ANKI_COURIER_DIR"):
        return True
    # Hermetic test / e2e runs must never touch a real USB stick.
    return os.environ.get("MEMORY_ANKI_E2E") != "1" and "PYTEST_CURRENT_TEST" not in os.environ


def get_courier() -> Courier | None:
    return _COURIER


def prepare_courier_on_startup() -> dict[str, Any] | None:
    """Call before ``init_db``. Safe to call more than once per process."""
    global _COURIER
    if not _enabled():
        return None
    with _INIT_LOCK:
        if _COURIER is not None:
            return _COURIER.status.as_dict()
        from memory_anki.core.config import APP_HOME, DB_PATH
        from memory_anki.core.local_config import load_local_runtime_config

        try:
            device_name = load_local_runtime_config(write_device_id=False).device_name
        except Exception:  # noqa: BLE001
            device_name = None
        _COURIER = Courier(APP_HOME, DB_PATH, device_name=device_name)
        status = _COURIER.prepare_on_startup()
        logger.info("courier startup: %s %s", status.state, status.message)
        from memory_anki.core.usb_courier import SEED_MARKER_NAME

        if (APP_HOME / SEED_MARKER_NAME).exists() and not DB_PATH.exists():
            # This device used to run straight off the USB and has no local copy
            # yet: opening now would show an empty library. Fail closed.
            _COURIER = None
            raise RuntimeError(
                "这台电脑第一次改用本机硬盘存数据，需要先从 U 盘搬一次："
                "请插入卷标为 MemoryAnki 的 U 盘后再启动。"
            )
        return status.as_dict()


def mark_courier_dirty() -> None:
    if _COURIER is not None:
        _COURIER.mark_dirty()


def _loop() -> None:
    courier = _COURIER
    if courier is None:
        return
    while not _STOP.wait(POLL_SECONDS):
        try:
            courier.poll_usb()
            if courier.import_pending:
                # U 盘是唯一的数据来源：带着新一代数据的 U 盘一插上就换成它（本机库先备份），
                # 页面看到 last_import_at 变了会自己刷新。
                from memory_anki.infrastructure.db._tables._base import engine

                courier.import_live(engine.dispose)
            elif courier.status.usb_present and courier.export_due():
                courier.export()
        except Exception:  # noqa: BLE001 - keep watching
            logger.exception("courier loop error")


def start_courier_loop() -> None:
    global _THREAD
    if _COURIER is None or (_THREAD is not None and _THREAD.is_alive()):
        return
    _STOP.clear()
    _THREAD = threading.Thread(target=_loop, name="memory-anki-usb-courier", daemon=True)
    _THREAD.start()


def stop_courier_loop() -> None:
    _STOP.set()
    courier = _COURIER
    if courier is None:
        return
    try:
        if courier.state.dirty and courier.status.state not in {"conflict", "needs_update"}:
            courier.export()
    except Exception:  # noqa: BLE001
        logger.exception("courier final save failed")


# ── API helpers ───────────────────────────────────────────────────────────────


def courier_status() -> dict[str, Any]:
    courier = _COURIER
    if courier is None:
        return {"state": "disabled", "usb_present": False, "message": ""}
    return courier.status.as_dict()


def courier_save_now() -> dict[str, Any]:
    courier = _require()
    courier.export()
    return courier.status.as_dict()


def courier_resolve(keep: str) -> dict[str, Any]:
    """``keep`` = "usb" (load the other computer's data) or "local"."""
    courier = _require()
    if keep == "usb":
        from memory_anki.infrastructure.db._tables._base import engine

        courier.import_live(engine.dispose)
    elif keep == "local":
        courier.keep_local()
    else:
        raise ValueError("keep must be 'usb' or 'local'")
    return courier.status.as_dict()


def _require() -> Courier:
    if _COURIER is None:
        raise CourierError("U 盘搬运未启用。")
    return _COURIER


__all__ = [
    "courier_resolve",
    "courier_save_now",
    "courier_status",
    "get_courier",
    "mark_courier_dirty",
    "prepare_courier_on_startup",
    "start_courier_loop",
    "stop_courier_loop",
]
