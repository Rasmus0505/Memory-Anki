"""给旧版拍"行为快照"（第 0 阶段）。

在数据副本的冻结基线库上，于若干固定时刻录下：

1. unit_effects —— 每个复习单元四个评分按钮各自会排到哪天（含当天重练）
2. replay      —— 按评分历史重放出的排期状态 vs 库里存的状态
3. due         —— 各时刻"今天到期且可出"的单元及顺序
4. quiz_flow   —— 主刷题流：新宫殿冲刺计划、开始页概览、做题池题目与顺序

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/golden_master/record_old_behavior.py --out D:/MemoryAnkiRebuild/golden/old

基线库只读；需要写入的步骤在临时副本上做。输出含学习数据，放在仓库外。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from frozen_clock import frozen_at  # noqa: E402

BASELINE = Path("D:/MemoryAnkiRebuild/golden/baseline.db")

# 北京时间的固定时刻：白天、深夜、凌晨 3 点前（仍算前一天）、三天后、冲刺截止日
INSTANTS = {
    "d0_1000": "2026-11-30T10:00:00+08:00",
    "d0_2330": "2026-11-30T23:30:00+08:00",
    "d1_0130": "2026-12-01T01:30:00+08:00",
    "d3_1000": "2026-12-03T10:00:00+08:00",
    "d10_1000": "2026-12-10T10:00:00+08:00",
}

VOLATILE_KEYS = {
    "operation_id",
    "last_operation_id",
    "updated_at",
    "created_at",
    "generated_at",
    "server_time",
    "request_id",
}


def _copy_db(source: Path, target: Path) -> None:
    src = sqlite3.connect(f"file:{source.as_posix()}?mode=ro", uri=True)
    dst = sqlite3.connect(str(target))
    src.backup(dst)
    dst.close()
    src.close()


def _session_for(path: Path):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    engine = create_engine(
        f"sqlite:///{path.as_posix()}", connect_args={"check_same_thread": False}
    )
    return engine, Session(engine)


def _strip(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _strip(v) for k, v in sorted(value.items()) if k not in VOLATILE_KEYS}
    if isinstance(value, list):
        return [_strip(v) for v in value]
    return value


def _dump(path: Path, payload: Any) -> str:
    text = json.dumps(_strip(payload), ensure_ascii=False, sort_keys=True, indent=1, default=str)
    path.write_text(text, encoding="utf-8")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _active_units(session) -> list[Any]:
    from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState

    return (
        session.query(ReviewUnitState)
        .filter(ReviewUnitState.active.is_(True))
        .order_by(ReviewUnitState.id.asc())
        .all()
    )


EFFECT_KEYS = (
    "rating",
    "passed",
    "target_due_date",
    "intraday_kind",
    "intraday_due_at",
    "intraday_exhausted",
    "retry_after_minutes",
    "schedule_changed",
)


def record_unit_effects(session) -> dict[str, Any]:
    from memory_anki.core.time import local_day
    from memory_anki.modules.memory.application import unit_review_service as svc

    blank_item = SimpleNamespace(
        status="pending",
        retry_count=0,
        hard_count=0,
        again_count=0,
        final_rating=None,
        completed_at=None,
    )
    session.info.clear()
    horizon = svc._sprint_horizon(session, local_day())
    rows = {}
    for state in _active_units(session):
        snapshot = svc._state_snapshot(state, blank_item)
        effects = svc._rating_effects(snapshot, fuzz_key=state.id, horizon=horizon)
        rows[state.id] = [{key: effect[key] for key in EFFECT_KEYS} for effect in effects]
    return rows


def record_replay(session) -> dict[str, Any]:
    from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitRatingOperation
    from memory_anki.modules.memory.application.unit_fsrs_adapter import replay_history

    result = {}
    for state in _active_units(session):
        operations = (
            session.query(ReviewUnitRatingOperation)
            .filter(
                ReviewUnitRatingOperation.unit_id == state.id,
                ReviewUnitRatingOperation.undone_at.is_(None),
                ReviewUnitRatingOperation.replaced_at.is_(None),
            )
            .order_by(
                ReviewUnitRatingOperation.created_at.asc(),
                ReviewUnitRatingOperation.id.asc(),
            )
            .all()
        )
        replay = replay_history(operations, unit_id=state.id)
        stability = replay.state.stability
        result[state.id] = {
            "operations": replay.operations,
            "skipped": replay.skipped,
            "replayed_due": replay.due_date.isoformat() if replay.due_date else None,
            "replayed_passed": replay.has_passed,
            "replayed_stability": round(stability, 6) if stability else None,
            "replayed_early_step": replay.early_step,
            "stored_due": state.due_date.isoformat() if state.due_date else None,
            "stored_passed": bool(state.has_passed),
            "stored_stability": round(state.fsrs_stability, 6) if state.fsrs_stability else None,
            "stored_early_step": state.early_step,
            "stored_intraday_due_at": (
                state.intraday_due_at.isoformat() if state.intraday_due_at else None
            ),
        }
    return result


def record_due(session) -> list[dict[str, Any]]:
    from memory_anki.core.time import local_day, utc_now_naive
    from memory_anki.modules.memory.application.unit_review_queue_read import (
        list_trusted_due_units_for_queue,
    )

    rows = list_trusted_due_units_for_queue(session, local_day(), now=utc_now_naive())
    return [
        {
            "id": row.get("id") or row.get("unit_id"),
            "palace_id": row.get("palace_id"),
            "due_date": str(row.get("due_date")),
        }
        for row in rows
    ]


def _primary_round(session) -> Any:
    from memory_anki.infrastructure.db._tables.misc import FreestyleRoundState

    return (
        session.query(FreestyleRoundState)
        .filter(
            FreestyleRoundState.workspace == "primary",
            FreestyleRoundState.status == "active",
        )
        .one_or_none()
    )


def record_quiz_flow(session) -> dict[str, Any]:
    from memory_anki.core.time import local_day
    from memory_anki.modules.practice.application.freestyle_overview import (
        build_freestyle_overview,
    )
    from memory_anki.modules.practice.application.new_palace_sprint_service import (
        get_or_create_sprint_plan,
    )
    from memory_anki.modules.practice.application.round_overlay_service import (
        ensure_overlay_quiz,
    )

    today = local_day().isoformat()
    sprint = get_or_create_sprint_plan(session, on_date=today)
    session.commit()
    row = _primary_round(session)
    round_id = row.round_id if row is not None else None
    overview = build_freestyle_overview(session, day_text=today, round_id=round_id)
    ensured: dict[str, Any] = {}
    if row is not None:
        config = json.loads(row.config_json or "{}")
        ensured = ensure_overlay_quiz(
            session,
            round_id=row.round_id,
            operation_id="golden-master-ensure",
            expected_version=int(row.version),
            config=config,
        )
        session.commit()
    overlay = ((ensured or {}).get("plan") or {}).get("overlay_quiz") or {}
    return {
        "study_day": today,
        "sprint_plan": sprint,
        "overview": overview,
        "overlay_question_ids": overlay.get("question_ids"),
        "overlay": overlay,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--baseline", default=str(BASELINE))
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    baseline = Path(args.baseline)

    import memory_anki.app.main  # noqa: F401  加载全部模块，冻结时钟才能替换到它们

    digests: dict[str, str] = {}
    work = Path(tempfile.mkdtemp(prefix="golden-", dir="D:/MemoryAnkiRebuild"))
    try:
        read_copy = work / "read.db"
        _copy_db(baseline, read_copy)
        engine, session = _session_for(read_copy)
        with frozen_at(datetime.fromisoformat(INSTANTS["d0_1000"])):
            digests["replay"] = _dump(out / "replay.json", record_replay(session))
        for label, text in INSTANTS.items():
            with frozen_at(datetime.fromisoformat(text)):
                digests[f"unit_effects.{label}"] = _dump(
                    out / f"unit_effects.{label}.json", record_unit_effects(session)
                )
                digests[f"due.{label}"] = _dump(out / f"due.{label}.json", record_due(session))
            session.rollback()
        session.close()
        engine.dispose()

        for label, text in INSTANTS.items():
            write_copy = work / f"write-{label}.db"
            _copy_db(baseline, write_copy)
            engine, session = _session_for(write_copy)
            with frozen_at(datetime.fromisoformat(text)):
                digests[f"quiz_flow.{label}"] = _dump(
                    out / f"quiz_flow.{label}.json", record_quiz_flow(session)
                )
            session.close()
            engine.dispose()
    finally:
        shutil.rmtree(work, ignore_errors=True)
    (out / "digests.json").write_text(
        json.dumps(digests, indent=1, sort_keys=True), encoding="utf-8"
    )
    for key, value in sorted(digests.items()):
        print(f"{key:28s} {value}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
