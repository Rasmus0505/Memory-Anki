"""第 3 阶段核对：旧库导入新表后，用新表里的数据重跑全部快照核对。

1. 在基线库的临时副本上建新表、导入两次（第二次必须什么都不写）
2. ``unit_schedule`` 与 ``review_log`` 折叠出的排期 == 旧库存的排期
3. 用新表的排期重跑排期/到期快照核对（verify_engine）
4. 新轮次事件折叠出的刷题进度 == 旧计划里的进度，并重跑做题池快照核对

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/golden_master/verify_migration.py --snapshot D:/MemoryAnkiRebuild/golden/old
"""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import verify_engine  # noqa: E402
import verify_quiz_pool  # noqa: E402
from record_old_behavior import BASELINE, _copy_db, _session_for  # noqa: E402


def _check_schedules(session, failures: list[str]) -> dict[str, object]:
    from sqlalchemy import text

    from memory_anki.infrastructure.db._tables.study import ReviewLog, UnitScheduleRow
    from memory_anki.modules.study.api import legacy_unit_schedule, read_schedule_row
    from memory_anki.modules.study_engine.review_log import LogEntry, current_schedule
    from memory_anki.modules.study_engine.schedule_codec import decode

    legacy = {
        row.id: legacy_unit_schedule(row)
        for row in session.execute(text("SELECT * FROM review_unit_states")).all()
    }
    stored = {row.unit_id: read_schedule_row(row) for row in session.query(UnitScheduleRow).all()}
    if set(stored) != set(legacy):
        failures.append(f"unit_schedule rows {len(stored)} vs legacy units {len(legacy)}")
    logs: dict[str, list[LogEntry]] = {}
    for row in session.query(ReviewLog).order_by(ReviewLog.seq).all():
        logs.setdefault(row.unit_id, []).append(
            LogEntry(
                event_id=row.event_id,
                kind=row.kind,
                schedule=json.loads(row.schedule_json) if row.kind != "history" else None,
                target_event_id=row.target_event_id,
            )
        )
    for unit_id, want in legacy.items():
        if stored.get(unit_id) != want:
            failures.append(f"unit_schedule {unit_id}: {stored.get(unit_id)} != {want}")
        folded = current_schedule(logs.get(unit_id, []))
        if folded is None or decode(folded) != want:
            failures.append(f"review_log fold {unit_id} differs")
    return stored


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", required=True)
    args = parser.parse_args()
    import memory_anki.app.main  # noqa: F401
    from memory_anki.infrastructure.db._tables import Base
    from memory_anki.infrastructure.db._tables import study as study_tables
    from memory_anki.modules.study.api import import_legacy

    failures: list[str] = []
    work = Path(tempfile.mkdtemp(prefix="verify-migration-", dir="D:/MemoryAnkiRebuild"))
    try:
        db = work / "migrated.db"
        _copy_db(BASELINE, db)
        engine, session = _session_for(db)
        tables = [
            Base.metadata.tables[name]
            for name in ("review_log", "unit_schedule", "study_round", "study_round_event", "question_attempt")
        ]
        Base.metadata.create_all(engine, tables=tables)
        migrated_at = datetime(2026, 11, 30, 2, 0, tzinfo=UTC).replace(tzinfo=None)
        first = import_legacy(session, migrated_at=migrated_at)
        session.commit()
        second = import_legacy(session, migrated_at=migrated_at)
        session.commit()
        print(
            f"import: units {first.units}, history {first.history_rows}, attempts {first.attempts}, "
            f"rounds {first.rounds}; notes {first.notes}"
        )
        if second.units or second.history_rows or second.attempts or second.rounds:
            failures.append(f"second import wrote rows: {second}")
        stored = _check_schedules(session, failures)

        # 3. 用新表排期重跑排期/到期核对
        old_loader = verify_engine.load_units

        def new_loader(path: Path):
            units, exam = old_loader(path)
            return [(stored[s.unit_id], meta) for s, meta in units], exam

        verify_engine.load_units = new_loader
        sys.argv = ["verify_engine", "--snapshot", args.snapshot]
        if verify_engine.main() != 0:
            failures.append("verify_engine on migrated schedules failed")

        # 4. 刷题进度
        from memory_anki.infrastructure.db._tables.study import StudyRound, StudyRoundEvent
        from memory_anki.modules.study_engine.quiz_codec import decode_event
        from memory_anki.modules.study_engine.quiz_round import fold

        primary = session.query(StudyRound).filter_by(workspace="primary", status="active").one()
        events = [
            decode_event(e.event_id, json.loads(e.payload_json))
            for e in session.query(StudyRoundEvent)
            .filter_by(round_id=primary.round_id, stream="quiz")
            .order_by(StudyRoundEvent.seq)
        ]
        folded = fold(events).progress
        legacy_plan = json.loads(
            sqlite3.connect(f"file:{BASELINE.as_posix()}?mode=ro", uri=True)
            .execute("SELECT plan_json FROM freestyle_round_states WHERE round_id = ?", (primary.round_id,))
            .fetchone()[0]
        )
        expected = verify_quiz_pool._progress_from_plan(legacy_plan.get("overlay_quiz") or {})
        if folded != expected:
            failures.append("folded quiz progress differs from legacy overlay")
        verify_quiz_pool._progress_from_plan = lambda _raw: folded
        sys.argv = ["verify_quiz_pool", "--snapshot", args.snapshot]
        if verify_quiz_pool.main() != 0:
            failures.append("verify_quiz_pool on migrated round failed")
        _ = study_tables
        session.close()
        engine.dispose()
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"migration verification: {len(failures)} problems")
    for line in failures[:20]:
        print(" ", line)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
