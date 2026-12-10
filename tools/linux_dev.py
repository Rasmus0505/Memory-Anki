"""Linux 虚拟机开发入口（只在 Ubuntu 虚拟机里用，Windows 继续用 .bat）。

虚拟机通过 VMware 共享文件夹看到 Windows 的 D:/F: 盘。U 盘上的数据库由 Windows
端的程序持续写入，而共享文件夹上的 SQLite 文件锁不可靠，所以这里**只读拉取**：

  1. 把 U 盘「memory anki data」里的数据库快照复制到虚拟机本地硬盘；
  2. 后端只打开本地副本，并关闭 U 盘搬运（MEMORY_ANKI_COURIER_DIR=off），
     虚拟机里的任何测试写入都不会回到 U 盘或 Windows。

用法（用本地 venv 的 python 跑，或直接用系统 python3 也行，脚本会自己找 venv）：
  python3 tools/linux_dev.py status        看 U 盘快照和本地副本的状态
  python3 tools/linux_dev.py pull          U 盘有新版本时拉取（--force 强制重拉）
  python3 tools/linux_dev.py api           拉取后启动后端 http://127.0.0.1:8022
  python3 tools/linux_dev.py web           启动前端 http://127.0.0.1:5174（/api 转发到 8022）

端口刻意不用 8012：那是 Windows 端和其他会话（E2E 测试后端）的约定端口，
撞上后前端会连到别人的空测试库，看起来像"数据库没连上"。
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
API_DIR = REPO_ROOT / "apps" / "api"
API_SRC = API_DIR / "src"

DEV_ROOT = Path(os.environ.get("MEMORY_ANKI_LINUX_DEV_ROOT") or Path.home() / ".local/share/memory-anki-dev")
DEV_HOME = DEV_ROOT / "home"
VENV_PYTHON = DEV_ROOT / "venv" / "bin" / "python"
USB_DATA_DIR = Path(
    os.environ.get("MEMORY_ANKI_LINUX_USB_DIR")
    or Path.home() / "Windows-Host" / "Windows_F" / "memory anki data"
)
PULL_STATE = DEV_HOME / "linux-pull.json"

LEARNING = "学习数据"
DB_NAME = "memory_palace.db"
USB_DB = USB_DATA_DIR / LEARNING / DB_NAME
LOCAL_DB = DEV_HOME / LEARNING / DB_NAME

BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = int(os.environ.get("MEMORY_ANKI_API_PORT") or 8022)
FRONTEND_PORT = 5174
WEB_DIR = REPO_ROOT / "apps" / "web"


def _guard_platform() -> None:
    if os.name == "nt":
        sys.exit("这个脚本只给 Linux 虚拟机用；Windows 请用 kaifa.bat / start-all.bat。")


def _read_json(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _usb_generation() -> str | None:
    meta = _read_json(USB_DATA_DIR / "courier.json") or {}
    return meta.get("generation")


def _stat_key(path: Path) -> tuple[int, int]:
    st = path.stat()
    return st.st_size, st.st_mtime_ns


def _copy_db_snapshot() -> str:
    """Copy the USB DB byte-for-byte without opening it with SQLite (no locks on the stick)."""
    if not USB_DB.exists():
        raise SystemExit(f"找不到 U 盘数据库：{USB_DB}\n请确认 U 盘已插在 Windows 上，且 VMware 共享了 F 盘。")
    staging = LOCAL_DB.with_name(DB_NAME + ".incoming")
    staging.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(1, 6):
        generation = _usb_generation()
        before = _stat_key(USB_DB)
        shutil.copyfile(USB_DB, staging)
        after = _stat_key(USB_DB)
        if before == after and generation == _usb_generation():
            break
        print(f"[i] Windows 正在写 U 盘，{attempt}s 后重试…")
        time.sleep(attempt)
    else:
        staging.unlink(missing_ok=True)
        raise SystemExit("U 盘数据库一直在变化，稍后再拉。")

    con = sqlite3.connect(staging)
    try:
        result = con.execute("PRAGMA quick_check").fetchone()
    finally:
        con.close()
    if result != ("ok",):
        staging.unlink(missing_ok=True)
        raise SystemExit(f"拉到的快照校验失败：{result}（U 盘原件未改动）")
    for sidecar in (LOCAL_DB.with_name(DB_NAME + "-wal"), LOCAL_DB.with_name(DB_NAME + "-shm")):
        sidecar.unlink(missing_ok=True)
    os.replace(staging, LOCAL_DB)
    return generation or f"external:{before[0]}:{before[1]}"


def _mirror_attachments() -> int:
    sys.path.insert(0, str(API_SRC))
    from memory_anki.core.usb_courier import mirror_files  # read-only on the source side

    return mirror_files(USB_DATA_DIR, DEV_HOME)


def pull(*, force: bool = False) -> bool:
    _guard_platform()
    state = _read_json(PULL_STATE) or {}
    generation = _usb_generation()
    if not force and LOCAL_DB.exists() and generation and state.get("generation") == generation:
        print(f"[ok] 本地副本已是 U 盘最新快照（{generation[:8]}），不用拉。")
        return False
    print(f"[i] 从 U 盘拉取数据库快照：{USB_DB}")
    started = time.monotonic()
    pulled = _copy_db_snapshot()
    print(f"[ok] 数据库已复制并校验（{time.monotonic() - started:.1f}s）。同步附件中…")
    copied = _mirror_attachments()
    print(f"[ok] 附件新增/更新 {copied} 个文件。")
    meta = _read_json(USB_DATA_DIR / "courier.json") or {}
    PULL_STATE.write_text(
        json.dumps(
            {
                "generation": pulled,
                "pulled_at": datetime.now(UTC).isoformat(timespec="seconds"),
                "usb_saved_at": meta.get("created_at"),
                "usb_device": meta.get("device_name"),
                "usb_summary": meta.get("summary"),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return True


def status() -> None:
    _guard_platform()
    meta = _read_json(USB_DATA_DIR / "courier.json")
    state = _read_json(PULL_STATE)
    print(f"U 盘数据目录 : {USB_DATA_DIR} {'(可见)' if USB_DATA_DIR.exists() else '(看不到！)'}")
    if meta:
        print(f"U 盘快照     : {meta.get('device_name')} 于 {meta.get('created_at')} 保存，{meta.get('summary')}")
    print(f"本地副本     : {LOCAL_DB} {'(有)' if LOCAL_DB.exists() else '(还没拉)'}")
    if state:
        same = meta and state.get("generation") == meta.get("generation")
        print(f"上次拉取     : {state.get('pulled_at')}，{'已是最新' if same else 'U 盘有更新，可运行 pull'}")
    print(f"Python venv  : {VENV_PYTHON} {'(有)' if VENV_PYTHON.exists() else '(没有)'}")


def _backend_env() -> dict[str, str]:
    env = os.environ.copy()
    env.update(
        {
            "MEMORY_ANKI_HOME": str(DEV_HOME),
            "MEMORY_ANKI_COURIER_DIR": "off",  # never write back to the USB
            "MEMORY_ANKI_STARTUP_MODE": "serve",
            "MEMORY_ANKI_CHANNEL": "dev",
            "PYTHONPATH": str(API_SRC),
            # The shared folder delivers no inotify events; poll for --reload.
            "WATCHFILES_FORCE_POLLING": "true",
        }
    )
    env.pop("MEMORY_ANKI_WEB_DIST", None)
    env.pop("MEMORY_ANKI_RUNTIME_SNAPSHOT", None)
    return env


def api(*, no_pull: bool, reload: bool) -> int:
    _guard_platform()
    if not VENV_PYTHON.exists():
        raise SystemExit(f"缺少 Python 环境：{VENV_PYTHON}")
    if not no_pull:
        pull()
    DEV_HOME.mkdir(parents=True, exist_ok=True)
    env = _backend_env()
    print("[i] 数据库迁移（只作用于本地副本）…")
    subprocess.run(
        [
            str(VENV_PYTHON),
            "-c",
            "from memory_anki.infrastructure.db.migrations import run_migrations; run_migrations()",
        ],
        cwd=API_DIR,
        env=env,
        check=True,
    )
    cmd = [
        str(VENV_PYTHON),
        "-m",
        "uvicorn",
        "--app-dir",
        str(API_SRC),
        "memory_anki.app.main:app",
        "--host",
        BACKEND_HOST,
        "--port",
        str(BACKEND_PORT),
    ]
    if reload:
        cmd += ["--reload", "--reload-dir", str(API_SRC)]
    print(f"[i] 后端启动 → http://{BACKEND_HOST}:{BACKEND_PORT}（数据：{DEV_HOME}）")
    # exec (not a child) so stopping this launcher really stops the server.
    os.chdir(API_DIR)
    os.execve(cmd[0], cmd, env)


def web() -> int:
    _guard_platform()
    node = shutil.which("node")
    if not node:
        raise SystemExit("没找到 Node.js：sudo apt install nodejs npm")
    port = int(os.environ.get("PORT") or FRONTEND_PORT)
    env = os.environ.copy()
    env.update(
        {
            "MEMORY_ANKI_API_TARGET": f"http://{BACKEND_HOST}:{BACKEND_PORT}",
            "MEMORY_ANKI_WATCH_POLLING": "1",
            "MEMORY_ANKI_VITE_CACHE_DIR": str(DEV_ROOT / "vite-cache"),
        }
    )
    env.pop("MEMORY_ANKI_E2E", None)
    print(f"[i] 前端启动 → http://{BACKEND_HOST}:{port}（/api → {BACKEND_PORT}）")
    vite = WEB_DIR / "node_modules" / "vite" / "bin" / "vite.js"
    cmd = [node, str(vite), "--host", BACKEND_HOST, "--port", str(port), "--strictPort"]
    os.chdir(WEB_DIR)
    os.execve(node, cmd, env)


def main() -> int:
    parser = argparse.ArgumentParser(description="Linux 虚拟机开发入口（只读拉取 U 盘数据）")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status", help="查看 U 盘快照与本地副本状态")
    p_pull = sub.add_parser("pull", help="U 盘有新快照时拉到本地")
    p_pull.add_argument("--force", action="store_true", help="即使版本相同也重拉（丢弃本地测试改动）")
    p_api = sub.add_parser("api", help="拉取后启动后端 :8012")
    p_api.add_argument("--no-pull", action="store_true", help="不检查 U 盘，直接用本地副本")
    p_api.add_argument("--no-reload", action="store_true", help="关闭改代码自动重启")
    sub.add_parser("web", help="启动前端 vite dev :5174（转发到本脚本的后端）")
    args = parser.parse_args()

    if args.command == "status":
        status()
        return 0
    if args.command == "pull":
        pull(force=args.force)
        return 0
    if args.command == "web":
        return web()
    return api(no_pull=args.no_pull, reload=not args.no_reload)


if __name__ == "__main__":
    raise SystemExit(main())
