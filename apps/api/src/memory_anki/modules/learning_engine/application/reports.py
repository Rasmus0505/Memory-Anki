"""成长报告、引擎体检、宫殿关系网、历史回放（白皮书 第 6 / 8 章）。"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.adaptive import AdaptiveCache
from memory_anki.modules.study_engine.adaptive import metrics
from memory_anki.modules.study_engine.adaptive.fold import study_day
from memory_anki.modules.study_engine.adaptive.graph_check import check
from memory_anki.modules.study_engine.adaptive.replay import fit, run
from memory_anki.modules.study_engine.calendar import as_utc

from . import settings as engine_settings
from .engine import invalidate, snapshot
from .structure import load_attempts

ERROR_LABELS = {
    "memory_gap": "没记住",
    "confusion": "相近概念搞混",
    "misattribution": "张冠李戴",
    "relation_flip": "因果 / 先后颠倒",
    "qualifier_trap": "限定词陷阱",
    "misread": "审题失误",
    "reasoning_gap": "推理断了",
}
DEPTH_LABELS = ["没学", "认得", "会辨", "会用", "能迁移"]
REPLAY_KEY = "replay.latest"


def _cache_read(session: Session, key: str) -> dict[str, Any] | None:
    row = session.get(AdaptiveCache, key)
    if row is None:
        return None
    try:
        value = json.loads(row.payload_json or "{}")
    except (TypeError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def _cache_write(session: Session, key: str, payload: dict[str, Any]) -> None:
    row = session.get(AdaptiveCache, key)
    body = json.dumps(payload, ensure_ascii=False, default=str)
    if row is None:
        session.add(AdaptiveCache(key=key, payload_json=body, updated_at=utc_now_naive()))
    else:
        row.payload_json, row.updated_at = body, utc_now_naive()
    session.commit()


# —— 成长报告 ——


def growth(session: Session, *, now: datetime, days: int = 7) -> dict[str, Any]:
    snap = snapshot(session)
    state = snap.state
    at = as_utc(now)
    today = date.fromisoformat(study_day(at))
    window = [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    daily = []
    for day in window:
        d = state.daily.get(day, {})
        answers = int(d.get("answers", 0))
        daily.append(
            {
                "day": day,
                "answers": answers,
                "correct": int(d.get("correct", 0)),
                "expected": round(float(d.get("pred_sum", 0.0)), 1),
                "ripple": int(d.get("ripple", 0)),
                "new": int(d.get("new", 0)),
                "points": len(state.touched.get(day, ())),
                "avg_seconds": round(d["ms_sum"] / d["ms_n"] / 1000, 1) if d.get("ms_n") else None,
                "guess": int(d.get("guess", 0)),
            }
        )
    depth = [0] * 5
    stable = 0
    for pid, memory in state.memories.items():
        if pid not in snap.graph.points or not memory.learned:
            continue
        depth[max(0, min(4, memory.depth))] += 1
        if memory.stability_days >= 30:
            stable += 1
    names = snap.graph.points
    since = at - timedelta(days=days)
    cured = [
        {"name": names[g.point_id].name, "error_type": g.error_type, "label": ERROR_LABELS.get(g.error_type, g.error_type)}
        for g in state.genes.values()
        if g.cured_at is not None and as_utc(g.cured_at) >= since and g.point_id in names
    ]
    active_genes = sorted(
        (g for g in state.genes.values() if g.active and g.point_id in names), key=lambda g: -g.weight
    )[:6]
    total_answers = sum(d["answers"] for d in daily)
    total_correct = sum(d["correct"] for d in daily)
    total_expected = sum(d["expected"] for d in daily)
    return {
        "days": daily,
        "totals": {
            "answers": total_answers,
            "correct": total_correct,
            "expected": round(total_expected, 1),
            "ripple": sum(d["ripple"] for d in daily),
            "new": sum(d["new"] for d in daily),
            "study_days": sum(1 for d in daily if d["answers"]),
        },
        "depth": [{"level": i, "label": DEPTH_LABELS[i], "count": n} for i, n in enumerate(depth)],
        "stable_points": stable,
        "learned_points": sum(depth[1:]),
        "total_points": len(snap.graph.points),
        "cured": cured,
        "watch": [
            {
                "name": names[g.point_id].name,
                "error_type": g.error_type,
                "label": ERROR_LABELS.get(g.error_type, g.error_type),
                "weight": round(g.weight, 2),
            }
            for g in active_genes
        ],
        "ripple_total": state.ripple_credits,
    }


def weekly(session: Session, *, now: datetime, notes: list[dict[str, str]], week: str) -> dict[str, Any]:
    """首页周报提醒：本周 vs 上周的四种变化，各一个数。"""
    state = snapshot(session).state
    today = date.fromisoformat(study_day(as_utc(now)))

    def span(start: int, end: int) -> dict[str, float]:
        out: dict[str, float] = {}
        for i in range(start, end):
            for key, value in state.daily.get((today - timedelta(days=i)).isoformat(), {}).items():
                out[key] = out.get(key, 0.0) + value
        return out

    this, last = span(0, 7), span(7, 14)

    def rate(d: dict[str, float]) -> float | None:
        return round(d["correct"] / d["answers"], 3) if d.get("answers") else None

    def seconds(d: dict[str, float]) -> float | None:
        return round(d["ms_sum"] / d["ms_n"] / 1000, 1) if d.get("ms_n") else None

    return {
        "week": week,
        "answers": int(this.get("answers", 0)),
        "last_answers": int(last.get("answers", 0)),
        "accuracy": rate(this),
        "last_accuracy": rate(last),
        "milestones": int(this.get("milestone", 0)),
        "new_points": int(this.get("new", 0)),
        "cured": int(this.get("cured", 0)),
        "avg_seconds": seconds(this),
        "last_avg_seconds": seconds(last),
        "notes": notes,
    }


# —— 引擎体检 ——


def health(session: Session, *, now: datetime) -> dict[str, Any]:
    snap = snapshot(session)
    graph = snap.graph
    report = check(graph.points.keys(), graph.edges)
    covered = sum(1 for q in snap.questions.values() if q.coverage)
    at = as_utc(now)
    recent_days = {(date.fromisoformat(study_day(at)) - timedelta(days=i)).isoformat() for i in range(14)}
    pairs = []
    for day in sorted(recent_days):
        d = snap.state.daily.get(day)
        if d and d.get("answers"):
            pairs.append({"day": day, "expected": round(d.get("pred_sum", 0.0), 1), "correct": int(d.get("correct", 0)), "answers": int(d["answers"])})
    usage = session.execute(
        text("SELECT COALESCE(SUM(est_tokens), 0), COUNT(*) FROM adaptive_usage WHERE day = :d"),
        {"d": study_day(at)},
    ).first()
    jobs = session.execute(text("SELECT status, COUNT(*) FROM adaptive_job GROUP BY status")).all()
    flagged = session.execute(text("SELECT COUNT(*) FROM question_meta WHERE check_status = 'flagged'")).scalar() or 0
    settings = engine_settings.read(session)
    replay = _cache_read(session, REPLAY_KEY)
    return {
        "mode": settings["mode"],
        "can_take_over": bool(replay and replay.get("passed")),
        "graph": {
            "points": len(graph.points),
            "edges": sum(1 for e in report.accepted if e.kind != "contains"),
            "tree_edges": sum(1 for e in report.accepted if e.kind == "contains"),
            "orphan_ratio": round(report.orphan_ratio, 3),
            "edges_per_point": round(report.edges_per_point, 2),
            "fan_in_alerts": len(report.fan_in_alerts),
            "dropped": len(report.dropped),
        },
        "questions": {"total": len(snap.questions), "covered": covered, "flagged": int(flagged)},
        "calibration_recent": pairs,
        "replay": replay,
        "usage_today": {"tokens": int(usage[0] if usage else 0), "calls": int(usage[1] if usage else 0)},
        "jobs": {str(s): int(n) for s, n in jobs},
        "answers": snap.state.answers,
    }


def run_replay(session: Session, *, refit: bool) -> dict[str, Any]:
    """在全部历史作答上回放（可选先拟合参数）；结果存缓存，供体检页与接管开关使用。"""
    snap = snapshot(session)
    attempts, _ = load_attempts(session)
    params = snap.params
    if refit:
        params = fit(attempts, snap.questions, snap.graph, priors=snap.priors)
    report = run(attempts, snap.questions, snap.graph, params=params, priors=snap.priors)
    payload = {
        "ran_at": datetime.now(UTC).isoformat(),
        "attempts": report.attempts,
        "passed": report.passed,
        "gates": report.gates,
        "new": report.new_all,
        "old": report.old_all,
        "new_spaced": report.new_spaced,
        "old_spaced": report.old_spaced,
        "calibration": report.calibration,
        "params": engine_settings.params_dict(params),
    }
    _cache_write(session, REPLAY_KEY, payload)
    if refit:
        engine_settings.write(session, {"params": payload["params"]})
        invalidate()
    if not report.passed and engine_settings.read(session)["mode"] == "adaptive":
        engine_settings.write(session, {"mode": "shadow"})  # 门槛不再达标：自动退回影子模式
    return payload


def replay_report(session: Session) -> dict[str, Any] | None:
    return _cache_read(session, REPLAY_KEY)


# —— 宫殿关系网（导图着色 + 关系面板） ——


TARGET_RECALL = 0.9
RESCUE_FLOOR = 0.8


def point_status(memory: Any, recall: float | None) -> str:
    """地图颜色（白皮书 6.5）：灰雾 未学 / 初识 / 琥珀 黄金抢救期 / 红 已过期 / 常绿 稳固 / 鎏金 精通。"""
    if memory is None or not memory.learned or recall is None:
        return "fog"
    if recall < RESCUE_FLOOR:
        return "red"
    if recall < TARGET_RECALL:
        return "amber"
    if memory.depth >= 3 and memory.stability_days >= 90:
        return "gold"
    if memory.stability_days >= 21:
        return "green"
    return "fresh"


def palace_graph(session: Session, palace_id: int, *, now: datetime) -> dict[str, Any]:
    snap = snapshot(session)
    at = as_utc(now)
    rows = session.execute(
        text("SELECT id, name, kind, node_uids_json FROM knowledge_point WHERE palace_id = :p AND status = 'active'"),
        {"p": int(palace_id)},
    ).all()
    ids = {str(r.id) for r in rows}
    points = []
    for r in rows:
        memory = snap.state.memories.get(str(r.id))
        recall = snap.state.recall(str(r.id), at)
        genes = [
            ERROR_LABELS.get(g.error_type, g.error_type)
            for g in snap.state.genes.values()
            if g.point_id == str(r.id) and g.active
        ]
        try:
            nodes = json.loads(r.node_uids_json or "[]")
        except (TypeError, ValueError):
            nodes = []
        points.append(
            {
                "id": str(r.id),
                "name": str(r.name),
                "kind": str(r.kind),
                "node_uids": nodes if isinstance(nodes, list) else [],
                "recall": None if recall is None else round(recall, 3),
                "depth": memory.depth if memory else 0,
                "stability_days": round(memory.stability_days, 1) if memory and memory.learned else None,
                "suspicion": round(memory.suspicion, 2) if memory else 0.0,
                "genes": genes,
                "status": point_status(memory, recall),
            }
        )
    edges = [
        {"id": int(r.id), "src": str(r.src), "dst": str(r.dst), "kind": str(r.kind), "reason": str(r.reason or ""), "source": str(r.source)}
        for r in session.execute(
            text(
                """
                SELECT e.id, e.src, e.dst, e.kind, e.reason, e.source FROM point_edge e
                WHERE e.status = 'active' AND e.kind != 'contains'
                  AND (e.src IN (SELECT id FROM knowledge_point WHERE palace_id = :p AND status = 'active')
                    OR e.dst IN (SELECT id FROM knowledge_point WHERE palace_id = :p AND status = 'active'))
                """
            ),
            {"p": int(palace_id)},
        ).all()
    ]
    outside = {pid for e in edges for pid in (e["src"], e["dst"]) if pid not in ids}
    return {
        "palace_id": int(palace_id),
        "points": points,
        "edges": edges,
        "external": [
            {"id": pid, "name": snap.graph.points[pid].name, "palace_id": snap.graph.points[pid].palace_id}
            for pid in sorted(outside)
            if pid in snap.graph.points
        ],
    }


def palace_overview(session: Session) -> list[dict[str, Any]]:
    """每座宫殿的结构概况：知识点数（AI 划的 / 起步的）、关系数、题目挂点情况。引擎页的“结构”列表用。"""
    rows = session.execute(
        text(
            """
            SELECT p.id, p.title,
              (SELECT COUNT(*) FROM knowledge_point k WHERE k.palace_id = p.id AND k.status = 'active') AS points,
              (SELECT COUNT(*) FROM knowledge_point k WHERE k.palace_id = p.id AND k.status = 'active' AND k.source = 'ai') AS ai_points,
              (SELECT COUNT(*) FROM point_edge e JOIN knowledge_point k ON k.id = e.src
                 WHERE k.palace_id = p.id AND e.status = 'active' AND e.kind != 'contains') AS edges,
              (SELECT COUNT(*) FROM palace_quiz_questions q WHERE q.palace_id = p.id AND q.deleted_at IS NULL) AS questions,
              (SELECT COUNT(DISTINCT qp.question_id) FROM question_point qp JOIN palace_quiz_questions q ON q.id = qp.question_id
                 WHERE q.palace_id = p.id AND q.deleted_at IS NULL AND qp.source = 'ai') AS ai_tagged
            FROM palaces p WHERE p.deleted_at IS NULL AND p.archived = 0
            ORDER BY p.group_id, p.group_sort_order, p.id
            """
        )
    ).all()
    return [
        {
            "palace_id": int(r.id),
            "title": str(r.title or ""),
            "points": int(r.points),
            "ai_points": int(r.ai_points),
            "edges": int(r.edges),
            "questions": int(r.questions),
            "ai_tagged": int(r.ai_tagged),
        }
        for r in rows
        if r.questions or r.points
    ]


def calibration_summary(pairs: list[tuple[float, bool]]) -> dict[str, Any]:
    return metrics.summary(pairs)


__all__ = ["ERROR_LABELS", "growth", "health", "palace_graph", "palace_overview", "replay_report", "run_replay"]
