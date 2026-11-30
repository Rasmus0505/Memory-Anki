"""第 5 阶段核对：新刷卡接口在基线副本上的评分预览 = 旧版快照；改评分 = 后写覆盖。

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/golden_master/verify_card_flow.py --snapshot D:/MemoryAnkiRebuild/golden/old
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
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
    from sqlalchemy import text

    from memory_anki.infrastructure.db._tables import Base
    from memory_anki.modules.study.api import import_legacy
    from memory_anki.modules.study.application import card_flow_service as cards

    failures: list[str] = []
    work = Path(tempfile.mkdtemp(prefix="verify-cards-", dir="D:/MemoryAnkiRebuild"))
    try:
        db = work / "cards.db"
        _copy_db(BASELINE, db)
        engine, session = _session_for(db)
        names = ("review_log", "unit_schedule", "study_round", "study_round_event", "question_attempt", "remediation_job")
        Base.metadata.create_all(engine, tables=[Base.metadata.tables[n] for n in names])
        import_legacy(session, migrated_at=datetime(2026, 11, 30, 2, tzinfo=UTC).replace(tzinfo=None))
        session.commit()
        label = "d0_1000"
        now = datetime.fromisoformat(INSTANTS[label])
        expected = json.loads((snap / f"unit_effects.{label}.json").read_text(encoding="utf-8"))
        with frozen_at(now):
            payload = cards.read_card_session(session, workspace="primary", now=now)
            checked = 0
            for unit_id, buttons in payload["previews"].items():
                want = {e["rating"]: e for e in expected.get(unit_id, [])}
                for button in buttons:
                    w = want.get(button["rating"])
                    if w is None:
                        continue
                    checked += 1
                    if (button["due_date"], button["again_in_minutes"]) != (w["target_due_date"], w["retry_after_minutes"]):
                        failures.append(f"preview {unit_id} r{button['rating']}: {button} vs {w}")
            print(f"queue {len(payload['queue'])} cards, open at {payload['open_index']}, previews checked {checked}")
            # 新学优先：队首是第一次学的卡。先单独核对「新卡记得 = 20 分钟后复查」
            fresh = next(
                (i for i in payload["queue"] if i["status"] == "unrated" and payload["units"][i["unit_id"]].get("is_new")),
                None,
            )
            if fresh is not None:
                rf = cards.rate_card(
                    session, round_id=payload["round"]["round_id"], unit_id=fresh["unit_id"], occurrence=0, rating=3, index=0, now=now
                )
                step = [i for i in rf["queue"] if i["unit_id"] == fresh["unit_id"] and i["occurrence"] == 1]
                if not step or step[0]["kind"] != "step" or step[0]["status"] != "waiting":
                    failures.append(f"new card 记得 did not add a 20-minute step: {step}")
            first_new = [i for i in payload["queue"] if i["occurrence"] == 0]
            seen_review = False
            for i in first_new:
                if not payload["units"][i["unit_id"]].get("is_new"):
                    seen_review = True
                elif seen_review:
                    failures.append("a first-learn card is queued after a review card (新学优先 broken)")
                    break
            first = next(
                item
                for item in payload["queue"]
                if item["status"] == "unrated" and not payload["units"][item["unit_id"]].get("is_new")
            )
            uid, rid = first["unit_id"], payload["round"]["round_id"]
            r1 = cards.rate_card(session, round_id=rid, unit_id=uid, occurrence=0, rating=1, index=0, now=now)
            follow = [i for i in r1["queue"] if i["unit_id"] == uid and i["occurrence"] == 1]
            if not follow or follow[0]["status"] != "waiting":
                failures.append(f"forgot did not add a waiting retry: {follow}")
            r3 = cards.rate_card(session, round_id=rid, unit_id=uid, occurrence=0, rating=3, index=0, now=now)
            if any(i["unit_id"] == uid and i["occurrence"] == 1 for i in r3["queue"]):
                failures.append("re-rating to 记得 kept the retry card")
            # 旧版评分记录镜像：忘记→记得 之后只剩一条有效记录（记得），前一条标记被替换
            ops = session.execute(
                text(
                    "SELECT rating, replaced_at IS NULL AS live, passed FROM review_unit_rating_operations "
                    "WHERE unit_id=:id AND id LIKE 'core-%' ORDER BY created_at, id"
                ),
                {"id": uid},
            ).all()
            live_ops = [o for o in ops if o.live]
            if len(ops) != 2 or len(live_ops) != 1 or live_ops[0].rating != 3:
                failures.append(f"legacy op mirror wrong after 忘记→记得: {[tuple(o) for o in ops]}")
            hidden = session.execute(
                text("SELECT COUNT(*) FROM study_sessions WHERE id LIKE 'core-%' AND deleted_at IS NULL")
            ).scalar()
            if hidden:
                failures.append("mirror study session visible in history")
            # 刷题自动入排期这条路也要镜像：同一轮改评分只留最后一条有效
            from memory_anki.modules.study.application.unit_rating import apply_quiz_unit_rating

            qu = next(i["unit_id"] for i in payload["queue"] if i["status"] == "unrated" and i["unit_id"] != uid)
            apply_quiz_unit_rating(session, unit_id=qu, rating=1, round_id=rid, now=now)
            apply_quiz_unit_rating(session, unit_id=qu, rating=3, round_id=rid, now=now)
            qops = session.execute(
                text(
                    "SELECT rating, replaced_at IS NULL AS live FROM review_unit_rating_operations "
                    "WHERE unit_id=:id AND study_session_id LIKE 'core-quiz-%'"
                ),
                {"id": qu},
            ).all()
            if [o.rating for o in qops if o.live] != [3] or len(qops) != 2:
                failures.append(f"quiz op mirror wrong: {[tuple(o) for o in qops]}")
            # 已评的卡：按钮预览仍是「这次评分之前」的效果，不是在新排期上再评一次
            if r3["previews"][uid] != payload["previews"][uid]:
                failures.append(f"rated card previews drifted: {r3['previews'][uid]} vs {payload['previews'][uid]}")
            # 旧版评过、还挂着重练的卡：在新版评了重练之后，这张重练要留在队列里显示已评
            legacy_retry = next(
                (i for i in payload["queue"] if i["kind"] != "source" and i["status"] in ("due", "waiting")),
                None,
            )
            if legacy_retry is not None:
                lu = legacy_retry["unit_id"]
                cards.rate_card(
                    session, round_id=rid, unit_id=lu, occurrence=legacy_retry["occurrence"], rating=3, index=0, now=now
                )
                again = cards.read_card_session(session, workspace="primary", now=now)
                kept = [i for i in again["queue"] if i["unit_id"] == lu and i["occurrence"] == legacy_retry["occurrence"]]
                if not kept or kept[0]["status"] != "rated":
                    failures.append(f"legacy retry vanished after rating: {kept}")
                print(f"legacy retry checked: {lu[:8]} occ {legacy_retry['occurrence']}")
            else:
                print("legacy retry: none pending in baseline (skipped)")
            stored = session.execute(text("SELECT due_date FROM review_unit_states WHERE id=:id"), {"id": uid}).scalar()
            want3 = next(e for e in expected[uid] if e["rating"] == 3)["target_due_date"]
            # 记得 may schedule a same-day 20-minute step; the day-level due must match a direct 记得
            if str(stored)[:10] != want3:
                failures.append(f"after 忘记→记得 due {stored} != direct 记得 {want3}")
        session.close()
        engine.dispose()
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"card flow verification: {len(failures)} problems")
    for line in failures[:10]:
        print(" ", line)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
