"""Start Memory Anki as a production PWA server for Tailscale access."""

from __future__ import annotations

import ctypes
import os
import hashlib
import json
import re
import shutil
import signal
import sqlite3
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

# Before importing anything that can reach SQLAlchemy. platform.machine()
# queries WMI with no timeout; a wedged provider freezes this process.
if os.name == "nt":
    import platform

    platform._wmi = None

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import dev_server  # noqa: E402


def _line_buffer_stdio() -> None:
    """Show launcher progress immediately when stdout is a pipe.

    start-all.bat captures this process through PowerShell. Block-buffered
    prints then stay invisible until the process exits, so a lock wait looks
    like a freeze on "Checking for updates...".
    """
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(line_buffering=True)
        except (OSError, ValueError):
            continue


_line_buffer_stdio()

REPO_ROOT = Path(__file__).resolve().parents[1]
API_SRC = REPO_ROOT / "apps" / "api" / "src"
API_DIR = REPO_ROOT / "apps" / "api"
if str(API_SRC) not in sys.path:
    sys.path.insert(0, str(API_SRC))
from memory_anki.core.windows_wmi import disable_hanging_windows_wmi  # noqa: E402

# Alembic's import pulls SQLAlchemy, which calls platform.machine(). That WMI
# query does not time out. Disable it before any later import in this process,
# including the child processes that import memory_anki themselves.
disable_hanging_windows_wmi()
WEB_DIR = REPO_ROOT / "apps" / "web"
WEB_DIST = WEB_DIR / "dist"
LOGS_DIR = REPO_ROOT / "logs"
PWA_URL = f"http://{dev_server.BACKEND_HOST}:{dev_server.BACKEND_PORT}/freestyle/quiz"
PWA_PROCESS_MARKER = "MEMORY_ANKI_PWA_SERVER"
PWA_PID_FILE = LOGS_DIR / "pwa-server.pid"
PWA_LOCK_FILE = LOGS_DIR / "pwa-service.lock"
UPDATE_STATE_VERSION = 2
PWA_STOP_REASON_FILE = LOGS_DIR / "pwa-stop-reason.txt"
_STOP_REASON_REQUESTED = "requested"


def _update_state_path() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    root = Path(local_app_data) if local_app_data else Path.home() / "AppData" / "Local"
    return root / "MemoryAnki" / "update-state.json"


def _iter_files(paths: list[Path]):
    for path in paths:
        if not path.exists():
            continue
        if path.is_file():
            yield path
            continue
        for item in sorted(path.rglob("*")):
            if not item.is_file():
                continue
            if any(part in {"node_modules", "dist", "__pycache__", ".pytest_cache"} for part in item.parts):
                continue
            yield item


def _fingerprint(paths: list[Path]) -> str:
    """Metadata fingerprint (path + mtime_ns + size). Fast on synced drives; good enough for hot prepare skips."""
    digest = hashlib.sha256()
    for path in _iter_files(paths):
        try:
            relative = path.relative_to(REPO_ROOT).as_posix()
        except ValueError:
            relative = str(path)
        try:
            stat = path.stat()
            mtime_ns = int(getattr(stat, "st_mtime_ns", int(stat.st_mtime * 1_000_000_000)))
            size = int(stat.st_size)
        except OSError:
            mtime_ns = 0
            size = -1
        digest.update(relative.encode("utf-8"))
        digest.update(b"\0")
        digest.update(str(mtime_ns).encode("ascii"))
        digest.update(b"\0")
        digest.update(str(size).encode("ascii"))
        digest.update(b"\0")
    return digest.hexdigest()


def _current_update_fingerprints() -> dict[str, str]:
    frontend = _fingerprint(
        [
            WEB_DIR / "src",
            WEB_DIR / "public",
            WEB_DIR / "index.html",
            WEB_DIR / "vite.config.ts",
            WEB_DIR / "package.json",
            WEB_DIR / "package-lock.json",
            WEB_DIR / "tsconfig.json",
            WEB_DIR / "tsconfig.app.json",
            WEB_DIR / "tsconfig.node.json",
        ]
    )
    migrations = _fingerprint([API_DIR / "alembic", API_DIR / "alembic.ini"])
    backend = _fingerprint(
        [
            API_DIR / "src",
            API_DIR / "requirements.txt",
            API_DIR / "pyproject.toml",
            REPO_ROOT / "apps" / "desktop-timer" / "main.cjs",
            REPO_ROOT / "apps" / "desktop-timer" / "preload.cjs",
            REPO_ROOT / "tools" / "desktop_launcher.ps1",
            REPO_ROOT / "tools" / "desktop_timer.py",
            REPO_ROOT / "tools" / "dev_server.py",
            REPO_ROOT / "tools" / "pwa_launcher.ps1",
            REPO_ROOT / "tools" / "pwa_server.py",
            REPO_ROOT / "tools" / "pwa_tray.ps1",
            REPO_ROOT / "tools" / "windows_runtime.ps1",
            REPO_ROOT / "start-all.bat",
            REPO_ROOT / ".env.example",
        ]
    )
    return {"frontend": frontend, "backend": backend, "migrations": migrations}


def _read_update_state() -> dict[str, str]:
    try:
        data = json.loads(_update_state_path().read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return {}
    if data.get("version") != UPDATE_STATE_VERSION:
        return {}
    return {name: str(data.get(name) or "") for name in ("frontend", "backend", "migrations")}


def _write_update_state(fingerprints: dict[str, str]) -> None:
    path = _update_state_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    payload = {"version": UPDATE_STATE_VERSION, **fingerprints}
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def _database_at_alembic_head() -> bool:
    try:
        # Re-apply in case another library restored the WMI hook. Importing
        # alembic imports SQLAlchemy, and SQLAlchemy calls platform.machine().
        disable_hanging_windows_wmi()
        from alembic.script import ScriptDirectory
        from memory_anki.infrastructure.db.migrations import build_alembic_config

        expected_heads = set(ScriptDirectory.from_config(build_alembic_config()).get_heads())
        from memory_anki.core.runtime_paths import resolve_existing_database_file

        database_path = resolve_existing_database_file(dev_server._resolve_configured_app_home())
        if not database_path.exists():
            return False
        with sqlite3.connect(database_path) as connection:
            rows = connection.execute("SELECT version_num FROM alembic_version").fetchall()
        return {str(row[0]) for row in rows} == expected_heads
    except Exception:
        return False


def _append_log_separator(path: Path, title: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    timestamp = time.strftime("%Y-%m-%d %H:%M:%S")
    with path.open("ab") as log_file:
        log_file.write(f"\n\n===== {title} {timestamp} =====\n".encode("utf-8"))


def _process_command_line(pid: int) -> str:
    """Read a process command line (lower-cased) without WMI.

    A damaged WMI repository makes `Get-CimInstance Win32_Process` block forever
    rather than fail, which froze the launcher at "Checking for updates...".
    Reading the command line through NtQueryInformationProcess avoids that service
    entirely and returns in microseconds. Callers compare against lower-case
    markers, so the result is lower-cased here as it always has been.
    """
    if os.name != "nt":
        return ""
    return dev_server.process_command_line(pid).lower()


def _is_memory_anki_service_process(pid: int) -> bool:
    """Any Memory Anki checkout, including a sibling worktree, may own the shared port."""
    try:
        recorded_pid = int(PWA_PID_FILE.read_text(encoding="utf-8").strip())
    except Exception:
        recorded_pid = 0
    if os.name != "nt":
        return recorded_pid == pid
    command_line = _process_command_line(pid)
    return PWA_PROCESS_MARKER.lower() in command_line or "memory_anki.app.main:app" in command_line


def _service_belongs_to_this_checkout(pid: int) -> bool:
    """Reuse only a service started from this checkout. Another worktree must be replaced."""
    if not _is_memory_anki_service_process(pid):
        return False
    if os.name != "nt":
        return True
    if str(REPO_ROOT).lower() in _process_command_line(pid):
        return True
    try:
        recorded_pid = int(PWA_PID_FILE.read_text(encoding="utf-8").strip())
    except Exception:
        recorded_pid = 0
    return recorded_pid == pid


def _mark_service_stop_reason(reason: str) -> None:
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    try:
        PWA_STOP_REASON_FILE.write_text(reason, encoding="utf-8")
    except OSError:
        pass


def _consume_service_stop_reason() -> str | None:
    try:
        reason = PWA_STOP_REASON_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return None
    PWA_STOP_REASON_FILE.unlink(missing_ok=True)
    return reason or None


@contextmanager
def service_lock(timeout_seconds: float = 180.0):
    """Serialize PWA start/stop/sync so desktop and tray startup cannot race."""
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    lock_file = PWA_LOCK_FILE.open("a+b")
    lock_file.seek(0, os.SEEK_END)
    if lock_file.tell() == 0:
        lock_file.write(b"\0")
        lock_file.flush()

    deadline = time.monotonic() + timeout_seconds
    acquired = False
    wait_started: float | None = None
    try:
        while not acquired:
            try:
                lock_file.seek(0)
                if os.name == "nt":
                    import msvcrt

                    msvcrt.locking(lock_file.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                acquired = True
                if wait_started is not None:
                    waited = time.monotonic() - wait_started
                    print(
                        f"[i] Acquired Memory Anki service lock after {waited:.1f}s wait",
                        flush=True,
                    )
            except OSError:
                if wait_started is None:
                    wait_started = time.monotonic()
                    print("[i] Waiting for another Memory Anki launcher to finish…", flush=True)
                if time.monotonic() >= deadline:
                    raise TimeoutError("Timed out waiting for the Memory Anki service lock")
                time.sleep(0.1)
        yield
    finally:
        if acquired:
            lock_file.seek(0)
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(lock_file.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
        lock_file.close()


def _running_service_uses_configured_home() -> bool:
    """A healthy process on the shared port can still be pointed at the wrong database."""
    payload = dev_server.http_get_json(
        f"http://{dev_server.BACKEND_HOST}:{dev_server.BACKEND_PORT}/api/v1/runtime-info",
        timeout=1.5,
    )
    if not isinstance(payload, dict):
        return False
    running_home = str(payload.get("app_home") or "").strip()
    running_database = str(payload.get("database_path") or "").strip()
    if not running_home or not running_database:
        return False
    try:
        from memory_anki.core.local_config import load_local_runtime_config
        from memory_anki.core.runtime_paths import resolve_database_file

        configured_home = load_local_runtime_config(write_device_id=False).local_app_home
        return (
            Path(running_home).resolve() == configured_home.resolve()
            and Path(running_database).resolve() == resolve_database_file(configured_home).resolve()
        )
    except Exception:
        return False


def _shared_service_healthy() -> bool:
    pids = dev_server.list_listening_pids(dev_server.BACKEND_PORT)
    if not pids:
        return False
    if any(not _service_belongs_to_this_checkout(pid) for pid in pids):
        return False
    return _pwa_is_ready() and _running_service_uses_configured_home() and _database_at_alembic_head()


def _stop_service_unlocked() -> bool:
    pids = dev_server.list_listening_pids(dev_server.BACKEND_PORT)
    if not pids:
        PWA_PID_FILE.unlink(missing_ok=True)
        return True
    unsafe = [pid for pid in pids if not _is_memory_anki_service_process(pid)]
    if unsafe:
        print(
            f"[!] The shared service address is occupied by non-Memory-Anki "
            f"process(es): {unsafe}. Stop that program before starting Memory Anki."
        )
        return False
    print(f"[i] Stopping existing Memory Anki service: {pids}", flush=True)
    _mark_service_stop_reason(_STOP_REASON_REQUESTED)
    for pid in pids:
        dev_server.kill_process_tree(pid)
    PWA_PID_FILE.unlink(missing_ok=True)
    deadline = time.monotonic() + 30
    remaining = pids
    while time.monotonic() < deadline:
        remaining = dev_server.list_listening_pids(dev_server.BACKEND_PORT)
        if not remaining:
            return True
        time.sleep(0.2)
    print(
        "[!] The shared service did not stop within 30 seconds. "
        f"Still listening: {remaining}.",
        flush=True,
    )
    return False


def _pwa_dist_ready() -> bool:
    required = [
        WEB_DIST / "index.html",
        WEB_DIST / "manifest.webmanifest",
        WEB_DIST / "release.json",
        WEB_DIST / "sw.js",
        WEB_DIST / "offline.html",
    ]
    return all(path.exists() for path in required) and _validate_web_release()


def _validate_web_release() -> bool:
    try:
        release = json.loads((WEB_DIST / "release.json").read_text(encoding="utf-8"))
        release_id = str(release.get("releaseId") or "")
        index_html = (WEB_DIST / "index.html").read_text(encoding="utf-8")
        service_worker = (WEB_DIST / "sw.js").read_text(encoding="utf-8")
        release_manifest = json.loads(
            (WEB_DIST / "releases" / f"{release_id}.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError, TypeError) as exc:
        print(f"[!] PWA release metadata is invalid: {exc}")
        return False
    if not release_id:
        print("[!] PWA releaseId is missing.")
        return False
    if f'content="{release_id}"' not in index_html or f"const RELEASE_ID = '{release_id}'" not in service_worker:
        print("[!] PWA releaseId does not match index.html and sw.js.")
        return False
    if "__MEMORY_ANKI_RELEASE_ID__" in service_worker:
        print("[!] PWA service worker still contains an unresolved release placeholder.")
        return False

    precache_match = re.search(
        r"const PRECACHE_RELEASE_ASSETS\s*=\s*(\[[\s\S]*?\])\s*(?:\r?\n|//)",
        service_worker,
    )
    if precache_match is None:
        print("[!] PWA service worker does not declare the release asset precache list.")
        return False
    try:
        precache_assets = json.loads(precache_match.group(1))
    except json.JSONDecodeError as exc:
        print(f"[!] PWA service worker release asset list is invalid JSON: {exc}")
        return False
    release_files = release_manifest.get("files") if isinstance(release_manifest, dict) else None
    if not isinstance(release_files, list) or not all(isinstance(item, str) for item in release_files):
        print("[!] PWA release manifest does not contain a valid files list.")
        return False
    if not isinstance(precache_assets, list) or not all(isinstance(item, str) for item in precache_assets):
        print("[!] PWA service worker release asset list is not a string array.")
        return False

    expected_assets = {f"/{item}" for item in release_files if item.startswith("assets/")}
    actual_assets = {item for item in precache_assets if item.startswith("/assets/")}
    missing_from_precache = sorted(expected_assets - actual_assets)
    if missing_from_precache:
        print(f"[!] PWA service worker omits release assets from precache: {missing_from_precache}")
        return False
    missing_precache_files = [
        asset for asset in sorted(actual_assets) if not (WEB_DIST / asset.lstrip("/")).is_file()
    ]
    if missing_precache_files:
        print(f"[!] PWA service worker precaches missing assets: {missing_precache_files}")
        return False

    asset_paths = re.findall(r'(?:src|href)="(/assets/[^"]+)"', index_html)
    missing = [asset for asset in asset_paths if not (WEB_DIST / asset.lstrip("/")).is_file()]
    if missing:
        print(f"[!] PWA index references missing assets: {missing}")
        return False
    return True


# Windows integrity RIDs. Chromium's browser process must start at Medium or
# above; a Low/Untrusted image hits a breakpoint (exit 0x80000003) before the
# window exists. The repo can inherit a Low label from sandbox or sync tools.
_INTEGRITY_MEDIUM_RID = 0x2000


def _electron_executable() -> Path:
    return WEB_DIR / "node_modules" / "electron" / "dist" / "electron.exe"


def _desktop_runtime_ready() -> bool:
    if os.name != "nt":
        return True
    return _electron_executable().is_file()


def _icacls_executable() -> str:
    # Resolve the system tool through PATH so the launcher remains portable
    # across Windows installations and test environments.
    return shutil.which("icacls.exe") or shutil.which("icacls") or "icacls.exe"


def _file_integrity_rid(path: Path) -> int | None:
    """Return the Windows mandatory-label RID, or None when unset or unreadable."""
    if os.name != "nt" or not path.exists():
        return None
    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    advapi32.GetNamedSecurityInfoW.argtypes = [
        ctypes.c_wchar_p,
        ctypes.c_int,
        ctypes.c_uint32,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_void_p),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    advapi32.GetNamedSecurityInfoW.restype = ctypes.c_uint32
    advapi32.GetAce.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_void_p)]
    advapi32.GetAce.restype = ctypes.c_int
    advapi32.GetSidSubAuthority.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    advapi32.GetSidSubAuthority.restype = ctypes.POINTER(ctypes.c_uint32)
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p

    sacl = ctypes.c_void_p()
    security_descriptor = ctypes.c_void_p()
    status = advapi32.GetNamedSecurityInfoW(
        str(path),
        1,  # SE_FILE_OBJECT
        0x10,  # LABEL_SECURITY_INFORMATION
        None,
        None,
        None,
        ctypes.byref(sacl),
        ctypes.byref(security_descriptor),
    )
    if status != 0:
        return None
    try:
        if not sacl.value:
            return None
        ace = ctypes.c_void_p()
        if not advapi32.GetAce(sacl, 0, ctypes.byref(ace)) or not ace.value:
            return None
        # SYSTEM_MANDATORY_LABEL_ACE: ACE_HEADER (4) + ACCESS_MASK (4) + SID.
        sid = ctypes.c_void_p(ace.value + 8)
        return int(advapi32.GetSidSubAuthority(sid, 0).contents.value)
    finally:
        if security_descriptor.value:
            kernel32.LocalFree(security_descriptor)


def _integrity_blocks_desktop(path: Path) -> bool:
    rid = _file_integrity_rid(path)
    return rid is not None and rid < _INTEGRITY_MEDIUM_RID


def _ensure_electron_launch_integrity() -> bool:
    """Raise a Low/Untrusted Electron runtime to Medium so the desktop can open.

    The repo can inherit a Low label from sandbox or sync tools. Chromium then
    exits with STATUS_BREAKPOINT (0x80000003): the browser process dies immediately
    if electron.exe is Low, and the sandboxed renderer dies if the dist DLLs are Low.
    """
    if os.name != "nt":
        return True
    executable = _electron_executable()
    runtime_dir = executable.parent
    if not executable.is_file():
        return False
    if not _integrity_blocks_desktop(executable) and not _integrity_blocks_desktop(runtime_dir):
        return True
    print(
        "[i] Electron runtime is below Medium integrity, so the desktop cannot open "
        "(exit 0x80000003). Restoring Medium integrity."
    )
    result = subprocess.run(
        [
            _icacls_executable(),
            str(runtime_dir),
            "/setintegritylevel",
            "(OI)(CI)M",
            "/T",
        ],
        cwd=str(REPO_ROOT),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        **dev_server.hidden_console_kwargs(),
    )
    if (
        result.returncode != 0
        or _integrity_blocks_desktop(executable)
        or _integrity_blocks_desktop(runtime_dir)
    ):
        detail = (result.stdout or result.stderr or "").strip()
        print(f"[!] Could not restore Electron integrity. Desktop cannot open. {detail}")
        return False
    print("[ok] Electron integrity restored")
    return True


def _ensure_desktop_runtime() -> bool:
    if not _desktop_runtime_ready():
        return _install_desktop_runtime() and _ensure_electron_launch_integrity()
    return _ensure_electron_launch_integrity()


def _install_desktop_runtime() -> bool:
    try:
        npm = dev_server._resolve_npm()
    except Exception as exc:
        print(f"[!] Unable to find npm for Electron repair: {exc}")
        return False
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    log_path = LOGS_DIR / "electron-install.log"
    electron_package = WEB_DIR / "node_modules" / "electron" / "package.json"
    if electron_package.is_file():
        command = [npm, "rebuild", "electron", "--foreground-scripts"]
        action = "rebuilding Electron"
    else:
        # `npm rebuild electron` exits successfully when the package is absent.
        # Restore the exact lockfile dependency tree so a missing/empty
        # node_modules directory is repaired rather than silently accepted.
        command = [npm, "ci", "--include=dev", "--foreground-scripts"]
        action = "restoring frontend dependencies"
    _append_log_separator(log_path, "Electron runtime repair")
    print(f"[i] Electron runtime is incomplete; {action}, log: {log_path}")
    with log_path.open("ab") as log_file:
        result = subprocess.run(
            command,
            cwd=str(WEB_DIR),
            stdout=log_file,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            check=False,
            # Attached + CREATE_NO_WINDOW: DETACHED_PROCESS breaks npm.cmd log capture.
            **dev_server.hidden_console_kwargs(),
        )
    if result.returncode != 0 or not _desktop_runtime_ready():
        print(f"[!] Electron runtime repair failed. See {log_path}")
        return False
    print("[ok] Electron desktop runtime is ready")
    return True


def _frontend_dependencies_ready() -> bool:
    """Verify the build toolchain really resolves, not just that folders exist.

    A directory left behind by file sync can exist while being empty, so probing
    for `node_modules/.bin/tsc` is not enough — check the real entry points.
    """
    probes = [
        WEB_DIR / "node_modules" / ".bin" / "tsc.CMD",
        WEB_DIR / "node_modules" / ".bin" / "vite.CMD",
        WEB_DIR / "node_modules" / "typescript" / "bin" / "tsc",
        WEB_DIR / "node_modules" / "vite" / "package.json",
    ]
    return all(path.exists() for path in probes)


def _ensure_frontend_dependencies() -> bool:
    """Repair a missing/emptied node_modules tree before building.

    File sync and interrupted installs can leave package directories present but
    empty, so `tsc`/`vite` shims vanish and the build dies with a confusing
    "'tsc' is not recognized" error. A build must never run on a broken tree.
    """
    try:
        npm = dev_server._resolve_npm()
    except Exception as exc:
        print(f"[!] Unable to find npm: {exc}")
        return False
    if _frontend_dependencies_ready():
        return True
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    log_path = LOGS_DIR / "frontend-install.log"
    _append_log_separator(log_path, "Frontend dependency repair")
    print(f"[!] Frontend dependencies are incomplete; restoring them, log: {log_path}")
    with log_path.open("ab") as log_file:
        result = subprocess.run(
            [npm, "ci", "--include=dev", "--foreground-scripts"],
            cwd=str(WEB_DIR),
            stdout=log_file,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            check=False,
            **dev_server.hidden_console_kwargs(),
        )
    if result.returncode != 0 or not _frontend_dependencies_ready():
        print(f"[!] Frontend dependency repair failed. See {log_path}")
        return False
    print("[ok] Frontend dependencies restored")
    return True


def _run_frontend_build() -> bool:
    try:
        npm = dev_server._resolve_npm()
    except Exception as exc:
        print(f"[!] Unable to find npm: {exc}")
        return False
    if not _ensure_frontend_dependencies():
        return False
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    log_path = LOGS_DIR / "pwa-build.log"
    _append_log_separator(log_path, "PWA frontend build")
    print(f"[i] Building PWA frontend, log: {log_path}")
    with log_path.open("ab") as log_file:
        result = subprocess.run(
            [npm, "run", "build"],
            cwd=str(WEB_DIR),
            stdout=log_file,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            env=_backend_env(),
            check=False,
            # Attached + CREATE_NO_WINDOW: DETACHED_PROCESS breaks npm.cmd log capture.
            **dev_server.hidden_console_kwargs(),
        )
    if result.returncode != 0:
        print(f"[!] PWA frontend build failed ({result.returncode}). See {log_path}")
        return False
    # dist 用 emptyOutDir=false 保住旧 hash 别名链，所以每次构建都会新增文件而
    # 从不删除。不在这里清理，产物会无限累积（曾达到 617 MB / 11455 个 chunk），
    # 每次构建和同步都为此付出代价。清理失败不是构建失败：新产物已经就绪，
    # 留下的只是磁盘占用。
    _prune_stale_web_dist(log_path)
    if not _validate_web_release():
        print(f"[!] PWA frontend release validation failed. See {log_path}")
        return False
    return True


def _prune_stale_web_dist(log_path: Path) -> None:
    """Run the release-manifest-based dist pruner after a successful build."""
    script = REPO_ROOT / "tools" / "clean_web_dist.py"
    if not script.exists():
        return
    try:
        result = subprocess.run(
            [sys.executable, str(script)],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
            check=False,
            **dev_server.hidden_console_kwargs(),
        )
    except Exception as exc:
        print(f"[i] Skipped dist pruning: {exc}")
        return
    summary = (result.stdout or "").strip().splitlines()
    if summary:
        print(f"[i] Dist pruning: {summary[-1]}")
    if result.returncode != 0:
        print(f"[i] Dist pruning exited {result.returncode}; continuing.")


def _prepare_runtime() -> bool:
    try:
        local_env = _backend_env()
        app_home = local_env.get("MEMORY_ANKI_HOME", "")
        from memory_anki.core.runtime_paths import resolve_existing_database_file

        db_path = resolve_existing_database_file(Path(app_home)) if app_home else None
        print(f"[i] MEMORY_ANKI_HOME={app_home}")
        if db_path is not None:
            print(f"[i] Database={db_path} ({'exists' if db_path.exists() else 'missing'})")
        dev_server.ensure_backend_runtime_prepared(env=local_env)
        if not _database_at_alembic_head():
            dev_server.ensure_backend_migrations_applied(env=local_env)
    except Exception as exc:
        print(f"[!] Runtime database preparation failed: {exc}")
        return False
    return True


def _ensure_runtime_initialized() -> bool:
    try:
        dev_server.ensure_backend_runtime_prepared(env=_backend_env())
    except Exception as exc:
        print(f"[!] Runtime database preparation failed: {exc}")
        return False
    return True


def _pick_runtime_folder(error: Exception) -> bool:
    """Let a Windows user repair a missing removable/configured data folder."""
    if os.name != "nt":
        return False
    print(f"[!] 运行时数据库目录不可用: {error}")
    print("[i] 请在随后弹出的窗口中选择数据库文件夹；取消则保持启动失败。")
    script = r'''
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '选择 Memory Anki 数据库文件夹'
$dialog.ShowNewFolderButton = $true
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }
'''
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    selected = next((line.strip() for line in result.stdout.splitlines() if line.strip()), "")
    if not selected:
        return False
    try:
        from memory_anki.core.local_config import save_local_app_home

        save_local_app_home(selected)
    except Exception as exc:
        print(f"[!] 保存数据库目录失败: {exc}")
        return False
    print(f"[ok] 已将数据库目录设置为: {selected}")
    return True


def _backend_env() -> dict[str, str]:
    try:
        env = dev_server._backend_env()
    except RuntimeError as exc:
        if not _pick_runtime_folder(exc):
            raise
        env = dev_server._backend_env()
    env["MEMORY_ANKI_WEB_DIST"] = str(WEB_DIST)
    env["MEMORY_ANKI_CHANNEL"] = "pwa"
    env["MEMORY_ANKI_STARTUP_MODE"] = "healthcheck"
    env[PWA_PROCESS_MARKER] = "1"
    env["PYTHONPATH"] = str(API_SRC)
    # Redirected to a file Python block-buffers; the backend is killed, not stopped,
    # so buffered request logs were lost (and lagged by hours).
    env["PYTHONUNBUFFERED"] = "1"
    return env


def _backend_console_is_visible() -> bool:
    return os.environ.get("MEMORY_ANKI_VISIBLE_BACKEND", "0").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


class _DetachedProcess:
    """Minimal process handle for backends started outside the current Job."""

    def __init__(self, pid: int) -> None:
        self.pid = pid
        self.returncode: int | None = None

    def poll(self) -> int | None:
        if self.returncode is not None:
            return self.returncode
        if os.name == "nt":
            result = subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-Command",
                    f"if (Get-Process -Id {int(self.pid)} -ErrorAction SilentlyContinue) {{ exit 0 }} else {{ exit 1 }}",
                ],
                capture_output=True,
                check=False,
                **dev_server.hidden_process_kwargs(),
            )
            if result.returncode != 0:
                self.returncode = 1
                return self.returncode
            return None
        try:
            os.kill(self.pid, 0)
        except OSError:
            self.returncode = 1
            return self.returncode
        return None


MAX_BACKEND_LOG_BYTES = 5 * 1024 * 1024


def _trim_oversized_log(log_path: Path) -> None:
    """Keep pwa-api.log from growing without bound across launches."""
    try:
        if log_path.exists() and log_path.stat().st_size > MAX_BACKEND_LOG_BYTES:
            prev_path = log_path.with_suffix(".prev.log")
            try:
                if prev_path.exists():
                    prev_path.unlink()
                log_path.replace(prev_path)
            except OSError:
                log_path.write_bytes(b"")
    except OSError:
        pass


def _start_backend() -> subprocess.Popen | _DetachedProcess:
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    log_path = LOGS_DIR / "pwa-api.log"
    _trim_oversized_log(log_path)
    _append_log_separator(log_path, "PWA backend")
    print("[i] Starting shared Memory Anki service")
    cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "--app-dir",
        str(API_SRC),
        "memory_anki.app.main:app",
        "--host",
        dev_server.BACKEND_HOST,
        "--port",
        str(dev_server.BACKEND_PORT),
    ]
    visible = _backend_console_is_visible()
    if visible:
        print(f"[i] Backend output is written to {log_path}; startup errors remain in diagnostics.")

    env = _backend_env()
    if os.name == "nt":
        # Start outside the current Job so the service survives launcher exit.
        pid = dev_server.spawn_detached_windows_process(
            command=cmd,
            cwd=API_DIR,
            env=env,
            stdout_path=log_path,
            stderr_path=log_path,
        )
        process: subprocess.Popen | _DetachedProcess = _DetachedProcess(pid)
    else:
        log_file = log_path.open("ab")
        try:
            process = subprocess.Popen(
                cmd,
                cwd=str(API_DIR),
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                close_fds=True,
                **dev_server.hidden_process_kwargs(),
            )
        finally:
            log_file.close()

    PWA_PID_FILE.parent.mkdir(parents=True, exist_ok=True)
    PWA_PID_FILE.write_text(str(process.pid), encoding="utf-8")
    return process


def _wait_for_pwa(timeout_seconds: int = 120, process: subprocess.Popen | None = None) -> bool:
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        if process is not None and process.poll() is not None:
            return False
        if not dev_server.wait_for_backend(timeout_seconds=2):
            time.sleep(0.5)
            continue
        try:
            with urlopen(PWA_URL, timeout=2) as response:
                if response.status == 200:
                    return True
        except (OSError, TimeoutError, URLError):
            pass
        time.sleep(0.5)
    return False


STUDY_TEXT_PREPARE_TIMEOUT_SECONDS = 180


def _request_daily_backup_check() -> None:
    """Ask the serving process to check today's backup. Never blocks or fails startup.

    The service decides whether a copy is due, using this machine's local date,
    and it does the copy off the request thread after a startup delay.
    """
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    request = Request(
        (
            f"http://{dev_server.BACKEND_HOST}:{dev_server.BACKEND_PORT}"
            "/api/v1/backups/daily-check"
        ),
        data=b"{}",
        method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urlopen(request, timeout=5):
            pass
    except (OSError, TimeoutError, URLError) as exc:
        print(f"[i] 今天的备份检查没有发出，不影响使用：{exc}", flush=True)


def _prepare_study_text_library() -> bool:
    """Read palace and question text before the window opens.

    A reused service is refreshed here too, so another device's edits are ready
    before use. The wait belongs to startup, not to the first card.
    """
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return True
    _request_daily_backup_check()
    print(
        "[i] 正在准备宫殿和题目文字。U 盘正在同步时，这一步可能要十几秒到半分钟。",
        flush=True,
    )
    started = time.perf_counter()
    request = Request(
        (
            f"http://{dev_server.BACKEND_HOST}:{dev_server.BACKEND_PORT}"
            "/api/v1/study-text-library/prepare"
        ),
        data=b"{}",
        method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urlopen(request, timeout=STUDY_TEXT_PREPARE_TIMEOUT_SECONDS) as response:
            status = getattr(response, "status", None) or response.getcode()
            if int(status) != 200:
                print("[!] 文字没有准备好，打开后第一次可能还会等一次。", flush=True)
                return False
    except (OSError, TimeoutError, URLError) as exc:
        print(f"[!] 文字没有准备好：{exc}", flush=True)
        print("[!] 打开后第一次可能还会等一次。", flush=True)
        return False
    elapsed = time.perf_counter() - started
    print(f"[ok] 宫殿和题目文字已准备好 ({elapsed:.1f}s)", flush=True)
    return True


def _prepare_study_text_library_background() -> None:
    """Trigger daily backup check and study-text warmup without blocking window open."""
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--warmup"],
            cwd=str(REPO_ROOT),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **dev_server.hidden_process_kwargs(),
        )
    except OSError as exc:
        print(f"[i] 后台预热未能启动，不影响使用：{exc}", flush=True)


def _pwa_is_ready() -> bool:
    payload = dev_server.http_get_json(dev_server.HEALTH_URL, timeout=1.5)
    if not payload or not payload.get("ok"):
        return False
    try:
        with urlopen(PWA_URL, timeout=1.5) as response:
            return response.status == 200
    except (OSError, TimeoutError, URLError):
        return False


def _configure_tailscale_serve() -> bool:
    tailscale = _resolve_tailscale_cli()
    if not tailscale:
        print("[!] Tailscale CLI was not found. Install Tailscale first.")
        return False
    print(f"[i] Configuring Tailscale Serve: HTTPS -> 127.0.0.1:{dev_server.BACKEND_PORT}")
    result = subprocess.run(
        [tailscale, "serve", "--bg", str(dev_server.BACKEND_PORT)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    output = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)
    if output:
        print(output)
    if result.returncode == 0:
        print("[ok] Tailscale Serve configured.")
        status = subprocess.run(
            [tailscale, "serve", "status"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        status_output = "\n".join(part for part in [status.stdout.strip(), status.stderr.strip()] if part)
        if status_output:
            print("[i] Current Tailscale Serve status:")
            print(status_output)
        return True
    print("[!] Tailscale Serve could not be configured from this shell.")
    print("[i] Run configure-tailscale-pwa.bat once as Administrator.")
    return False


def _resolve_tailscale_cli() -> str | None:
    tailscale = shutil.which("tailscale")
    if tailscale:
        return tailscale
    if os.name != "nt":
        return None
    candidates = [
        Path(os.environ.get("ProgramFiles", "")) / "Tailscale" / "tailscale.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Tailscale" / "tailscale.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Tailscale" / "tailscale.exe",
    ]
    for candidate in candidates:
        if candidate.exists():
            return str(candidate)
    return None


def _supervise(process: subprocess.Popen | _DetachedProcess) -> int:
    if os.name == "nt":
        print(
            "[i] Shared Memory Anki service is running. The launcher may be closed; "
            "use tools\\stop-pwa.bat to stop the service."
        )
    else:
        print("[i] PWA server is running. Keep this process alive, or use stop-pwa.bat to stop it.")
    stopping = False

    def stop_child(*args) -> None:
        nonlocal stopping
        stopping = True
        if os.name == "nt":
            # Windows backends are launched outside this console Job. Closing the
            # visible launcher must not make the phone PWA lose its shared service.
            return
        _mark_service_stop_reason(_STOP_REASON_REQUESTED)
        if process.poll() is None:
            dev_server.kill_process_tree(process.pid)

    signal.signal(signal.SIGTERM, stop_child)
    signal.signal(signal.SIGINT, stop_child)
    while process.poll() is None and not stopping:
        time.sleep(0.5)
    if stopping:
        _consume_service_stop_reason()
        return 0
    reason = _consume_service_stop_reason()
    if reason == _STOP_REASON_REQUESTED:
        print("[ok] Shared service was stopped by another Memory Anki launcher (desktop/stop).")
        return 0
    return int(process.returncode or 0)


def start(
    *,
    build: bool = False,
    configure_serve: bool = False,
    supervise: bool = True,
) -> int:
    started_at = time.perf_counter()

    def stage(message: str) -> None:
        print(f"[i] {message} ({time.perf_counter() - started_at:.2f}s)", flush=True)

    process: subprocess.Popen | None = None
    with service_lock():
        stage("Checking shared service")
        pids = dev_server.list_listening_pids(dev_server.BACKEND_PORT)
        unsafe = [pid for pid in pids if not _is_memory_anki_service_process(pid)]
        if unsafe:
            print(
                f"[!] The shared service address is occupied by non-Memory-Anki "
                f"process(es): {unsafe}. Stop that program before starting Memory Anki."
            )
            return 1
        other_checkout = [pid for pid in pids if not _service_belongs_to_this_checkout(pid)]
        if other_checkout:
            print(
                f"[i] Shared service belongs to another Memory Anki checkout {other_checkout}; "
                f"switching to {REPO_ROOT}."
            )
            dev_server.kill_memory_anki_desktop_processes()

        wrong_database = bool(pids) and not other_checkout and not _running_service_uses_configured_home()
        if wrong_database:
            print("[i] Running service is using a different database; restarting with local-config.")
        can_reuse_service = (
            bool(pids)
            and not other_checkout
            and not wrong_database
            and _pwa_is_ready()
            and not build
            and _database_at_alembic_head()
        )
        if can_reuse_service:
            print("[ok] Reusing running Memory Anki service")
        else:
            if pids and not _stop_service_unlocked():
                return 1
            if build or not _pwa_dist_ready():
                stage("Building frontend assets")
                if not _run_frontend_build():
                    return 1

            # Always migrate after the shared service is stopped. Synced databases can arrive
            # behind the current ORM even when frontend/backend fingerprints are unchanged.
            stage("Preparing local runtime and database migrations")
            if not _prepare_runtime():
                return 1

            stage("Starting backend")
            process = _start_backend()
            if not _wait_for_pwa(timeout_seconds=120, process=process):
                print("[!] PWA server did not become ready. See logs\\pwa-api.log")
                dev_server.kill_process_tree(process.pid)
                return 1

            print("[ok] Shared Memory Anki service is ready")

    if not _prepare_study_text_library():
        print("[!] 文字没有在启动时准备好。打开后第一次可能还会等一次。", flush=True)
    print(f"[ok] Startup completed in {time.perf_counter() - started_at:.2f}s", flush=True)
    if configure_serve:
        _configure_tailscale_serve()
    if supervise and process is not None:
        return _supervise(process)
    return 0


def stop() -> int:
    with service_lock():
        return 0 if _stop_service_unlocked() else 1


def restart_for_desktop(*, wait_for_text: bool = False) -> int:
    """Ensure shared service is ready for desktop."""
    with service_lock():
        can_reuse = _shared_service_healthy()
        if can_reuse:
            if not _pwa_dist_ready() and not _run_frontend_build():
                return 1
            print("[ok] Reusing running Memory Anki service for desktop")
            if wait_for_text:
                _prepare_study_text_library()
            else:
                _prepare_study_text_library_background()
            return 0

        if not _stop_service_unlocked():
            return 1
        if not _pwa_dist_ready() and not _run_frontend_build():
            return 1
        if not _prepare_runtime():
            return 1
        process = _start_backend()
        if not _wait_for_pwa(timeout_seconds=120, process=process):
            print("[!] Shared service did not become ready. See logs\\pwa-api.log")
            dev_server.kill_process_tree(process.pid)
            return 1
        print("[ok] Shared Memory Anki service is ready")
        if wait_for_text:
            _prepare_study_text_library()
        else:
            _prepare_study_text_library_background()
        return 0


def prepare(*, build: bool = True) -> int:
    print("[i] Checking Memory Anki runtime…", flush=True)
    with service_lock():
        started_at = time.perf_counter()
        current = _current_update_fingerprints()
        previous = _read_update_state()
        frontend_changed = build and (
            not previous or current["frontend"] != previous.get("frontend") or not _pwa_dist_ready()
        )
        desktop_runtime_missing = not _desktop_runtime_ready()
        backend_changed = not previous or current["backend"] != previous.get("backend")
        migrations_changed = (
            not previous
            or current["migrations"] != previous.get("migrations")
            or not _database_at_alembic_head()
        )

        if not frontend_changed and not desktop_runtime_missing and not backend_changed and not migrations_changed:
            print(f"[ok] Memory Anki is already up to date ({time.perf_counter() - started_at:.2f}s).")
            return 0

        changed = []
        if frontend_changed:
            changed.append("frontend")
        if desktop_runtime_missing:
            changed.append("desktop runtime")
        if backend_changed:
            changed.append("backend")
        if migrations_changed:
            changed.append("database")
        print(f"[i] Updating: {', '.join(changed)}")

        dev_server.kill_memory_anki_desktop_processes()
        dev_server.free_port(dev_server.FRONTEND_PORT, "frontend")
        if not _stop_service_unlocked():
            return 1
        if desktop_runtime_missing and not _ensure_desktop_runtime():
            return 1
        if frontend_changed:
            if not _run_frontend_build():
                return 1
        if not _ensure_runtime_initialized():
            return 1
        if migrations_changed:
            try:
                dev_server.ensure_backend_migrations_applied(env=_backend_env())
            except Exception as exc:
                print(f"[!] Runtime database preparation failed: {exc}")
                return 1
        _write_update_state(current)
        print(f"[ok] PWA assets and runtime are ready: {WEB_DIST}")
        print(f"[ok] Update completed in {time.perf_counter() - started_at:.2f}s")
        return 0


def _find_app_window_browser() -> str | None:
    """Return Chrome or Edge executable path for standalone --app window mode."""
    if os.name != "nt":
        for name in ("google-chrome", "chromium", "microsoft-edge"):
            found = shutil.which(name)
            if found:
                return found
        return None
    candidates = [
        Path(os.environ.get("ProgramFiles", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("ProgramFiles", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return None


def _ensure_shared_tray() -> None:
    if os.name != "nt" or os.environ.get("PYTEST_CURRENT_TEST"):
        return
    tray_script = REPO_ROOT / "tools" / "pwa_tray.ps1"
    if not tray_script.is_file():
        return
    try:
        subprocess.Popen(
            [
                "powershell.exe",
                "-NoProfile",
                "-STA",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                str(tray_script),
                "-AttachOnly",
            ],
            cwd=str(REPO_ROOT),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **dev_server.hidden_process_kwargs(),
        )
    except OSError:
        pass


def open_web_app(url: str | None = None) -> int:
    """Ensure the shared backend service is ready and open Memory Anki in a browser app window."""
    if restart_for_desktop(wait_for_text=False) != 0:
        return 1
    _ensure_shared_tray()
    target_url = url or f"http://{dev_server.BACKEND_HOST}:{dev_server.BACKEND_PORT}/"
    browser = _find_app_window_browser()
    if browser:
        print(f"[i] Opening Memory Anki window: {target_url}", flush=True)
        subprocess.Popen(
            [browser, f"--app={target_url}"],
            cwd=str(REPO_ROOT),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **dev_server.hidden_console_kwargs(),
        )
        return 0
    print(f"[i] Opening Memory Anki in default browser: {target_url}", flush=True)
    if os.name == "nt":
        os.startfile(target_url)  # type: ignore[attr-defined]
    else:
        import webbrowser

        webbrowser.open(target_url)
    return 0


def main() -> int:
    args = set(sys.argv[1:])
    if "--stop" in args:
        return stop()
    if "--warmup" in args:
        return 0 if _prepare_study_text_library() else 1
    if "--open-web" in args:
        return open_web_app()
    if "--prepare" in args:
        return prepare(build="--no-build" not in args)
    return start(
        build="--build" in args,
        configure_serve="--configure-serve" in args,
        supervise="--no-supervise" not in args,
    )


if __name__ == "__main__":
    raise SystemExit(main())
