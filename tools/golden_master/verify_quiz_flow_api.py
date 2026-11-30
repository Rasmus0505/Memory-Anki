"""第 4 阶段核对：新刷题流接口在基线副本上打开，题目与顺序必须与旧版快照一致。

再模拟一次作答、重复发送、改设置，检查幂等与即时生效。

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/golden_master/verify_quiz_flow_api.py --snapshot D:/MemoryAnkiRebuild/golden/old
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from frozen_clock import frozen_at  # noqa: E402
from record_old_behavior import BASELINE, INSTANTS, _copy_db, _session_for  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", required=True)
    args = parser.parse_args()
    snap = Path(args.snapshot)
    import memory_anki.app.main  # noqa: F401
    from memory_anki.infrastructure.db._tables import Base
    from memory_anki.modules.study.api import import_legacy
    from memory_anki.modules.study.application import quiz_flow_service as flow

    failures: list[str] = []
    work = Path(tempfile.mkdtemp(prefix="verify-flow-", dir="D:/MemoryAnkiRebuild"))
    try:
        db = work / "flow.db"
        _copy_db(BASELINE, db)
        engine, session = _session_for(db)
        names = (
            "review_log",
            "unit_schedule",
            "study_round",
            "study_round_event",
            "question_attempt",
        )
        Base.metadata.create_all(
            engine, tables=[Base.metadata.tables[n] for n in names]
        )
        import_legacy(
            session,
            migrated_at=datetime(2026, 11, 30, 2, tzinfo=UTC).replace(tzinfo=None),
        )
        session.commit()
        for label, text in INSTANTS.items():
            now = datetime.fromisoformat(text)
            expected = json.loads(
                (snap / f"quiz_flow.{label}.json").read_text(encoding="utf-8")
            )
            with frozen_at(now):
                started = time.perf_counter()
                payload = flow.read_session(session, workspace="primary", now=now)
                elapsed = (time.perf_counter() - started) * 1000
            got = payload["progress"]["question_ids"]
            want = expected["overlay"]["question_ids"]
            if got != want:
                failures.append(
                    f"{label}: {len(got)} vs {len(want)} questions (order or set differs)"
                )
            units = sum(
                len(p["units"])
                for s in payload["map"]["subjects"]
                for c in s["chapters"]
                for p in c["palaces"]
            )
            print(
                f"{label}: {len(got)} questions, map units {units}, first payloads "
                f"{len(payload['questions'])}, {elapsed:.0f} ms"
            )
        now = datetime.fromisoformat(INSTANTS["d0_1000"])
        with frozen_at(now):
            payload = flow.read_session(session, workspace="primary", now=now)
            rid = payload["round"]["round_id"]
            qid = payload["progress"]["question_ids"][
                payload["progress"]["current_index"]
            ]
            # 迁移后第一次只翻页：旧版已写过排期的单元不能被重复评分
            moved = flow.post_events(
                session,
                round_id=rid,
                events_raw=[{"event_id": "t-0", "kind": "moved", "index": 1}],
                device="test",
                now=now,
            )
            if moved["unit_ratings"]:
                failures.append(f"moving re-rated units: {moved['unit_ratings']}")
            event = {
                "event_id": "t-1",
                "kind": "answered",
                "question_id": qid,
                "state": {"resolved": True, "correct": False},
            }
            first = flow.post_events(
                session, round_id=rid, events_raw=[event], device="test", now=now
            )
            again = flow.post_events(
                session, round_id=rid, events_raw=[event], device="test", now=now
            )
            if first["applied"] != ["t-1"] or again["applied"]:
                failures.append(
                    f"idempotency: {first['applied']} then {again['applied']}"
                )
            if qid not in first["progress"]["completed_ids"]:
                failures.append("answered question not completed")
            reopened = flow.read_session(session, workspace="primary", now=now)
            if (
                reopened["progress"]["question_ids"]
                != payload["progress"]["question_ids"]
            ):
                failures.append("reopen changed order after answering")
            changed = flow.update_settings(
                session,
                round_id=rid,
                quiz={"kinds": ["objective", "subjective"]},
                flow={"auto_schedule": True},
                now=now,
            )
            if len(changed["progress"]["question_ids"]) <= len(
                payload["progress"]["question_ids"]
            ):
                failures.append("including subjective did not grow the pool")
            if qid not in changed["progress"]["completed_ids"]:
                failures.append("settings change lost the answered question")
            if not changed["settings"]["flow"]["auto_schedule"]:
                failures.append("flow setting not saved")
            rated = flow.post_events(
                session,
                round_id=rid,
                events_raw=[{"event_id": "t-2", "kind": "moved", "index": 3}],
                device="test",
                now=now,
            )
            print(f"auto-schedule ratings after enabling: {len(rated['unit_ratings'])}")
        session.close()
        engine.dispose()
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"quiz flow api verification: {len(failures)} problems")
    for line in failures:
        print(" ", line)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
