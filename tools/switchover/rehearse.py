"""切换演练：在「真实数据的新鲜副本」上把新核心完整跑一遍，出一份报告。真实数据只读。

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/switchover/rehearse.py --live "C:/MemoryAnki/memory anki data"

做了什么：
1. 用 SQLite 备份接口从**只读连接**拷出真实库的一致快照（真实库一个字节都不改）
   → D:/MemoryAnkiRebuild/rehearsal-<时间>/学习数据/memory_palace.db
2. 子进程里把 MEMORY_ANKI_HOME 指向演练目录：跑全部迁移 + 导入旧数据到新核心表
3. 核对：库完整性、每个单元迁移后的排期 = 旧库存的排期、进行中的轮次已导入、
   旧评分逐条成了 history、刷题 / 刷卡会话能打开（含耗时）、再跑一次导入不重复写
4. 报告写到演练目录的 rehearsal-report.json / .md
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

DB_REL = Path("学习数据") / "memory_palace.db"


def snapshot_live(live_home: Path, work: Path) -> Path:
    source_path = live_home / DB_REL
    if not source_path.exists():
        raise SystemExit(f"找不到真实库：{source_path}")
    target = work / DB_REL
    target.parent.mkdir(parents=True, exist_ok=True)
    uri = "file:" + source_path.as_posix() + "?mode=ro"
    source = sqlite3.connect(uri, uri=True)
    dest = sqlite3.connect(str(target))
    try:
        source.backup(dest)
    finally:
        dest.close()
        source.close()
    return target


def run_inside(work: Path) -> dict:
    """在子进程里跑（配置在导入时就读 MEMORY_ANKI_HOME，必须是新进程）。"""
    env = dict(os.environ, MEMORY_ANKI_HOME=str(work), PYTHONPATH="src", PYTHONIOENCODING="utf-8")
    out = subprocess.run(
        [sys.executable, __file__, "--inside", str(work)],
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=Path(__file__).resolve().parents[2] / "apps" / "api",
    )
    if out.returncode != 0:
        print(out.stdout[-4000:])
        print(out.stderr[-4000:])
        raise SystemExit("演练子进程失败")
    return json.loads(out.stdout.strip().splitlines()[-1])


def inside(work: Path) -> dict:
    from sqlalchemy import text
    from sqlalchemy.orm import Session

    import memory_anki.app.main  # noqa: F401
    from memory_anki.core.config import DB_PATH
    from memory_anki.infrastructure.db._tables._base import engine
    from memory_anki.infrastructure.db._tables.study import UnitScheduleRow
    from memory_anki.infrastructure.db.migrations import run_migrations
    from memory_anki.modules.study.api import import_legacy, legacy_unit_schedule, read_schedule_row
    from memory_anki.modules.study.application.card_flow_service import read_card_session
    from memory_anki.modules.study.application.quiz_flow_service import read_session

    assert Path(DB_PATH).resolve() == (work / DB_REL).resolve(), DB_PATH
    report: dict = {"db": str(DB_PATH), "problems": []}
    problems: list[str] = report["problems"]

    t = time.perf_counter()
    run_migrations()
    report["migrate_seconds"] = round(time.perf_counter() - t, 2)

    with Session(engine) as session:
        t = time.perf_counter()
        first = import_legacy(session, migrated_at=datetime.now(UTC).replace(tzinfo=None))
        session.commit()
        report["import_seconds"] = round(time.perf_counter() - t, 2)
        report["import"] = {
            "units": first.units,
            "history": first.history_rows,
            "attempts": first.attempts,
            "rounds": first.rounds,
            "notes": first.notes,
        }
        again = import_legacy(session, migrated_at=datetime.now(UTC).replace(tzinfo=None))
        session.commit()
        if again.units or again.history_rows or again.attempts or again.rounds:
            problems.append(f"第二次导入又写了东西：{again}")

        integrity = session.execute(text("PRAGMA integrity_check")).scalar()
        report["integrity"] = integrity
        if integrity != "ok":
            problems.append(f"integrity_check: {integrity}")

        units = session.execute(text("SELECT * FROM review_unit_states")).all()
        mismatched = []
        for row in units:
            legacy = legacy_unit_schedule(row)
            cached = session.get(UnitScheduleRow, str(row.id))
            stored = read_schedule_row(cached) if cached is not None else None
            if stored is None or stored != legacy:
                mismatched.append(str(row.id))
        report["units_total"] = len(units)
        report["schedule_mismatches"] = len(mismatched)
        if mismatched:
            problems.append(f"{len(mismatched)} 个单元迁移后排期不一致，例如 {mismatched[:5]}")

        ops = session.execute(
            text(
                "SELECT COUNT(*) FROM review_unit_rating_operations "
                "WHERE undone_at IS NULL AND replaced_at IS NULL"
            )
        ).scalar()
        history = session.execute(text("SELECT COUNT(*) FROM review_log WHERE kind='history'")).scalar()
        report["history_rows"] = history
        if ops != history:
            problems.append(f"旧有效评分 {ops} 条，导入 history {history} 条")

        legacy_rounds = session.execute(
            text("SELECT COUNT(*) FROM freestyle_round_states WHERE status = 'active'")
        ).scalar()
        new_rounds = session.execute(
            text("SELECT COUNT(*) FROM study_round WHERE status = 'active'")
        ).scalar()
        report["active_rounds"] = {"legacy": legacy_rounds, "new": new_rounds}
        if legacy_rounds and not new_rounds:
            problems.append("旧版有进行中的轮次，但没导入")

        now = datetime.now(UTC)
        t = time.perf_counter()
        quiz = read_session(session, workspace="primary", now=now)
        report["quiz_session_seconds"] = round(time.perf_counter() - t, 3)
        t = time.perf_counter()
        quiz2 = read_session(session, workspace="primary", now=now)
        report["quiz_session_warm_seconds"] = round(time.perf_counter() - t, 3)
        report["quiz"] = {
            "questions": len(quiz2["progress"]["question_ids"]),
            "completed": len(quiz2["progress"]["completed_ids"]),
        }
        del quiz
        t = time.perf_counter()
        cards = read_card_session(session, workspace="primary", now=now)
        report["card_session_seconds"] = round(time.perf_counter() - t, 3)
        report["cards"] = {
            "queue": len(cards["queue"]),
            "rated": sum(1 for c in cards["queue"] if c["status"] == "rated"),
            "units": len(cards["units"]),
            "sprint": cards.get("sprint_unit_count", 0),
        }
        missing_previews = [u for u in cards["units"] if u not in cards["previews"]]
        if missing_previews:
            problems.append(f"{len(missing_previews)} 个单元没有评分预览")
        session.rollback()
    return report


def write_report(work: Path, report: dict) -> None:
    (work / "rehearsal-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    lines = [
        "# 新核心切换演练报告",
        "",
        f"- 时间：{report['finished_at']}",
        f"- 真实库（只读快照来源）：{report['live']}",
        f"- 演练库：{report['db']}",
        f"- 结论：**{'通过' if not report['problems'] else '有问题'}**",
        "",
        "| 项目 | 结果 |",
        "| --- | --- |",
        f"| 迁移耗时 | {report['migrate_seconds']} 秒 |",
        f"| 导入耗时 | {report['import_seconds']} 秒 |",
        f"| 导入 | 单元 {report['import']['units']}、历史评分 {report['import']['history']}、"
        f"做题记录 {report['import']['attempts']}、进行中轮次 {report['import']['rounds']} |",
        f"| 库完整性 | {report['integrity']} |",
        f"| 排期逐单元核对 | {report['units_total']} 个单元，不一致 {report['schedule_mismatches']} |",
        f"| 进行中轮次 | 旧 {report['active_rounds']['legacy']} → 新 {report['active_rounds']['new']} |",
        f"| 刷题会话 | {report['quiz']['questions']} 题（已做 {report['quiz']['completed']}）；首次 {report['quiz_session_seconds']} 秒，"
        f"再次 {report['quiz_session_warm_seconds']} 秒 |",
        f"| 刷卡会话 | 队列 {report['cards']['queue']} 张（已评 {report['cards']['rated']}，冲刺 "
        f"{report['cards']['sprint']}）；{report['card_session_seconds']} 秒 |",
        "",
    ]
    if report["problems"]:
        lines += ["## 问题", ""] + [f"- {p}" for p in report["problems"]]
    if report["import"]["notes"]:
        lines += ["", "## 导入备注", ""] + [f"- {n}" for n in report["import"]["notes"]]
    (work / "rehearsal-report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", help="真实数据目录（app home），只读")
    parser.add_argument("--work", default=None, help="演练目录，默认 D:/MemoryAnkiRebuild/rehearsal-<时间>")
    parser.add_argument("--inside", default=None, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.inside:
        print(json.dumps(inside(Path(args.inside)), ensure_ascii=False))
        return 0
    if not args.live:
        parser.error("--live 必填")
    live = Path(args.live)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    work = Path(args.work or f"D:/MemoryAnkiRebuild/rehearsal-{stamp}")
    if work.resolve() == live.resolve() or live.resolve() in work.resolve().parents:
        raise SystemExit("演练目录不能是真实数据目录")
    t = time.perf_counter()
    db = snapshot_live(live, work)
    snapshot_seconds = round(time.perf_counter() - t, 2)
    print(f"快照：{db}（{db.stat().st_size // 1024 // 1024} MB，{snapshot_seconds} 秒）")
    report = run_inside(work)
    report.update(
        live=str(live / DB_REL),
        snapshot_seconds=snapshot_seconds,
        finished_at=datetime.now().isoformat(timespec="seconds"),
    )
    write_report(work, report)
    print((work / "rehearsal-report.md").read_text(encoding="utf-8"))
    return 1 if report["problems"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
