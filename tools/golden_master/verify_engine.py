"""用旧版行为快照核对新引擎（第 2 阶段完成标志：100% 一致）。

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/golden_master/verify_engine.py --snapshot D:/MemoryAnkiRebuild/golden/old

只读基线库，不写任何东西。
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import date, datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from record_old_behavior import BASELINE, INSTANTS  # noqa: E402

from memory_anki.modules.study_engine import (  # noqa: E402
    FsrsCard,
    Intraday,
    UnitSchedule,
    is_servable,
    preview,
    resolve_horizon,
)
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR  # noqa: E402


def _dt(value: Any) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(str(value))


def _d(value: Any) -> date | None:
    if not value:
        return None
    return date.fromisoformat(str(value)[:10])


def load_units(db: Path) -> tuple[list[tuple[UnitSchedule, dict[str, Any]]], dict[str, Any]]:
    con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    rows = con.execute(
        """
        SELECT u.*, p.group_sort_order AS palace_sort, p.deleted_at AS palace_deleted,
               p.archived AS palace_archived
        FROM review_unit_states u JOIN palaces p ON p.id = u.palace_id
        WHERE u.active = 1 ORDER BY u.id
        """
    ).fetchall()
    exam_row = con.execute("SELECT value FROM config WHERE key = 'exam_settings'").fetchone()
    exam = json.loads(exam_row[0]) if exam_row and exam_row[0] else {}
    units = []
    for row in rows:
        card = FsrsCard(
            stability=row["fsrs_stability"],
            difficulty=row["fsrs_difficulty"],
            state=int(row["fsrs_state"]) if row["fsrs_state"] is not None else 1,
            step=row["fsrs_step"],
            due_at=_dt(row["fsrs_due_at"]),
            last_review=_dt(row["fsrs_last_review"]),
        )
        schedule = UnitSchedule(
            unit_id=row["id"],
            due_date=_d(row["due_date"]),
            has_passed=bool(row["has_passed"]),
            stage_index=int(row["stage_index"] or 0),
            card=card,
            intraday=Intraday(
                day=_d(row["intraday_day"]),
                due_at=_dt(row["intraday_due_at"]),
                retries=int(row["intraday_retries"] or 0),
                step_pending=bool(row["intraday_step_pending"]),
            ),
            early_step=row["early_step"],
            lapse_original_days=row["lapse_original_interval_days"],
            lapse_started_on=_d(row["lapse_started_on"]),
        )
        meta = {
            "palace_id": row["palace_id"],
            "palace_sort": row["palace_sort"] or 0,
            "topology_order": row["topology_order"] or 0,
            "visible": row["palace_deleted"] is None and not row["palace_archived"],
        }
        units.append((schedule, meta))
    return units, exam


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", required=True)
    parser.add_argument("--baseline", default=str(BASELINE))
    args = parser.parse_args()
    snap = Path(args.snapshot)
    units, exam = load_units(Path(args.baseline))
    failures: list[str] = []
    checked = 0
    for label, text in INSTANTS.items():
        now = datetime.fromisoformat(text)
        today = DEFAULT_CALENDAR.study_day_of(now)
        horizon = resolve_horizon(
            exam_date=exam.get("exam_date"), sprint_mode=bool(exam.get("sprint_mode")), today=today
        )
        expected = json.loads((snap / f"unit_effects.{label}.json").read_text(encoding="utf-8"))
        for schedule, _meta in units:
            got = [
                {
                    "intraday_due_at": _iso(o.intraday_due_at),
                    "intraday_exhausted": o.intraday_exhausted,
                    "intraday_kind": o.intraday_kind,
                    "passed": o.passed,
                    "rating": o.rating,
                    "retry_after_minutes": o.retry_after_minutes,
                    "schedule_changed": o.schedule_changed,
                    "target_due_date": o.due_date.isoformat(),
                }
                for o in preview(schedule, now=now, horizon=horizon)
            ]
            want = expected.get(schedule.unit_id)
            checked += 4
            if got != want:
                failures.append(f"effects {label} {schedule.unit_id}\n  want {want}\n  got  {got}")
        due_expected = json.loads((snap / f"due.{label}.json").read_text(encoding="utf-8"))
        servable = [
            (meta["palace_sort"], meta["palace_id"], s.due_date, meta["topology_order"], s.unit_id)
            for s, meta in units
            if meta["visible"] and is_servable(s, today=today, now=now)
        ]
        servable.sort()
        got_ids = [row[4] for row in servable]
        want_ids = [row["id"] for row in due_expected]
        checked += 1
        if got_ids != want_ids:
            failures.append(
                f"due {label}: want {len(want_ids)} got {len(got_ids)}; "
                f"missing {sorted(set(want_ids) - set(got_ids))[:5]} "
                f"extra {sorted(set(got_ids) - set(want_ids))[:5]}"
            )
    print(f"checked {checked} expectations, {len(failures)} mismatches")
    for line in failures[:20]:
        print(line)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
