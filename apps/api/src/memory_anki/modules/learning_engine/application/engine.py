"""引擎状态：从做题记录折叠出来，进程内缓存，增量推进。

- 结构（知识点 / 关系 / 覆盖 / 题目元数据）变了，或有作答被撤销 → 整体重算（约 1–2 秒）
- 只是多了新作答 → 只折叠新作答，并记下每条作答的“答后瞬间”
"""

from __future__ import annotations

import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.modules.study_engine.adaptive.fold import EngineState, Moment, apply_attempt
from memory_anki.modules.study_engine.adaptive.model import Graph, QuestionInfo
from memory_anki.modules.study_engine.adaptive.predict import PredictParams
from memory_anki.modules.study_engine.calendar import as_utc

from . import settings as engine_settings
from .structure import (
    ensure_structure,
    load_attempts,
    load_graph,
    load_questions,
    structure_signature,
)

MOMENT_MEMORY = 400
# 单元已经通过、但知识点还没在刷题里见过：按“读过、大概记得”起步（白皮书 D12）
PASSED_UNIT_PRIOR = 0.7


@dataclass
class Snapshot:
    signature: tuple
    params: PredictParams
    graph: Graph
    questions: dict[int, QuestionInfo]
    priors: dict[str, float]
    state: EngineState
    max_attempt_id: int
    version: int = 0
    moments: OrderedDict[str, Moment] = field(default_factory=OrderedDict)


_LOCK = threading.RLock()
_CACHE: dict[str, Snapshot] = {}


def _priors(session: Session, graph: Graph) -> dict[str, float]:
    passed = {
        str(r[0])
        for r in session.execute(text("SELECT id FROM review_unit_states WHERE has_passed = 1 AND active = 1")).all()
    }
    return {pid: PASSED_UNIT_PRIOR for pid, p in graph.points.items() if p.unit_id and p.unit_id in passed}


def _remember(snap: Snapshot, moment: Moment) -> None:
    snap.moments[moment.event_id] = moment
    while len(snap.moments) > MOMENT_MEMORY:
        snap.moments.popitem(last=False)


def _fold_into(snap: Snapshot, attempts, *, keep_moments: bool) -> None:
    for attempt in sorted(attempts, key=lambda a: (as_utc(a.at), a.event_id)):
        question = snap.questions.get(attempt.question_id)
        if question is None or not question.coverage:
            continue
        moment = apply_attempt(
            snap.state, attempt, question, snap.graph, params=snap.params, priors=snap.priors
        )
        if keep_moments:
            _remember(snap, moment)
    snap.version += 1


def _rebuild(session: Session, signature: tuple, params: PredictParams) -> Snapshot:
    graph = load_graph(session)
    questions = load_questions(session, graph)
    attempts, max_id = load_attempts(session)
    snap = Snapshot(
        signature=signature,
        params=params,
        graph=graph,
        questions=questions,
        priors=_priors(session, graph),
        state=EngineState(),
        max_attempt_id=max_id,
    )
    _fold_into(snap, attempts, keep_moments=False)
    return snap


def snapshot(session: Session) -> Snapshot:
    """当前引擎状态（必要时起步知识点层 / 重算 / 增量推进）。"""
    with _LOCK:
        ensure_structure(session)
        settings = engine_settings.read(session)
        params = engine_settings.predict_params(settings)
        signature = (*structure_signature(session), tuple(sorted(vars(params).items())))
        key = str(session.get_bind().url)  # 每个数据库一份（测试里会换库）
        snap = _CACHE.get(key)
        if snap is None or snap.signature != signature:
            snap = _rebuild(session, signature, params)
            _CACHE[key] = snap
            return snap
        attempts, max_id = load_attempts(session, after_id=snap.max_attempt_id)
        if attempts:
            _fold_into(snap, attempts, keep_moments=True)
        snap.max_attempt_id = max_id
        return snap


def invalidate() -> None:
    with _LOCK:
        _CACHE.clear()


def mode(session: Session) -> str:
    return str(engine_settings.read(session).get("mode") or "shadow")


def moment_payload(snap: Snapshot, moment: Moment) -> dict[str, Any]:
    names = snap.graph.points

    def name(pid: str) -> str:
        return names[pid].name if pid in names else ""

    return {
        "question_id": moment.question_id,
        "rating": moment.rating,
        "evidence": moment.evidence,
        "predicted": round(moment.predicted, 3),
        "correct": moment.correct,
        "ripple": [{**r, "name": name(r["point_id"])} for r in moment.ripple],
        "milestones": [{**m, "name": name(m["point_id"])} for m in moment.milestones],
        "unlocked": [{"point_id": pid, "name": name(pid)} for pid in moment.unlocked],
        "depth_up": [{**d, "name": name(d["point_id"])} for d in moment.depth_up],
        "cured": [{**c, "name": name(c["point_id"])} for c in moment.cured],
        "diagnosis": (
            {
                **moment.diagnosis,
                "suspects": [{**s, "name": name(s["point_id"])} for s in moment.diagnosis.get("suspects", [])],
            }
            if moment.diagnosis
            else None
        ),
        "retired": moment.retired,
    }


def moments_for(session: Session, event_ids: list[str]) -> dict[str, dict[str, Any]]:
    """答后瞬间：event_id（question_attempt.event_id）→ 瞬间。"""
    if not event_ids:
        return {}
    with _LOCK:
        snap = snapshot(session)
        return {eid: moment_payload(snap, snap.moments[eid]) for eid in event_ids if eid in snap.moments}


def now_recall(snap: Snapshot, point_id: str, now: datetime) -> float | None:
    return snap.state.recall(point_id, as_utc(now))


__all__ = ["Snapshot", "invalidate", "mode", "moment_payload", "moments_for", "now_recall", "snapshot"]
