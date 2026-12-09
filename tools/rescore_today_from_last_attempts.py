"""按「最后一次作答」重算今天（学习日）的自动评分。

撤销重答不该让旧评分留着：这里找出本轮里「按当前作答算出来的评分」和「已经写进
review_log 的评分」不一致的单元，用业务代码同一条链路（apply_quiz_unit_rating /
retract_quiz_unit_rating）改写，和以后新答题走的是同一套规则。

用法：
    python tools/rescore_today_from_last_attempts.py            # 只预览
    python tools/rescore_today_from_last_attempts.py --apply    # 备份后写入
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import UTC, date, datetime
from pathlib import Path

_API_SRC = Path(__file__).resolve().parents[1] / "apps" / "api" / "src"
if str(_API_SRC) not in sys.path:
    sys.path.insert(0, str(_API_SRC))


def _study_day_window(day: date) -> tuple[datetime, datetime]:
    """学习日凌晨 3 点换日：返回这个学习日覆盖的 UTC 窗口。"""
    from datetime import timedelta

    from memory_anki.modules.study_engine import DEFAULT_CALENDAR

    start = DEFAULT_CALENDAR.day_start(day)
    end = DEFAULT_CALENDAR.day_start(day + timedelta(days=1))
    return start.replace(tzinfo=None), end.replace(tzinfo=None)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="真正写入（先备份数据库）")
    parser.add_argument("--round-id", default="", help="只处理这一轮（默认：本机当前进行中的轮次）")
    parser.add_argument("--day", default="", help="学习日 YYYY-MM-DD（默认：最近有自动评分的那天）")
    args = parser.parse_args()

    from sqlalchemy import text
    from sqlalchemy.orm import Session

    from memory_anki.core.time import utc_now_naive
    from memory_anki.infrastructure.db._tables._base import engine
    from memory_anki.infrastructure.db._tables.study import ReviewLog, StudyRound
    from memory_anki.modules.study.application import quiz_flow_service as flow
    from memory_anki.modules.study.application.unit_rating import (
        apply_quiz_unit_rating,
        retract_quiz_unit_rating,
    )
    from memory_anki.modules.study_engine import DEFAULT_CALENDAR

    now = utc_now_naive()

    session = Session(engine)
    try:
        if args.day:
            day = date.fromisoformat(args.day)
        else:
            latest = session.execute(
                text(
                    "SELECT MAX(occurred_at) FROM review_log "
                    "WHERE source = 'quiz_auto' AND round_id IS NOT NULL"
                )
            ).scalar()
            if latest is None:
                print("库里没有任何自动评分记录。")
                return 0
            moment = latest if isinstance(latest, datetime) else datetime.fromisoformat(str(latest))
            day = DEFAULT_CALENDAR.study_day_of(moment.replace(tzinfo=UTC))
        start, end = _study_day_window(day)
        print(f"学习日 {day} 窗口（UTC）: {start} ~ {end}")

        if args.round_id:
            rounds = [session.get(StudyRound, args.round_id)]
        else:
            rounds = (
                session.query(StudyRound)
                .filter(StudyRound.status == "active")
                .order_by(StudyRound.created_at.desc())
                .all()
            )
        rounds = [r for r in rounds if r is not None]
        if not rounds:
            print("没有进行中的轮次。")
            return 0

        plan: list[dict] = []
        for row in rounds:
            settings = flow.flow_settings(session, row)
            if not settings.get("auto_schedule"):
                print(f"轮次 {row.round_id} 没开「自动入排期」，跳过。")
                continue
            c = flow.compute(session, row, now)
            synced = flow._synced_ratings(session, row.round_id)
            withdrawn = flow._withdrawn_units(session, row.round_id)
            tree = flow.build_map(
                c.inputs,
                pool_question_ids=list(c.progress.question_ids),
                states=c.progress.states,
                strict=bool(settings.get("strict")),
                remediated_unit_ids=flow._remediated_units(row),
                synced_ratings=synced,
            )
            manual = settings.get("manual_ratings") or {}
            for unit in tree["units"]:
                uid = unit["unit_id"]
                if uid in manual:
                    continue
                want = unit["rating"]
                have = unit["synced_rating"]
                if want == have:
                    continue
                # 只动今天这个学习日里被写过的评分，别去翻旧账。
                touched_today = (
                    session.query(ReviewLog.seq)
                    .filter(
                        ReviewLog.unit_id == uid,
                        ReviewLog.round_id == row.round_id,
                        ReviewLog.source == "quiz_auto",
                        ReviewLog.occurred_at >= start,
                        ReviewLog.occurred_at < end,
                    )
                    .first()
                    is not None
                )
                if not touched_today:
                    continue
                plan.append(
                    {
                        "round_id": row.round_id,
                        "unit_id": uid,
                        "title": unit["title"],
                        "have": have,
                        "want": want,
                        "withdrawn": uid in withdrawn,
                    }
                )

        if not plan:
            print("今天没有需要修正的评分。")
            return 0

        print(f"\n需要修正 {len(plan)} 个单元：")
        for item in plan:
            print(
                f"  {item['title'] or item['unit_id']}: "
                f"已写入 {item['have']} → 应为 {item['want']}"
            )

        if not args.apply:
            print("\n（预览模式）确认无误后加 --apply 执行。")
            return 0

        db_path = Path(engine.url.database)
        backup = db_path.with_name(
            f"{db_path.stem}.备份-重算评分-{datetime.now():%Y%m%d-%H%M%S}{db_path.suffix}"
        )
        shutil.copy2(db_path, backup)
        print(f"\n已备份数据库到: {backup}")

        changed = 0
        for item in plan:
            if item["want"] is None:
                result = retract_quiz_unit_rating(
                    session, unit_id=item["unit_id"], round_id=item["round_id"], now=now
                )
            else:
                result = apply_quiz_unit_rating(
                    session,
                    unit_id=item["unit_id"],
                    rating=int(item["want"]),
                    round_id=item["round_id"],
                    now=now,
                )
            if result:
                changed += 1
        session.commit()
        print(f"已改写 {changed} 个单元的评分。")
        return 0
    finally:
        session.close()


if __name__ == "__main__":
    raise SystemExit(main())
