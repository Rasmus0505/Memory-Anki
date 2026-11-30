"""用旧版快照核对新引擎的刷题做题池（题目集合、顺序、进度合并）。

输入数据仍用旧版的只读查询从基线库取（第 3 阶段会换成新表），核对的是
``study_engine.quiz_pool`` + ``quiz_progress`` 的计算结果。

用法（在 apps/api 下）::

    $env:PYTHONPATH="src"; python ../../tools/golden_master/verify_quiz_pool.py --snapshot D:/MemoryAnkiRebuild/golden/old
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from frozen_clock import frozen_at  # noqa: E402
from record_old_behavior import (  # noqa: E402
    BASELINE,
    INSTANTS,
    _copy_db,
    _primary_round,
    _session_for,
)

from memory_anki.modules.study_engine.quiz_pool import (  # noqa: E402
    KINDS,
    PalaceTree,
    PoolRequest,
    PoolSettings,
    QuestionRef,
    UnitRegion,
    build_pool,
    question_kind,
)
from memory_anki.modules.study_engine.quiz_progress import (  # noqa: E402
    Parked,
    QuizProgress,
    rescope,
)


def _progress_from_plan(raw: dict[str, Any]) -> QuizProgress:
    parked = raw.get("parked") or {}
    return QuizProgress.normalized(
        scope_signature=raw.get("scope_signature"),
        quiz_scope=raw.get("quiz_scope"),
        seed=raw.get("seed"),
        question_ids=raw.get("question_ids") or [],
        current_index=raw.get("current_index"),
        completed_ids=raw.get("completed_ids") or [],
        states={int(k): v for k, v in (raw.get("states") or {}).items()},
        excluded_ids=raw.get("excluded_ids") or [],
        skipped_palace_ids=raw.get("skipped_palace_ids") or [],
        parked=Parked(
            question_ids=tuple(parked.get("question_ids") or ()),
            completed_ids=tuple(parked.get("completed_ids") or ()),
            states={int(k): v for k, v in (parked.get("states") or {}).items()},
        ),
    )


def build_request(
    session, row, sprint_ids: list[int]
) -> tuple[PoolRequest, PoolSettings, QuizProgress]:
    from memory_anki.modules.content.public.queries import list_palace_node_paths
    from memory_anki.modules.memory.public.queries import list_unit_scheduling_nodes
    from memory_anki.modules.practice.application.round_state_payload import _plan_of
    from memory_anki.modules.practice.domain.feed_config import sanitize_feed_config
    from memory_anki.modules.practice.domain.round_plan import (
        live_review_palace_ids,
        live_review_unit_ids,
        removed_review_palace_ids,
    )
    from memory_anki.modules.quiz.public.queries import (
        list_node_bindings_for_palaces,
        list_published_questions_for_palaces,
    )

    plan = _plan_of(row)
    config = sanitize_feed_config(json.loads(row.config_json or "{}"))
    previous = _progress_from_plan(plan.get("overlay_quiz") or {})
    round_palaces = live_review_palace_ids(plan)
    extra = [pid for pid in sprint_ids if pid not in set(round_palaces)]
    palace_ids = round_palaces + extra
    trees = {
        int(pid): PalaceTree(
            root_uid=str(t.get("root_uid") or ""), parents=dict(t.get("parents") or {})
        )
        for pid, t in list_palace_node_paths(session, sorted(set(palace_ids))).items()
    }
    units = [
        UnitRegion(
            palace_id=int(u.get("palace_id") or 0),
            anchor_uid=str(u.get("anchor_uid") or ""),
            node_uids=tuple(str(n) for n in (u.get("node_uids") or [])),
        )
        for u in list_unit_scheduling_nodes(session, live_review_unit_ids(plan)).values()
    ]
    bindings: dict[int, set[tuple[int, str]]] = {}
    for b in list_node_bindings_for_palaces(session, palace_ids=palace_ids):
        qid, node, pid = (
            int(b.get("question_id") or 0),
            str(b.get("node_uid") or ""),
            int(b.get("palace_id") or 0),
        )
        if qid > 0 and node and pid > 0:
            bindings.setdefault(qid, set()).add((pid, node))
    questions = []
    for q in list_published_questions_for_palaces(
        session, palace_ids=palace_ids, question_type="all"
    ):
        qid, pid = int(q.get("id") or 0), int(q.get("palace_id") or 0)
        meta = q.get("source_meta") if isinstance(q.get("source_meta"), dict) else {}
        questions.append(
            QuestionRef(
                id=qid,
                palace_id=pid,
                kind=question_kind(q.get("question_type")),
                is_ai=str(meta.get("source_kind") or "").strip() == "external_ai_remediation",
                own_nodes=frozenset(node for bp, node in bindings.get(qid, ()) if bp == pid),
            )
        )
    streams = config.get("streams") if isinstance(config.get("streams"), dict) else {}
    quiz_stream = streams.get("quiz") if isinstance(streams.get("quiz"), dict) else {}
    settings = PoolSettings(
        range_mode=str(config.get("overlay_question_range") or ""),
        include_ai=bool(config.get("overlay_include_ai_questions", False)),
        kinds=frozenset(str(k) for k in (config.get("overlay_question_kinds") or KINDS)),
        quiz_scope=str(
            quiz_stream.get("quiz_scope") or config.get("quiz_scope") or "cross_palace_random"
        ),
        type_order=str(config.get("overlay_type_order") or "interleave"),
        nesting=str(config.get("overlay_type_palace_nesting") or "palace_then_type"),
        seed=int(config.get("seed") or 0),
    )
    request = PoolRequest(
        palace_ids=palace_ids,
        questions=questions,
        units=units,
        trees=trees,
        removed_palace_ids=frozenset(removed_review_palace_ids(plan)),
        skipped_palace_ids=frozenset(previous.skipped_palace_ids),
        whole_palace_ids=frozenset(sprint_ids),
        settings=settings,
    )
    return request, settings, previous


SPRINT_KEYS = (
    "attempted_questions",
    "backlog_palace_ids",
    "completed_palaces",
    "days",
    "days_remaining",
    "launch_palace_ids",
    "pace_status",
    "target_date",
    "today",
    "today_palace_ids",
    "today_pending_palace_ids",
    "total_palaces",
    "total_questions",
)


def _check_sprint(session, label: str, want: dict[str, Any]) -> list[str]:
    """新宫殿冲刺：用引擎按已存计划重算今天的进度与要出的宫殿。"""
    from memory_anki.core.time import local_day
    from memory_anki.modules.practice.application import new_palace_sprint_service as svc
    from memory_anki.modules.study_engine.sprint import build_sprint_plan_payload

    saved = svc._read_saved_plan(session)
    if saved is None:
        return [f"{label} sprint: baseline has no saved plan"]
    got = build_sprint_plan_payload(
        plan_days=saved["days"],
        palaces_by_id=svc._load_palace_items(session),
        today=local_day(),
        target_date=svc._resolve_target_date(saved.get("target_date")),
    )
    return [
        f"{label} sprint.{key}: {got.get(key)!r:.80} vs {want.get(key)!r:.80}"
        for key in SPRINT_KEYS
        if json.loads(json.dumps(got.get(key), default=str)) != want.get(key)
    ]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", required=True)
    args = parser.parse_args()
    snap = Path(args.snapshot)
    import memory_anki.app.main  # noqa: F401

    failures: list[str] = []
    work = Path(tempfile.mkdtemp(prefix="verify-pool-", dir="D:/MemoryAnkiRebuild"))
    try:
        copy = work / "read.db"
        _copy_db(BASELINE, copy)
        engine, session = _session_for(copy)
        row = _primary_round(session)
        for label, text in INSTANTS.items():
            expected = json.loads((snap / f"quiz_flow.{label}.json").read_text(encoding="utf-8"))
            sprint_ids = [int(p) for p in expected["sprint_plan"].get("launch_palace_ids") or []]
            with frozen_at(datetime.fromisoformat(text)):
                request, settings, previous = build_request(session, row, sprint_ids)
                failures.extend(_check_sprint(session, label, expected["sprint_plan"]))
            pool = build_pool(request)
            progress = rescope(previous, pool, settings)
            want = expected["overlay"]
            checks = {
                "question_ids": (list(progress.question_ids), want["question_ids"]),
                "completed_ids": (list(progress.completed_ids), want["completed_ids"]),
                "current_index": (progress.current_index, want["current_index"]),
                "parked_ids": (list(progress.parked.question_ids), want["parked"]["question_ids"]),
                "kind_counts": (pool.kind_counts, want["kind_counts"]),
                "ai_question_count": (pool.ai_question_count, want["ai_question_count"]),
                "candidate_count": (len(pool.question_ids), want["candidate_count"]),
                "scope_signature": (progress.scope_signature, want["scope_signature"]),
            }
            for name, (got, exp) in checks.items():
                if got != exp:
                    detail = (
                        f"{len(got)} vs {len(exp)}"
                        if isinstance(got, list)
                        else f"{got!r} vs {exp!r}"
                    )
                    failures.append(f"{label} {name}: {detail}")
            print(
                f"{label}: {len(progress.question_ids)} questions, completed {len(progress.completed_ids)}"
            )
        session.close()
        engine.dispose()
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"{len(failures)} mismatches")
    for line in failures:
        print(" ", line)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
