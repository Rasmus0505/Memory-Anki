"""给刷题流排顺序、打标签、算今日达标。"""

from __future__ import annotations

import hashlib
import threading
from collections import OrderedDict
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.modules.study_engine.adaptive.fold import study_day
from memory_anki.modules.study_engine.adaptive.selector import TAG_LABELS, Plan, Selector, skippable
from memory_anki.modules.study_engine.calendar import as_utc

from .engine import Snapshot, mode, snapshot

# 标签的白话解释（展开卡片第一行）；专业说法在前端科普卡里
TAG_HINTS = {
    "retest": "刚才错过的点，隔几题再考一次，确认真的会了",
    "probe": "上一题错了，但不确定是哪个点没懂——这题只考其中一个",
    "guess_check": "上次可能是蒙对的，换个问法再确认",
    "sweep": "顺带复习过的点，偶尔抽查一下是不是真的记住了",
    "golden": "这个点快忘了，现在复习一次记得最牢",
    "discriminate": "专门区分两个容易混的点",
    "new": "新知识点，前置的都已经掌握了",
    "deepen": "这个点记住了，试试更深一层的考法",
    "crit": "已经很熟的题，放松一下",
    "extra": "今天的目标已完成，这是额外练习",
    "review": "按记忆曲线该巩固了",
}

_PLAN_CACHE: OrderedDict[tuple, tuple[Plan, set[int]]] = OrderedDict()
_LOCK = threading.Lock()


# 排序不必每答一题就重算（一次约 1 秒）：每 REPLAN_EVERY 次作答或换题池才重排。
# 今日达标的“已完成”不走这份缓存，见 _goal。
REPLAN_EVERY = 15


def _key(snap: Snapshot, ids: list[int], day: str) -> tuple:
    digest = hashlib.sha1(",".join(map(str, sorted(ids))).encode()).hexdigest()
    return (id(snap), snap.state.answers // REPLAN_EVERY, digest, day)


def _plan(snap: Snapshot, ids: list[int], now: datetime) -> tuple[Plan, set[int]]:
    at = as_utc(now)
    key = _key(snap, ids, study_day(at))
    with _LOCK:
        hit = _PLAN_CACHE.get(key)
        if hit is not None:
            return hit
    candidates = [snap.questions[q] for q in ids if q in snap.questions]
    selector = Selector(snap.state, snap.graph, now=at)
    plan = selector.plan(candidates)
    hub_cut = selector.hub_cut
    skip = {
        q.id
        for q in candidates
        if skippable(
            snap.state,
            snap.graph,
            q,
            at,
            snap.state.predict(q, at, params=snap.params, priors=snap.priors),
            hub_cut=hub_cut,
        )
    }
    with _LOCK:
        _PLAN_CACHE[key] = (plan, skip)
        while len(_PLAN_CACHE) > 8:
            _PLAN_CACHE.popitem(last=False)
    return plan, skip


def order_pool(session: Session, question_ids: list[int], *, now: datetime, pinned: frozenset[int]) -> list[int] | None:
    """自适应模式下的出题顺序（影子模式返回 None，沿用旧顺序）。

    引擎看不懂的题（还没挂上知识点）排在引擎题后面，保持原有相对顺序；
    “此刻不必再出”的题拿掉（本轮已作答的除外）。
    """
    if mode(session) != "adaptive" or not question_ids:
        return None
    snap = snapshot(session)
    plan, skip = _plan(snap, question_ids, now)
    ordered = [p.question_id for p in plan.picks if p.question_id not in skip or p.question_id in pinned]
    seen = set(ordered)
    rest = [q for q in question_ids if q not in seen and (q not in skip or q in pinned)]
    return ordered + rest


def flagged_ids(session: Session) -> set[int]:
    """标错 / 质检没过的题：不管哪种模式都不再出（本轮已作答的除外）。"""
    from sqlalchemy import text

    from . import settings as engine_settings
    from .science import hidden_ids

    flagged = {
        int(r[0])
        for r in session.execute(
            text("SELECT question_id FROM question_meta WHERE check_status IN ('flagged', 'failed')")
        ).all()
    }
    return flagged | hidden_ids(session, enabled=bool(engine_settings.read(session).get("science_cards", True)))


_LAST_TOTAL: dict[tuple[int, str], int] = {}


def _goal(snap: Snapshot, plan: Plan | None, now: datetime) -> dict[str, Any]:
    day = study_day(as_utc(now))
    daily = snap.state.daily.get(day, {})
    answers = int(daily.get("answers", 0))
    done = len(snap.state.touched.get(day, ()))
    if plan is not None:
        _LAST_TOTAL[(id(snap), day)] = plan.goal_total  # 今日总目标（已完成 + 剩余，剩余受日常量封顶）
        while len(_LAST_TOTAL) > 16:
            _LAST_TOTAL.pop(next(iter(_LAST_TOTAL)))
    total = max(1, _LAST_TOTAL.get((id(snap), day), done))
    return {
        "total": total,
        "done": min(done, total),
        "reached": done >= total,
        "due_points": len(plan.due_points) if plan else None,
        "new_quota": plan.new_quota if plan else None,
        "answers": answers,
        "correct": int(daily.get("correct", 0)),
        "expected": round(float(daily.get("pred_sum", 0.0)), 1),
        "ripple": int(daily.get("ripple", 0)),
        "new": int(daily.get("new", 0)),
    }


def _hint(pick) -> str:
    if pick.tag == "retest" and int(pick.reason.get("stage") or 1) > 1:
        return "前几天错过的点，隔一段时间再考，确认真的记牢了"
    if pick.tag == "golden" and pick.reason.get("recall") is not None:
        return f"这个点大约还记得 {round(float(pick.reason['recall']) * 100)}%，现在复习一次记得最牢"
    return TAG_HINTS.get(pick.tag, TAG_HINTS["review"])


def flow_payload(session: Session, question_ids: list[int], *, now: datetime) -> dict[str, Any]:
    """刷题流打开 / 刷新时附带的引擎信息：模式、今日达标、每题的小标签（只在接管模式下给）。"""
    snap = snapshot(session)
    current_mode = mode(session)
    plan, _skip = _plan(snap, question_ids, now)
    tags: dict[str, dict[str, Any]] = {}
    if current_mode == "adaptive":
        names = snap.graph.points
        for pick in plan.picks:
            tags[str(pick.question_id)] = {
                "tag": pick.tag,
                "label": TAG_LABELS.get(pick.tag, TAG_LABELS["review"]),
                "hint": _hint(pick),
                "points": [names[p].name for p in pick.points if p in names][:3],
            }
    return {
        "mode": current_mode,
        "goal": _goal(snap, plan, now),
        "tags": tags,
        "covered": sum(1 for q in question_ids if q in snap.questions and snap.questions[q].coverage),
    }


def goal_now(session: Session, *, now: datetime) -> dict[str, Any] | None:
    """答题后的轻量达标进度（不重新排题）。"""
    snap = snapshot(session)
    if not any(key[0] == id(snap) for key in _LAST_TOTAL):
        return None
    return _goal(snap, None, now)


__all__ = ["TAG_HINTS", "flagged_ids", "flow_payload", "goal_now", "order_pool"]
