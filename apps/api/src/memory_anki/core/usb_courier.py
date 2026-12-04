"""U 盘搬运箱：两台电脑各用本机硬盘学习，U 盘只负责"搬运"最新一份数据。

Why (2026-12-01): running SQLite straight off a USB stick corrupted the database
several times (``*.malformed-*`` copies) whenever the stick was pulled or the
power was cut mid-write, and the two computers silently drifted onto different
databases. The live database now always sits on a fixed local disk; the USB
only ever receives a complete, verified snapshot that is swapped in atomically,
so pulling the stick at any moment can at worst lose the snapshot being written
— never the previous one, never the local data.

USB layout (same as the old live home, so an older checkout still opens it)::

    <卷标 MemoryAnki>:/memory anki data/
        学习数据/memory_palace.db     latest complete snapshot (no -wal/-shm)
        学习数据/...  学科附件/...      attachments, mirrored as a union
        courier.json                   which generation the snapshot is

Each device remembers in ``<APP_HOME>/courier-state.json`` which generation its
local database was last in sync with and whether it has new study records since.
That is enough to decide, without guessing from timestamps:

* USB == synced, local changed   → save local to USB (normal case)
* USB != synced, local unchanged → load the USB (the other computer studied)
* USB != synced, local changed   → both studied: ask the learner, keep both copies

This module is pure file / sqlite3 work so it can run before the ORM engine opens
the database at startup. The live swap and background loop live in
``modules/backups/application/usb_courier_service.py``.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import socket
import sqlite3
import threading
import time
import uuid
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from memory_anki.core.runtime_paths import (
    DATABASE_FILE_NAME,
    REPO_ROOT,
    STORAGE_ROOT_ATTACHMENTS,
    STORAGE_ROOT_LEARNING,
)

logger = logging.getLogger(__name__)

USB_VOLUME_LABEL = "MemoryAnki"
USB_HOME_DIR_NAME = "memory anki data"
COURIER_DIR_ENV = "MEMORY_ANKI_COURIER_DIR"  # tests / manual override; "off" disables
META_NAME = "courier.json"
META_NEXT_NAME = "courier.next.json"
STATE_NAME = "courier-state.json"
DB_RELATIVE = Path(STORAGE_ROOT_LEARNING) / DATABASE_FILE_NAME
CARRIED_DIRS = (STORAGE_ROOT_LEARNING, STORAGE_ROOT_ATTACHMENTS)
ALEMBIC_VERSIONS_DIR = REPO_ROOT / "apps" / "api" / "alembic" / "versions"
KEEP_LOCAL_SAFETY_COPIES = 3
# FAT/exFAT keep 2-second mtimes; treat anything closer as unchanged.
MTIME_TOLERANCE_SECONDS = 2.0

STATUS_DISABLED = "disabled"
STATUS_USB_MISSING = "usb_missing"
STATUS_SYNCED = "synced"
STATUS_PENDING = "pending"
STATUS_SAVING = "saving"
STATUS_USB_NEWER = "usb_newer"
STATUS_CONFLICT = "conflict"
STATUS_NEEDS_UPDATE = "needs_update"
STATUS_ERROR = "error"


class CourierError(RuntimeError):
    pass


# ── "did this request really change data?" ───────────────────────────────────
#
# Only successful API writes that touched at least one row count as new study
# records. Background housekeeping (projection repair, cache purges) and no-op
# saves must not, or the courier would see "both computers changed" every time.

_WRITE_PROBE: ContextVar[list[bool] | None] = ContextVar("courier_write_probe", default=None)


def begin_write_probe() -> list[bool]:
    probe = [False]
    _WRITE_PROBE.set(probe)
    return probe


def note_db_write() -> None:
    probe = _WRITE_PROBE.get()
    if probe is not None:
        probe[0] = True


# ── locating the USB ──────────────────────────────────────────────────────────


def courier_root() -> Path | None:
    """The USB data folder, or None when the stick is not plugged in."""
    override = (os.environ.get(COURIER_DIR_ENV) or "").strip()
    if override:
        if override.lower() == "off":
            return None
        path = Path(override)
        return path if path.parent.exists() else None
    from memory_anki.core.local_config import _windows_volume_root_by_label

    root = _windows_volume_root_by_label(USB_VOLUME_LABEL)
    return root / USB_HOME_DIR_NAME if root is not None else None


def courier_disabled() -> bool:
    return (os.environ.get(COURIER_DIR_ENV) or "").strip().lower() == "off"


def is_removable_drive(path: Path) -> bool:
    if os.name != "nt":
        return False
    import ctypes

    anchor = Path(path).anchor
    if not anchor:
        return False
    DRIVE_REMOVABLE = 2
    return int(ctypes.windll.kernel32.GetDriveTypeW(ctypes.c_wchar_p(anchor))) == DRIVE_REMOVABLE


def local_home_for_removable_config() -> Path:
    """Where a device that used to run straight off the USB keeps its data now."""
    drive = os.environ.get("SystemDrive") or "C:"
    return Path(f"{drive}\\") / "MemoryAnki" / USB_HOME_DIR_NAME


SEED_MARKER_NAME = "courier-seed-from-usb"


def relocate_usb_local_config() -> Path | None:
    """One-time move for a device whose local-config points at the USB.

    Rewrites ``local_app_home`` to the local disk and leaves a marker so the
    first start loads the USB snapshot into the new local home (the USB was this
    device's only copy). Returns the new home, or None when nothing changed.
    """
    from memory_anki.core.local_config import (
        _read_json as read_config,
    )
    from memory_anki.core.local_config import (
        _resolve_path,
        resolve_local_config_path,
        save_local_app_home,
    )

    config_path = resolve_local_config_path(repo_root=REPO_ROOT, config_path=None)
    if not config_path.exists():
        return None
    raw = str(read_config(config_path).get("local_app_home") or "").strip()
    if not raw:
        return None
    on_usb = raw.lower().startswith(("vol:", "volume:"))
    if not on_usb:
        try:
            resolved = _resolve_path(raw, repo_root=REPO_ROOT)
            on_usb = resolved is not None and is_removable_drive(resolved)
        except (RuntimeError, OSError):
            on_usb = False
    if not on_usb:
        return None
    new_home = local_home_for_removable_config()
    new_home.mkdir(parents=True, exist_ok=True)
    (new_home / SEED_MARKER_NAME).write_text(raw, encoding="utf-8")
    save_local_app_home(new_home, config_path=config_path)
    logger.warning("courier: moved local_app_home from USB %s to %s", raw, new_home)
    return new_home


# ── small durable-file helpers ────────────────────────────────────────────────


def _now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _fsync_file(path: Path) -> None:
    with open(path, "rb+") as handle:
        handle.flush()
        os.fsync(handle.fileno())


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    _fsync_file(tmp)
    os.replace(tmp, path)


def _read_json(path: Path) -> dict[str, Any] | None:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return payload if isinstance(payload, dict) else None


def _copy_file_durable(source: Path, target: Path) -> None:
    """Copy to ``target.incoming``, flush to the device, then swap in atomically."""
    target.parent.mkdir(parents=True, exist_ok=True)
    incoming = target.with_name(target.name + ".incoming")
    with open(source, "rb") as src, open(incoming, "wb") as dst:
        shutil.copyfileobj(src, dst, length=4 * 1024 * 1024)
        dst.flush()
        os.fsync(dst.fileno())
    shutil.copystat(source, incoming)
    os.replace(incoming, target)


def _sidecars(db: Path) -> tuple[Path, Path]:
    return db.with_name(db.name + "-wal"), db.with_name(db.name + "-shm")


# ── local device state ────────────────────────────────────────────────────────


@dataclass
class CourierState:
    synced: str | None = None  # fingerprint of the USB snapshot local DB matches
    dirty: bool = False  # local study records not yet on the USB
    last_export_at: str | None = None
    last_import_at: str | None = None

    @classmethod
    def load(cls, app_home: Path) -> tuple[CourierState, bool]:
        payload = _read_json(Path(app_home) / STATE_NAME)
        if payload is None:
            return cls(), False
        return (
            cls(
                synced=payload.get("synced") or None,
                dirty=bool(payload.get("dirty")),
                last_export_at=payload.get("last_export_at"),
                last_import_at=payload.get("last_import_at"),
            ),
            True,
        )

    def save(self, app_home: Path) -> None:
        _write_json_atomic(
            Path(app_home) / STATE_NAME,
            {
                "synced": self.synced,
                "dirty": self.dirty,
                "last_export_at": self.last_export_at,
                "last_import_at": self.last_import_at,
            },
        )


# ── USB snapshot identity ─────────────────────────────────────────────────────


def _db_stat(db: Path) -> dict[str, int] | None:
    try:
        stat = db.stat()
    except OSError:
        return None
    return {"size": int(stat.st_size), "mtime_ns": int(stat.st_mtime_ns)}


def _stat_matches(recorded: Any, current: dict[str, int] | None) -> bool:
    if not isinstance(recorded, dict) or current is None:
        return False
    if int(recorded.get("size") or -1) != current["size"]:
        return False
    recorded_ns = int(recorded.get("mtime_ns") or 0)
    if recorded_ns == current["mtime_ns"]:
        return True
    # FAT/exFAT sticks store coarse times; only there allow a small drift.
    coarse = current["mtime_ns"] % 10_000_000 == 0
    return coarse and abs(recorded_ns - current["mtime_ns"]) / 1e9 <= MTIME_TOLERANCE_SECONDS


def read_usb_meta(root: Path) -> dict[str, Any] | None:
    """The meta describing the snapshot currently on the USB (None if unknown).

    ``courier.next.json`` is written *before* the snapshot is swapped in; when a
    pull interrupted the final rename, it is the one that matches the file.
    """
    db_stat = _db_stat(root / DB_RELATIVE)
    for name in (META_NAME, META_NEXT_NAME):
        meta = _read_json(root / name)
        if meta and _stat_matches(meta.get("db_stat"), db_stat):
            return meta
    return None


def usb_fingerprint(root: Path) -> str | None:
    """Stable id of the USB snapshot: its generation, or its file stat when an
    older checkout wrote the database directly (no matching meta)."""
    db = root / DB_RELATIVE
    current = _db_stat(db)
    if current is None:
        return None
    wal = _sidecars(db)[0]
    wal_dirty = wal.exists() and wal.stat().st_size > 0
    meta = read_usb_meta(root)
    if meta and not wal_dirty:
        return str(meta.get("generation"))
    return f"external:{current['size']}:{current['mtime_ns']}"


# ── sqlite helpers ────────────────────────────────────────────────────────────


def sqlite_snapshot(source: Path, target: Path) -> None:
    """Consistent copy (includes WAL frames), rollback-journal mode, verified."""
    target.parent.mkdir(parents=True, exist_ok=True)
    for path in (target, *_sidecars(target)):
        if path.exists():
            path.unlink()
    src = sqlite3.connect(str(source), timeout=30)
    try:
        dst = sqlite3.connect(str(target))
        try:
            src.backup(dst, pages=2048, sleep=0.002)
            dst.execute("PRAGMA journal_mode=DELETE")
            result = dst.execute("PRAGMA quick_check").fetchone()
            if result != ("ok",):
                raise CourierError(f"快照校验失败：{result}")
            dst.commit()
        finally:
            dst.close()
    finally:
        src.close()
    _fsync_file(target)


def alembic_revision(db: Path) -> str | None:
    try:
        con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
    except sqlite3.Error:
        return None
    try:
        row = con.execute("SELECT version_num FROM alembic_version").fetchone()
        return str(row[0]) if row else None
    except sqlite3.Error:
        return None
    finally:
        con.close()


def code_knows_revision(revision: str | None) -> bool:
    if not revision:
        return True
    if not ALEMBIC_VERSIONS_DIR.exists():
        return True
    return (ALEMBIC_VERSIONS_DIR / f"{revision}.py").exists()


def database_summary(db: Path) -> dict[str, Any]:
    summary: dict[str, Any] = {}
    try:
        con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
    except sqlite3.Error:
        return summary
    try:
        for key, sql in (
            ("palaces", "SELECT COUNT(*) FROM palaces WHERE deleted_at IS NULL"),
            ("answers", "SELECT COUNT(*) FROM question_attempt"),
            ("last_answer_at", "SELECT MAX(answered_at) FROM question_attempt"),
        ):
            try:
                summary[key] = con.execute(sql).fetchone()[0]
            except sqlite3.Error:
                continue
    finally:
        con.close()
    return summary


def local_only_answers(local_db: Path, usb_db: Path) -> int:
    """本机库里有、U 盘库里没有的作答条数（按事件编号比）。"""

    def event_ids(db: Path) -> set[str]:
        try:
            con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
        except sqlite3.Error:
            return set()
        try:
            return {str(r[0]) for r in con.execute("SELECT event_id FROM question_attempt")}
        except sqlite3.Error:
            return set()
        finally:
            con.close()

    if not local_db.exists() or not usb_db.exists():
        return 0
    return len(event_ids(local_db) - event_ids(usb_db))


# ── attachment mirror (union, never deletes) ──────────────────────────────────


def _is_carried_file(relative: Path) -> bool:
    if any(part.startswith(".") for part in relative.parts):
        return False
    name = relative.name
    if name.startswith(DATABASE_FILE_NAME.split(".")[0]) and (".db" in name or name.endswith(".bak")):
        return False
    return not (name.endswith(".incoming") or name.endswith(".tmp"))


def mirror_files(source_home: Path, target_home: Path, *, since: float | None = None) -> int:
    """Copy new or newer attachment files from one home to the other.

    ``since`` (epoch seconds) skips source files not touched since the last
    save, so a routine save does not stat every file on the slow USB.
    """
    copied = 0
    for top in CARRIED_DIRS:
        source_dir = Path(source_home) / top
        if not source_dir.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(source_dir):
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            for filename in filenames:
                source = Path(dirpath) / filename
                relative = source.relative_to(source_home)
                if not _is_carried_file(relative):
                    continue
                target = Path(target_home) / relative
                try:
                    src_stat = source.stat()
                    if since is not None and src_stat.st_mtime < since - 60:
                        continue
                    if target.exists():
                        dst_stat = target.stat()
                        if dst_stat.st_size == src_stat.st_size and (
                            src_stat.st_mtime <= dst_stat.st_mtime + MTIME_TOLERANCE_SECONDS
                        ):
                            continue
                    _copy_file_durable(source, target)
                    copied += 1
                except OSError:
                    logger.warning("courier: could not copy %s", source, exc_info=True)
    return copied


# ── the courier itself ────────────────────────────────────────────────────────


@dataclass
class CourierStatus:
    state: str = STATUS_DISABLED
    usb_present: bool = False
    message: str = ""
    last_export_at: str | None = None
    last_import_at: str | None = None
    usb_device_name: str | None = None
    usb_saved_at: str | None = None
    usb_summary: dict[str, Any] | None = None
    local_summary: dict[str, Any] | None = None

    def as_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


class Courier:
    """All courier decisions for one app home. Thread-safe; one per process."""

    def __init__(self, app_home: Path, db_path: Path, *, device_name: str | None = None):
        self.app_home = Path(app_home)
        self.db_path = Path(db_path)
        self.device_name = device_name or socket.gethostname()
        self.state, self.state_existed = CourierState.load(self.app_home)
        self.status = CourierStatus(
            last_export_at=self.state.last_export_at, last_import_at=self.state.last_import_at
        )
        self.lock = threading.RLock()
        self._dirty_seq = 0
        self._last_change = 0.0
        self._dirty_since = 0.0 if not self.state.dirty else time.monotonic()
        # First save of a session does a full attachment union; later ones only
        # look at files changed since.
        self._last_mirror_at: float | None = None
        # 巡检发现 U 盘上是另一代数据：由服务层在巡检线程里调用 import_live 换库。
        self.import_pending = False

    # ---------------------------------------------------------------- paths
    @property
    def safety_dir(self) -> Path:
        from memory_anki.core.runtime_paths import STORAGE_ROOT_CACHE

        return self.app_home / STORAGE_ROOT_CACHE / "courier"

    def _safety_copy(self, source: Path, label: str) -> Path | None:
        """Keep a recoverable copy before anything overwrites a database."""
        if not source.exists():
            return None
        self.safety_dir.mkdir(parents=True, exist_ok=True)
        target = self.safety_dir / f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{label}.db"
        sqlite_snapshot(source, target)
        copies = sorted(self.safety_dir.glob("*.db"))
        for old in copies[:-KEEP_LOCAL_SAFETY_COPIES]:
            try:
                old.unlink()
            except OSError:
                pass
        return target

    def _keep_copy(self, source: Path, label: str) -> Path | None:
        """不参与轮换的备份：本机有 U 盘里没有的作答时用，永远不自动删。"""
        if not source.exists():
            return None
        folder = self.safety_dir / "kept"
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{label}.db"
        sqlite_snapshot(source, target)
        return target

    # ---------------------------------------------------------------- status
    def _set(self, state: str, message: str = "") -> None:
        self.status.state = state
        self.status.message = message
        self.status.last_export_at = self.state.last_export_at
        self.status.last_import_at = self.state.last_import_at

    def _describe_usb(self, root: Path | None) -> None:
        meta = read_usb_meta(root) if root is not None else None
        self.status.usb_device_name = (meta or {}).get("device_name")
        self.status.usb_saved_at = (meta or {}).get("created_at")

    def mark_dirty(self) -> None:
        with self.lock:
            self._dirty_seq += 1
            self._last_change = time.monotonic()
            if not self.state.dirty:
                self.state.dirty = True
                self._dirty_since = self._last_change
                try:
                    self.state.save(self.app_home)
                except OSError:
                    logger.warning("courier: could not persist dirty flag", exc_info=True)
            if self.status.state in {STATUS_SYNCED, STATUS_USB_MISSING}:
                self._set(STATUS_PENDING if self.status.usb_present else STATUS_USB_MISSING)

    # ---------------------------------------------------------------- startup
    def prepare_on_startup(self, *, force_import: bool = False) -> CourierStatus:
        """Runs before the ORM opens the database. Never raises."""
        marker = self.app_home / SEED_MARKER_NAME
        force_import = force_import or (marker.exists() and not self.state_existed)
        with self.lock:
            try:
                self._prepare_on_startup(force_import=force_import)
            except Exception as exc:  # noqa: BLE001 - startup must not die on the USB
                logger.exception("courier: startup sync failed")
                self._set(STATUS_ERROR, f"U 盘同步出错：{exc}")
            return self.status

    def _prepare_on_startup(self, *, force_import: bool) -> None:
        if courier_disabled():
            self._set(STATUS_DISABLED)
            return
        root = courier_root()
        self.status.usb_present = root is not None and (root / DB_RELATIVE).exists()
        self._describe_usb(root)
        if root is None:
            self._set(STATUS_USB_MISSING, "没插 U 盘：先用本机数据，插上后会自动存过去。")
            return
        if not (root / DB_RELATIVE).exists():
            # Empty stick: the first save fills it.
            self.status.usb_present = True
            self.state.dirty = True
            self._dirty_since = 0.0
            self._set(STATUS_PENDING)
            return
        fingerprint = usb_fingerprint(root)
        local_exists = self.db_path.exists()
        if fingerprint == self.state.synced:
            # Same generation on both sides; pick up attachments the other
            # computer added and carry on.
            mirror_files(root, self.app_home)
            self._set(STATUS_PENDING if self.state.dirty else STATUS_SYNCED)
            return
        # U 盘是唯一的数据来源：U 盘上的一代和本机不同，就以 U 盘为准载入，不再弹窗让人选。
        # 本机多出来的多半是换日时自动开新一轮之类的后台写入；真有 U 盘里没有的作答，
        # 那份本机库另存一份不会被轮换删掉的备份，并在状态里说清楚。
        del force_import, local_exists
        self._import(root, fingerprint, reason="startup")

    def _import(self, root: Path, fingerprint: str | None, *, reason: str) -> None:
        usb_db = root / DB_RELATIVE
        revision = alembic_revision(usb_db)
        if not code_knows_revision(revision):
            self.import_pending = False
            self._set(
                STATUS_NEEDS_UPDATE,
                "U 盘里的数据来自更新版本的程序，请先运行「更新并启动」拉取最新代码。",
            )
            return
        staging = self.safety_dir / "incoming.db"
        sqlite_snapshot(usb_db, staging)
        lost = local_only_answers(self.db_path, staging)
        kept = self._keep_copy(self.db_path, "local-only-answers") if lost else None
        self._safety_copy(self.db_path, f"before-{reason}-import")
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        for sidecar in _sidecars(self.db_path):
            if sidecar.exists():
                sidecar.unlink()
        os.replace(staging, self.db_path)
        mirror_files(root, self.app_home)
        self.state.synced = fingerprint
        self.state.dirty = False
        self.state.last_import_at = _now_iso()
        self.state.save(self.app_home)
        self.state_existed = True
        (self.app_home / SEED_MARKER_NAME).unlink(missing_ok=True)
        self._dirty_seq = 0
        self.status.usb_summary = None
        self.status.local_summary = None
        self._set(
            STATUS_SYNCED,
            f"已按 U 盘载入最新数据。这台电脑有 {lost} 条作答 U 盘里没有，整份旧数据另存在 {kept}。"
            if lost
            else "已载入 U 盘里的最新数据。",
        )

    # ---------------------------------------------------------------- export
    def export_due(self, *, quiet_seconds: float = 8.0, max_wait_seconds: float = 60.0) -> bool:
        if not self.state.dirty or self.status.state in {STATUS_CONFLICT, STATUS_NEEDS_UPDATE}:
            return False
        now = time.monotonic()
        return now - self._last_change >= quiet_seconds or now - self._dirty_since >= max_wait_seconds

    def export(self, *, force: bool = False) -> bool:
        """Save the local database (and new attachments) onto the USB."""
        with self.lock:
            root = courier_root()
            if root is None:
                self.status.usb_present = False
                self._set(STATUS_USB_MISSING, "没插 U 盘，新记录先存在本机。")
                return False
            self.status.usb_present = True
            fingerprint = usb_fingerprint(root)
            if not force and fingerprint is not None and fingerprint != self.state.synced:
                # The USB moved on without us (the other computer saved there).
                # U 盘为准：不覆盖它，交给巡检线程载入 U 盘的数据。
                self.import_pending = True
                self._describe_usb(root)
                self._set(STATUS_USB_NEWER, "U 盘里有更新的数据，正在载入…")
                return False
            seq = self._dirty_seq
            self._set(STATUS_SAVING)
        try:
            outgoing = self.safety_dir / "outgoing.db"
            sqlite_snapshot(self.db_path, outgoing)
            generation = uuid.uuid4().hex
            usb_db = root / DB_RELATIVE
            # Pre-compute the stat the swapped-in file will have so the meta can
            # be written first (see read_usb_meta).
            out_stat = outgoing.stat()
            meta = {
                "format": 1,
                "generation": generation,
                "parent": self.state.synced,
                "device_name": self.device_name,
                "created_at": _now_iso(),
                "alembic": alembic_revision(outgoing),
                "summary": database_summary(outgoing),
                "db_stat": {"size": int(out_stat.st_size), "mtime_ns": int(out_stat.st_mtime_ns)},
            }
            _write_json_atomic(root / META_NEXT_NAME, meta)
            for sidecar in _sidecars(usb_db):
                if sidecar.exists():
                    sidecar.unlink()
            _copy_file_durable(outgoing, usb_db)
            meta["db_stat"] = _db_stat(usb_db)
            _write_json_atomic(root / META_NAME, meta)
            try:
                (root / META_NEXT_NAME).unlink()
            except OSError:
                pass
            mirror_files(self.app_home, root, since=self._last_mirror_at)
            self._last_mirror_at = time.time()
            outgoing.unlink(missing_ok=True)
        except Exception as exc:  # noqa: BLE001 - a pulled stick is normal
            with self.lock:
                logger.warning("courier: export failed", exc_info=True)
                present = courier_root() is not None
                self.status.usb_present = present
                self._set(
                    STATUS_PENDING if present else STATUS_USB_MISSING,
                    f"存到 U 盘没完成（{exc}），稍后自动重试。" if present else "U 盘被拔出，新记录先存在本机。",
                )
            return False
        with self.lock:
            self.state.synced = generation
            self.state.last_export_at = _now_iso()
            self.state.dirty = self._dirty_seq != seq
            if self.state.dirty:
                self._dirty_since = time.monotonic()
            self.state.save(self.app_home)
            self.status.usb_summary = None
            self.status.local_summary = None
            self.status.usb_device_name = self.device_name
            self.status.usb_saved_at = str(meta["created_at"])
            self._set(STATUS_PENDING if self.state.dirty else STATUS_SYNCED)
        return True

    # ---------------------------------------------------------------- watching
    def poll_usb(self) -> None:
        """Notice the USB being plugged in / pulled, or newer data on it."""
        with self.lock:
            if self.status.state in {STATUS_SAVING, STATUS_DISABLED}:
                return
            root = courier_root()
            present = root is not None
            if present != self.status.usb_present:
                self.status.usb_present = present
                self._describe_usb(root)
            if not present:
                if self.status.state in {STATUS_SYNCED, STATUS_PENDING, STATUS_USB_NEWER}:
                    self._set(STATUS_USB_MISSING, "没插 U 盘，新记录先存在本机。" if self.state.dirty else "")
                return
            assert root is not None
            fingerprint = usb_fingerprint(root)
            if fingerprint is None or fingerprint == self.state.synced:
                if self.status.state in {STATUS_USB_MISSING, STATUS_USB_NEWER}:
                    self._set(STATUS_PENDING if self.state.dirty else STATUS_SYNCED)
                return
            if self.status.state == STATUS_NEEDS_UPDATE:
                return  # 先「更新并启动」，否则这份数据读不了
            # U 盘为准：插着的 U 盘带着另一代数据，就自动载入（本机库先备份）。
            self._describe_usb(root)
            self.import_pending = True
            self._set(STATUS_USB_NEWER, "U 盘里有更新的数据，正在载入…")

    def import_live(self, dispose_engine) -> None:
        """Swap the USB snapshot in while the service runs (learner chose it)."""
        with self.lock:
            root = courier_root()
            if root is None or not (root / DB_RELATIVE).exists():
                raise CourierError("没有找到 U 盘里的数据。")
            fingerprint = usb_fingerprint(root)
            dispose_engine()
            last_error: Exception | None = None
            for _ in range(20):
                try:
                    self._import(root, fingerprint, reason="manual")
                    self.import_pending = False
                    return
                except PermissionError as exc:  # a request still holds the file
                    last_error = exc
                    dispose_engine()
                    time.sleep(0.25)
            raise CourierError(f"数据库正在被使用，稍后再试：{last_error}")

    def keep_local(self) -> bool:
        """Learner chose this computer's data: back up the USB copy, overwrite it."""
        with self.lock:
            root = courier_root()
            if root is not None and (root / DB_RELATIVE).exists():
                self._safety_copy(root / DB_RELATIVE, "usb-before-overwrite")
            self.state.dirty = True
            self._dirty_since = 0.0
            self._set(STATUS_PENDING)
        return self.export(force=True)


__all__ = [
    "Courier",
    "CourierError",
    "CourierState",
    "CourierStatus",
    "courier_root",
    "is_removable_drive",
    "local_home_for_removable_config",
    "mirror_files",
    "relocate_usb_local_config",
    "read_usb_meta",
    "sqlite_snapshot",
    "usb_fingerprint",
]
