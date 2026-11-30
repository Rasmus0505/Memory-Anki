"""新核心「一键切换 / 一键回退」。试用一周、确认没问题之后再由你本人运行。

用法（PowerShell，在任意目录）::

    powershell -File "D:/GITHUB/Memory Anki rebuild/tools/switchover/switch.ps1"
    powershell -File "D:/GITHUB/Memory Anki rebuild/tools/switchover/rollback.ps1"

切换（switch）按顺序做，任何一步失败就停，不会半途改坏真实数据：
1. 检查：旧版没在运行（8012 端口空闲）；主仓库没有未提交改动、在 main 分支上
2. 先在真实数据的新鲜副本上完整演练一遍（rehearse.py），不通过就停
3. 备份真实库 → 日志缓存/backups/rescue/before-core-switch-<时间>.db（并做完整性检查）
4. 主仓库 main 合入 rebuild/core（--no-ff，留一个能整体撤销的合并提交）
5. 真实库跑迁移 + 导入旧数据到新核心表；再跑一遍核对（排期逐单元一致等）
6. 重新打包前端
7. 记录状态到 日志缓存/core-switch-state.json（回退要用）

回退（rollback）：
1. 检查旧版/新版都没在运行
2. 备份当前库 → before-core-rollback-<时间>.db
3. 数据库降回旧版结构（0089）：新核心表删掉；旧表一直有镜像（排期 + 评分记录），
   **切换之后学的东西都还在**，旧版直接接着用
4. 主仓库在切换前的那个版本上开新分支并切过去（main 原样保留）；重新打包前端

演练数据库那一半（不碰 git、不碰真实数据）::

    python core_switch.py db-drill --work D:/MemoryAnkiRebuild/rehearsal-xxxx
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import sqlite3
import subprocess
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REBUILD_ROOT = HERE.parents[1]
MAIN_REPO = Path("D:/GITHUB/Memory Anki")
BRANCH = "rebuild/core"
OLD_REVISION = "0089_freestyle_remediation_sessions"
DB_REL = Path("学习数据") / "memory_palace.db"
STATE_REL = Path("日志缓存") / "core-switch-state.json"
RESCUE_REL = Path("日志缓存") / "backups" / "rescue"


def say(text: str) -> None:
    sys.stdout.write(text + "\n")
    sys.stdout.flush()


def fail(text: str) -> None:
    raise SystemExit(f"✗ {text}")


def port_busy(port: int) -> bool:
    with socket.socket() as sock:
        sock.settimeout(0.5)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def live_home_from_config(repo: Path) -> Path:
    config = repo / "local-config" / "memory-anki.local.json"
    if not config.exists():
        fail(f"找不到 {config}，请用 --app-home 指定真实数据目录")
    home = json.loads(config.read_text(encoding="utf-8")).get("local_app_home")
    if not home:
        fail(f"{config} 里没有 local_app_home")
    return Path(home)


def git(repo: Path, *args: str, check: bool = True) -> str:
    out = subprocess.run(
        ["git", "-C", str(repo), *args], capture_output=True, text=True, encoding="utf-8"
    )
    if check and out.returncode != 0:
        fail(f"git {' '.join(args)} 失败：{out.stderr.strip()}")
    return out.stdout.strip()


def backup_db(home: Path, label: str) -> Path:
    db = home / DB_REL
    target = home / RESCUE_REL / f"{label}-{datetime.now():%Y%m%d-%H%M%S}.db"
    target.parent.mkdir(parents=True, exist_ok=True)
    source = sqlite3.connect(str(db))
    dest = sqlite3.connect(str(target))
    try:
        source.backup(dest)
        ok = dest.execute("PRAGMA integrity_check").fetchone()[0]
    finally:
        dest.close()
        source.close()
    if ok != "ok":
        fail(f"备份完整性检查没通过：{ok}")
    say(f"✓ 备份：{target}")
    return target


def py_in(api_dir: Path, home: Path, code_or_args: list[str]) -> str:
    env = dict(os.environ, MEMORY_ANKI_HOME=str(home), PYTHONPATH="src", PYTHONIOENCODING="utf-8")
    out = subprocess.run(
        [sys.executable, *code_or_args],
        cwd=api_dir,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if out.returncode != 0:
        say(out.stdout[-3000:])
        say(out.stderr[-3000:])
        fail(f"{' '.join(code_or_args[:2])} 失败")
    return out.stdout


def migrate_and_import(api_dir: Path, home: Path) -> None:
    say(py_in(api_dir, home, [str(REBUILD_ROOT / "tools" / "study_import_legacy.py")]).strip())
    report = json.loads(
        py_in(api_dir, home, [str(HERE / "rehearse.py"), "--inside", str(home)]).strip().splitlines()[-1]
    )
    if report["problems"]:
        fail("切换后核对有问题：" + "；".join(report["problems"]))
    say(
        f"✓ 核对通过：{report['units_total']} 个单元排期一致，进行中轮次 "
        f"{report['active_rounds']['legacy']}→{report['active_rounds']['new']}"
    )


def downgrade(api_dir: Path, home: Path) -> None:
    code = (
        "from alembic import command\n"
        "from memory_anki.infrastructure.db.migrations import build_alembic_config\n"
        f"command.downgrade(build_alembic_config(), {OLD_REVISION!r})\n"
    )
    py_in(api_dir, home, ["-c", code])
    db = sqlite3.connect(str(home / DB_REL))
    try:
        version = db.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        leftover = [
            n
            for (n,) in db.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name IN "
                "('review_log','unit_schedule','study_round','remediation_job')"
            )
        ]
        has_reminders = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='reminder_deliveries'"
        ).fetchone()
    finally:
        db.close()
    if version != OLD_REVISION or leftover or not has_reminders:
        fail(f"降级没到位：版本 {version}，残留 {leftover}，提醒表 {bool(has_reminders)}")
    say(f"✓ 数据库已回到旧版结构（{OLD_REVISION}）")


def build_web(repo: Path) -> None:
    out = subprocess.run(
        "npm run build", cwd=repo / "apps" / "web", shell=True, capture_output=True, text=True,
        encoding="utf-8", errors="replace",
    )
    if out.returncode != 0:
        say(out.stdout[-2000:])
        fail("前端打包失败")
    say("✓ 前端已重新打包")


def cmd_switch(args: argparse.Namespace) -> None:
    repo = Path(args.main_repo)
    home = Path(args.app_home) if args.app_home else live_home_from_config(repo)
    if port_busy(8012) or port_busy(8013):
        fail("请先关掉 Memory Anki（8012 / 8013 还有程序在跑）")
    if git(repo, "status", "--porcelain"):
        fail("主仓库有未提交的改动，先提交或收起")
    if git(repo, "rev-parse", "--abbrev-ref", "HEAD") != "main":
        fail("主仓库不在 main 分支")
    state_path = home / STATE_REL
    if state_path.exists() and json.loads(state_path.read_text(encoding="utf-8")).get("status") == "switched":
        fail(f"已经切换过（{state_path}）；要重来先回退")
    say("· 先在真实数据的新鲜副本上演练…")
    rehearsal = subprocess.run(
        [sys.executable, str(HERE / "rehearse.py"), "--live", str(home)],
        cwd=REBUILD_ROOT / "apps" / "api",
        env=dict(os.environ, PYTHONPATH="src", PYTHONIOENCODING="utf-8"),
        capture_output=True, text=True, encoding="utf-8",
    )
    if rehearsal.returncode != 0:
        say(rehearsal.stdout[-3000:])
        fail("演练没通过，真实数据没动")
    say("✓ 演练通过")
    backup = backup_db(home, "before-core-switch")
    before = git(repo, "rev-parse", "HEAD")
    git(repo, "merge", "--no-ff", BRANCH, "-m", "merge: 切换到新核心（rebuild/core）")
    merge = git(repo, "rev-parse", "HEAD")
    say(f"✓ main 已合入 {BRANCH}（{merge[:8]}）")
    state = {
        "status": "switching",
        "backup": str(backup),
        "main_before": before,
        "merge_commit": merge,
        "at": datetime.now().isoformat(timespec="seconds"),
    }
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    migrate_and_import(repo / "apps" / "api", home)
    if not args.skip_build:
        build_web(repo)
    state["status"] = "switched"
    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    say("\n切换完成。像平时一样双击 start-all.bat 打开；刷题在「刷题流」，随心刷卡在「随心」。")
    say(f"万一要回退：powershell -File \"{HERE / 'rollback.ps1'}\"")


def cmd_rollback(args: argparse.Namespace) -> None:
    repo = Path(args.main_repo)
    home = Path(args.app_home) if args.app_home else live_home_from_config(repo)
    if port_busy(8012) or port_busy(8013):
        fail("请先关掉 Memory Anki（8012 / 8013 还有程序在跑）")
    state_path = home / STATE_REL
    if not state_path.exists():
        fail(f"没有切换记录（{state_path}），无需回退")
    state = json.loads(state_path.read_text(encoding="utf-8"))
    backup_db(home, "before-core-rollback")
    downgrade(repo / "apps" / "api", home)
    if git(repo, "status", "--porcelain"):
        fail("主仓库有未提交的改动，先提交或收起（数据库已回到旧结构，代码还没撤）")
    # 不用 git revert：切换之后 main 上又有删旧代码等提交，撤合并会冲突。
    # 改为在切换前的那个版本上开一个新分支并切过去；main 的历史原样保留，以后还能切回来。
    branch = f"pre-core-{datetime.now():%Y%m%d-%H%M%S}"
    git(repo, "switch", "-c", branch, state["main_before"])
    state["rollback_branch"] = branch
    say(f"✓ 代码已切回切换前的版本（新分支 {branch}，main 未改动）")
    if not args.skip_build:
        build_web(repo)
    state["status"] = "rolled_back"
    state["rolled_back_at"] = datetime.now().isoformat(timespec="seconds")
    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    say("\n已回到旧版。切换之后学的内容都在（旧表一直有镜像）。双击 start-all.bat 打开即可。")


def cmd_db_drill(args: argparse.Namespace) -> None:
    """在演练副本上走一遍「切换 → 用新版评一张卡 → 回退 → 旧版代码打开」，不碰 git、不碰真实数据。"""
    work = Path(args.work)
    if not (work / DB_REL).exists():
        fail(f"{work / DB_REL} 不存在，先跑 rehearse.py")
    rebuild_api = REBUILD_ROOT / "apps" / "api"
    migrate_and_import(rebuild_api, work)
    rated = py_in(
        rebuild_api,
        work,
        [
            "-c",
            "import json\n"
            "from datetime import UTC, datetime\n"
            "import memory_anki.app.main\n"
            "from sqlalchemy import text\n"
            "from memory_anki.infrastructure.db._tables import get_session\n"
            "from memory_anki.modules.study.application import card_flow_service as c\n"
            "s = get_session(); now = datetime.now(UTC)\n"
            "p = c.read_card_session(s, workspace='primary', now=now)\n"
            "it = next(i for i in p['queue'] if i['status'] in ('unrated', 'due'))\n"
            "c.rate_card(s, round_id=p['round']['round_id'], unit_id=it['unit_id'], "
            "occurrence=it['occurrence'], rating=3, index=0, now=now)\n"
            "due = s.execute(text('SELECT due_date FROM review_unit_states WHERE id=:i'), "
            "{'i': it['unit_id']}).scalar()\n"
            "print(json.dumps({'unit': it['unit_id'], 'due': str(due)}))\n",
        ],
    )
    unit = json.loads(rated.strip().splitlines()[-1])
    say(f"✓ 新版评了一张卡：{unit['unit'][:8]} → 下次 {unit['due']}")
    downgrade(rebuild_api, work)
    old_api = MAIN_REPO / "apps" / "api"
    seen = py_in(
        old_api,
        work,
        [
            "-c",
            "import json\n"
            "import memory_anki.app.main\n"
            "from sqlalchemy import text\n"
            "from memory_anki.infrastructure.db.migrations import run_migrations\n"
            "from memory_anki.infrastructure.db._tables import get_session\n"
            "run_migrations()\n"
            "s = get_session()\n"
            f"due = s.execute(text('SELECT due_date FROM review_unit_states WHERE id=:i'), {{'i': {unit['unit']!r}}}).scalar()\n"
            f"ops = s.execute(text(\"SELECT COUNT(*) FROM review_unit_rating_operations WHERE unit_id=:i AND id LIKE 'core-%'\"), {{'i': {unit['unit']!r}}}).scalar()\n"
            "print(json.dumps({'due': str(due), 'mirrored_ops': ops}))\n",
        ],
    )
    after = json.loads(seen.strip().splitlines()[-1])
    if after["due"] != unit["due"] or not after["mirrored_ops"]:
        fail(f"回退后旧版没看到新版的评分：{after}")
    say(f"✓ 回退后旧版代码打开正常，看得到新版的评分（下次 {after['due']}，评分记录 {after['mirrored_ops']} 条）")


def main() -> int:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    for name in ("switch", "rollback"):
        p = sub.add_parser(name)
        p.add_argument("--main-repo", default=str(MAIN_REPO))
        p.add_argument("--app-home", default=None)
        p.add_argument("--skip-build", action="store_true")
    drill = sub.add_parser("db-drill")
    drill.add_argument("--work", required=True)
    args = parser.parse_args()
    {"switch": cmd_switch, "rollback": cmd_rollback, "db-drill": cmd_db_drill}[args.cmd](args)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
