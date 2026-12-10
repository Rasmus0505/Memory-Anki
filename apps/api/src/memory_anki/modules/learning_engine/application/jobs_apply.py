"""每类 AI 任务：组提示词 → 调模型 → 校验 → 落库。校验不过的部分丢弃，不污染现有结构。"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.adaptive import (
    AdaptiveJob,
    KnowledgePoint,
    PointEdge,
    QuestionMeta,
    QuestionPoint,
)
from memory_anki.modules.content.public.queries import build_tree_from_editor_doc
from memory_anki.modules.study_engine.adaptive.graph_check import check
from memory_anki.modules.study_engine.adaptive.model import (
    EDGE_KINDS,
    ERROR_TYPES,
    POINT_KINDS,
    Edge,
    normalize_coverage,
)
from memory_anki.modules.study_engine.adaptive.selector import Selector

from . import prompts
from .engine import snapshot
from .jobs import call_ai
from .reports import ERROR_LABELS
from .structure import _plain

TAG_BATCH = 25
GENERATE_TARGETS = 5
AI_SOURCE_KIND = "external_ai_remediation"


def _palace(session: Session, palace_id: int) -> tuple[str, list[tuple[str, int, str]], dict[str, str]]:
    row = session.execute(
        text("SELECT title, editor_doc FROM palaces WHERE id = :p AND deleted_at IS NULL"), {"p": palace_id}
    ).first()
    if row is None:
        raise LookupError("宫殿不存在")
    root, nodes = build_tree_from_editor_doc(row.editor_doc)
    ordered: list[tuple[str, int, str]] = []
    stack = [(root, 0)] if root else []
    seen: set[str] = set()
    while stack:
        uid, depth = stack.pop()
        if uid in seen or uid not in nodes:
            continue
        seen.add(uid)
        label = _plain(nodes[uid].get("text") or "")
        if label:
            ordered.append((str(uid), depth, label[:300]))
        for child in reversed(nodes[uid].get("children") or []):
            stack.append((str(child), depth + 1))
    parents = {str(uid): str(n.get("parent_uid")) for uid, n in nodes.items() if n.get("parent_uid")}
    return str(row.title or ""), ordered, parents


def _material(nodes: list[tuple[str, int, str]]) -> str:
    return "\n".join(f"{'  ' * d}- {label}" for _uid, d, label in nodes)[:60_000]


def _point_id(palace_id: int, uids: list[str]) -> str:
    raw = f"{palace_id}:{','.join(sorted(uids))}"
    return "kp_" + hashlib.sha1(raw.encode()).hexdigest()[:20]


def _palace_points(session: Session, palace_id: int) -> list[Any]:
    return session.execute(
        text(
            "SELECT id, name, node_uids_json FROM knowledge_point "
            "WHERE palace_id = :p AND status = 'active' ORDER BY sort_order, id"
        ),
        {"p": palace_id},
    ).all()


# —— 划知识点 ——


def apply_points(session: Session, job: AdaptiveJob, scope: dict[str, Any]) -> dict[str, Any]:
    palace_id = int(scope["palace_id"])
    title, nodes, parents = _palace(session, palace_id)
    if not nodes:
        return {"points": 0, "stop_chain": True}
    outline, index = prompts.outline(nodes)
    reply = call_ai(session, kind="points", prompt=prompts.points_prompt(title, outline), label=title)
    raw = prompts.parse_json(reply).get("points")
    if not isinstance(raw, list) or not raw:
        raise ValueError("模型没有给出知识点")
    claimed: set[str] = set()
    fresh: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        uids = [index[k] for k in item.get("nodes") or [] if k in index and index[k] not in claimed]
        name = str(item.get("name") or "").strip()[:200]
        if not uids or not name:
            continue
        claimed.update(uids)
        kind = str(item.get("kind") or "concept")
        behaviors = [str(b)[:80] for b in item.get("behaviors") or [] if str(b).strip()][:3]
        fresh.append({"name": name, "kind": kind if kind in POINT_KINDS else "concept", "uids": uids, "behaviors": behaviors})
    covered = len(claimed) / max(1, len(nodes))
    if len(fresh) < 2 or covered < 0.5:
        raise ValueError(f"划分结果不完整（只覆盖了 {round(covered * 100)}% 的节点），已放弃，不改动现有结构")
    now = utc_now_naive()
    old_ids = [str(r.id) for r in _palace_points(session, palace_id)]
    if old_ids:
        marks = ",".join(f"'{i}'" for i in old_ids)
        session.execute(text(f"UPDATE knowledge_point SET status = 'retired', updated_at = :n WHERE id IN ({marks})"), {"n": now})
        session.execute(text(f"UPDATE point_edge SET status = 'retired' WHERE src IN ({marks}) OR dst IN ({marks})"))
    node_to_point: dict[str, str] = {}
    for order, p in enumerate(fresh):
        pid = _point_id(palace_id, p["uids"])
        existing = session.get(KnowledgePoint, pid)
        values = dict(
            palace_id=palace_id,
            name=p["name"],
            kind=p["kind"],
            behaviors_json=json.dumps(p["behaviors"], ensure_ascii=False),
            node_uids_json=json.dumps(p["uids"], ensure_ascii=False),
            source="ai",
            status="active",
            sort_order=order,
            updated_at=now,
        )
        if existing is None:
            session.add(KnowledgePoint(id=pid, created_at=now, **values))
        else:
            for key, value in values.items():
                setattr(existing, key, value)
        for uid in p["uids"]:
            node_to_point[uid] = pid
    session.flush()
    remapped = _remap_coverage(session, palace_id, node_to_point, parents)
    session.commit()
    return {"points": len(fresh), "coverage_nodes": round(covered, 3), "questions_remapped": remapped}


def _remap_coverage(session: Session, palace_id: int, node_to_point: dict[str, str], parents: dict[str, str]) -> int:
    """题目的节点绑定 → 新知识点（节点不在任何点里就往上找最近的祖先）。AI 精标过的覆盖不动。"""
    rows = session.execute(
        text(
            """
            SELECT b.question_id, b.node_uid, b.confidence FROM palace_quiz_question_node_bindings b
            JOIN palace_quiz_questions q ON q.id = b.question_id
            WHERE q.palace_id = :p AND q.deleted_at IS NULL AND b.palace_id = q.palace_id
            """
        ),
        {"p": palace_id},
    ).all()
    raw: dict[int, list[tuple[str, float]]] = {}
    for qid, node, confidence in rows:
        current, hops = str(node), 0
        while current and current not in node_to_point and hops < 50:
            current, hops = parents.get(current, ""), hops + 1
        if current in node_to_point:
            raw.setdefault(int(qid), []).append((node_to_point[current], float(confidence or 0.8)))
    ai_tagged = {
        int(r[0])
        for r in session.execute(text("SELECT DISTINCT question_id FROM question_point WHERE source = 'ai'")).all()
    }
    count = 0
    for qid, pairs in raw.items():
        if qid in ai_tagged:
            continue
        session.execute(text("DELETE FROM question_point WHERE question_id = :q"), {"q": qid})
        for c in normalize_coverage(pairs):
            session.add(QuestionPoint(question_id=qid, point_id=c.point_id, weight=c.weight,
                                      role="primary" if c.primary else "secondary", source="tree"))
        count += 1
    return count


# —— 挖关系 ——


def apply_edges(session: Session, job: AdaptiveJob, scope: dict[str, Any]) -> dict[str, Any]:
    palace_id = int(scope["palace_id"])
    title = str(session.execute(text("SELECT title FROM palaces WHERE id = :p"), {"p": palace_id}).scalar() or "")
    own = [{"id": str(r.id), "name": str(r.name)} for r in _palace_points(session, palace_id)][:150]
    if len(own) < 2:
        return {"edges": 0}
    neighbors = [
        {"id": str(r.id), "name": str(r.name), "palace": str(r.title)}
        for r in session.execute(
            text(
                """
                SELECT k.id, k.name, p.title FROM knowledge_point k JOIN palaces p ON p.id = k.palace_id
                WHERE k.status = 'active' AND k.palace_id != :p AND p.deleted_at IS NULL
                  AND p.group_id IS (SELECT group_id FROM palaces WHERE id = :p)
                ORDER BY k.palace_id, k.sort_order LIMIT 120
                """
            ),
            {"p": palace_id},
        ).all()
    ]
    reply = call_ai(session, kind="edges", prompt=prompts.edges_prompt(title, own, neighbors), label=title)
    raw = prompts.parse_json(reply).get("edges")
    if not isinstance(raw, list):
        raise ValueError("模型没有给出关系")
    ref = {f"p{i}": p["id"] for i, p in enumerate(own, start=1)}
    ref.update({f"x{i}": p["id"] for i, p in enumerate(neighbors, start=1)})
    proposed: list[tuple[Edge, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        src, dst, kind = ref.get(str(item.get("src"))), ref.get(str(item.get("dst"))), str(item.get("kind") or "")
        if src and dst and kind in EDGE_KINDS and kind != "contains":
            proposed.append((Edge(src, dst, kind), str(item.get("reason") or "")[:60]))
    snap = snapshot(session)
    existing = list(snap.graph.edges)
    report = check(snap.graph.points.keys(), [*existing, *(e for e, _ in proposed)])
    accepted = {(e.src, e.dst, e.kind) for e in report.accepted}
    known = {(e.src, e.dst, e.kind) for e in existing}
    reasons = {(e.src, e.dst, e.kind): r for e, r in proposed}
    now = utc_now_naive()
    added = 0
    for e in report.accepted:
        key = (e.src, e.dst, e.kind)
        if key in known:
            continue
        reason = reasons.get(key) or reasons.get((e.dst, e.src, e.kind)) or ""
        if e.kind == "prereq_soft" and key not in reasons:
            reason = (reasons.get((e.src, e.dst, "prereq_hard")) or "") + "（成环，已降为软前置）"
        session.merge(PointEdge(src=e.src, dst=e.dst, kind=e.kind, reason=reason, source="ai", status="active", created_at=now))
        added += 1
    session.commit()
    dropped = sum(1 for e, _ in proposed if (e.src, e.dst, e.kind) not in accepted)
    return {"edges": added, "dropped": dropped, "orphan_ratio": round(report.orphan_ratio, 3)}


# —— 标考点 / 层级 / 错因 ——


def _questions(session: Session, where: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    rows = session.execute(
        text(f"SELECT id, stem, options_json, answer_payload_json FROM palace_quiz_questions WHERE deleted_at IS NULL AND {where}"),
        params,
    ).all()
    result = []
    for r in rows:
        try:
            options = json.loads(r.options_json or "[]")
            answer = json.loads(r.answer_payload_json or "{}")
        except (TypeError, ValueError):
            options, answer = [], {}
        correct = answer.get("correct_option_id") or ",".join(answer.get("correct_option_ids") or [])
        result.append({"id": int(r.id), "stem": _plain(r.stem or "")[:600], "options": options, "answer": correct})
    return result


def apply_tag(session: Session, job: AdaptiveJob, scope: dict[str, Any]) -> dict[str, Any]:
    palace_id = int(scope["palace_id"])
    points = [{"id": str(r.id), "name": str(r.name)} for r in _palace_points(session, palace_id)]
    if not points:
        return {"tagged": 0}
    ids = scope.get("question_ids")
    if ids:
        questions = _questions(session, f"id IN ({','.join(str(int(i)) for i in ids)})", {})
    else:
        questions = _questions(session, "palace_id = :p", {"p": palace_id})
    ref = {f"p{i}": p["id"] for i, p in enumerate(points, start=1)}
    tagged = 0
    for start in range(0, len(questions), TAG_BATCH):
        batch = questions[start : start + TAG_BATCH]
        reply = call_ai(session, kind="tag", prompt=prompts.tag_prompt(points, batch), label=f"标注 {start + 1}–{start + len(batch)}")
        for item in prompts.parse_json(reply).get("questions") or []:
            if not isinstance(item, dict):
                continue
            try:
                q = batch[int(str(item.get("q", "q0"))[1:]) - 1]
            except (ValueError, IndexError):
                continue
            pairs = [(ref[str(c.get("p"))], float(c.get("w") or 0)) for c in item.get("points") or []
                     if isinstance(c, dict) and str(c.get("p")) in ref]
            coverage = normalize_coverage(pairs)
            if not coverage:
                continue
            session.execute(text("DELETE FROM question_point WHERE question_id = :q"), {"q": q["id"]})
            for c in coverage:
                session.add(QuestionPoint(question_id=q["id"], point_id=c.point_id, weight=c.weight,
                                          role="primary" if c.primary else "secondary", source="ai"))
            option_ids = {str(o.get("id")) for o in q["options"] if isinstance(o, dict)}
            traps = {str(k): str(v) for k, v in (item.get("traps") or {}).items()
                     if str(k) in option_ids and str(v) in ERROR_TYPES}
            ladder = item.get("ladder")
            _upsert_meta(session, q["id"], ladder=int(ladder) if str(ladder) in ("1", "2", "3", "4") else None,
                         traps=traps)
            tagged += 1
        session.commit()
    return {"tagged": tagged, "questions": len(questions)}


def _upsert_meta(session: Session, question_id: int, **values: Any) -> QuestionMeta:
    meta = session.get(QuestionMeta, question_id)
    if meta is None:
        meta = QuestionMeta(question_id=question_id, created_at=utc_now_naive())
        session.add(meta)
    if values.get("ladder") is not None:
        meta.ladder = values["ladder"]
    if values.get("traps") is not None:
        meta.distractor_errors_json = json.dumps(values["traps"], ensure_ascii=False)
    for key in ("origin", "job_id", "check_status", "check_note", "evidence_json"):
        if key in values:
            setattr(meta, key, values[key])
    return meta


# —— 出题 + 质检 ——


def _targets(session: Session, palace_id: int) -> list[dict[str, Any]]:
    """最值得出新题的点：记忆跌破目标 / 有活跃错因 / 该升层级了，且现有题不够用。"""
    snap = snapshot(session)
    now = datetime.now(UTC)
    selector = Selector(snap.state, snap.graph, now=now)
    per_point: dict[str, int] = {}
    for q in snap.questions.values():
        for c in q.coverage:
            if c.primary:
                per_point[c.point_id] = per_point.get(c.point_id, 0) + 1
    scored = []
    for pid, p in snap.graph.points.items():
        if p.palace_id != palace_id:
            continue
        memory = snap.state.memories.get(pid)
        genes = [g for g in snap.state.genes.values() if g.point_id == pid and g.active]
        r = selector.recall(pid)
        score = (2.0 if genes else 0.0) + (1.0 if r is not None and r < selector.target(pid) else 0.0)
        score += 1.0 if per_point.get(pid, 0) <= 1 else 0.0
        if score <= 0:
            continue
        depth = memory.depth if memory else 0
        top = max(genes, key=lambda g: g.weight) if genes else None
        scored.append((score, {
            "id": pid,
            "name": p.name,
            "ladder": min(4, max(1, depth + 1)),
            "error": top.error_type if top else None,
            "error_label": ERROR_LABELS.get(top.error_type) if top else None,
        }))
    scored.sort(key=lambda item: -item[0])
    return [t for _s, t in scored[:GENERATE_TARGETS]]


def apply_generate(session: Session, job: AdaptiveJob, scope: dict[str, Any]) -> dict[str, Any]:
    from memory_anki.modules.quiz.api import create_question

    palace_id = int(scope["palace_id"])
    title, nodes, _parents = _palace(session, palace_id)
    targets = _targets(session, palace_id)
    if not targets:
        return {"created": 0, "stop_chain": True, "note": "这座宫殿暂时没有需要补题的点"}
    count = min(8, max(len(targets), int(scope.get("count") or len(targets))))
    reply = call_ai(session, kind="generate", prompt=prompts.generate_prompt(title, _material(nodes), targets, count), label=title)
    raw = prompts.parse_json(reply).get("questions")
    if not isinstance(raw, list):
        raise ValueError("模型没有给出题目")
    node_of = {
        str(r.id): json.loads(r.node_uids_json or "[]") for r in _palace_points(session, palace_id)
    }
    created: list[int] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        try:
            target = targets[int(str(item.get("p", "p0"))[1:]) - 1]
        except (ValueError, IndexError):
            continue
        options = [str(o).strip() for o in item.get("options") or [] if str(o).strip()]
        answer = str(item.get("answer") or "").strip().upper()[:1]
        if len(options) != 4 or answer not in "ABCD" or not str(item.get("stem") or "").strip():
            continue
        try:
            question = create_question(session, palace_id, {
                "question_type": "multiple_choice",
                "stem": str(item["stem"]).strip(),
                "options": [{"id": "ABCD"[i], "text": t} for i, t in enumerate(options)],
                "correct_option_id": answer,
                "analysis": "\n".join(x for x in (str(item.get("trap") or ""), str(item.get("exp") or "")) if x),
                "source_meta": {"source_kind": AI_SOURCE_KIND, "generation_mode": "learning_engine"},
                "node_uids": node_of.get(target["id"], [])[:3],
            }, commit=False)
        except Exception:  # noqa: BLE001 — 单题不合规就跳过
            continue
        qid = int(question["id"])
        traps = {str(k): str(v) for k, v in (item.get("traps") or {}).items() if str(k) in "ABCD" and str(v) in ERROR_TYPES}
        ladder = item.get("ladder")
        _upsert_meta(session, qid, ladder=int(ladder) if str(ladder) in ("1", "2", "3", "4") else target["ladder"],
                     traps=traps, origin="ai_gene" if target.get("error") else "ai_variant", job_id=job.job_id,
                     check_status="unchecked",
                     evidence_json=json.dumps([str(item.get("evidence") or "")[:80]], ensure_ascii=False))
        session.merge(QuestionPoint(question_id=qid, point_id=target["id"], weight=1.0, role="primary", source="ai"))
        created.append(qid)
    session.commit()
    if not created:
        raise ValueError("模型给出的题都不合格式，已全部丢弃")
    return {"created": len(created), "question_ids": created}


def apply_check(session: Session, job: AdaptiveJob, scope: dict[str, Any]) -> dict[str, Any]:
    from memory_anki.modules.quiz.api import delete_question

    palace_id = int(scope["palace_id"])
    ids = [int(i) for i in scope.get("question_ids") or []]
    if not ids:
        return {"passed": 0, "failed": 0}
    _title, nodes, _ = _palace(session, palace_id)
    questions = _questions(session, f"id IN ({','.join(str(i) for i in ids)})", {})
    reply = call_ai(session, kind="check", prompt=prompts.check_prompt(_material(nodes), questions), label="质检")
    verdicts = {}
    for item in prompts.parse_json(reply).get("results") or []:
        if isinstance(item, dict):
            try:
                verdicts[int(str(item.get("q", "q0"))[1:]) - 1] = (bool(item.get("pass")), str(item.get("note") or "")[:200])
            except ValueError:
                continue
    passed = failed = 0
    for i, q in enumerate(questions):
        ok, note = verdicts.get(i, (False, "质检没有给出结论"))
        _upsert_meta(session, q["id"], check_status="passed" if ok else "failed", check_note=note)
        if ok:
            passed += 1
        else:
            failed += 1
            delete_question(session, q["id"])  # 进回收站，可恢复
    session.commit()
    return {"passed": passed, "failed": failed}


APPLIERS = {
    "points": apply_points,
    "edges": apply_edges,
    "tag": apply_tag,
    "generate": apply_generate,
    "check": apply_check,
}

__all__ = ["APPLIERS"]
