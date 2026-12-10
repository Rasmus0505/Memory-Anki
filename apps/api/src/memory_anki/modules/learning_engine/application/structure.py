"""知识点层的读写：起步层（bootstrap）、增量挂题、把数据库读成纯计算核心要的输入。"""

from __future__ import annotations

import json
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.adaptive import KnowledgePoint, PointEdge, QuestionPoint
from memory_anki.modules.content.public.queries import build_tree_from_editor_doc
from memory_anki.modules.mindmap_document.document import plain_editor_text
from memory_anki.modules.study_engine.adaptive.bootstrap import Binding, bootstrap, point_id_for
from memory_anki.modules.study_engine.adaptive.model import (
    Attempt,
    Edge,
    Graph,
    PointInfo,
    QuestionInfo,
    normalize_coverage,
)


def _plain(raw: str) -> str:
    raw = str(raw or "")
    if "<" not in raw and "&" not in raw:
        return " ".join(raw.split())
    return " ".join(plain_editor_text(raw, fallback="").split())


def _json(raw: Any, default: Any) -> Any:
    try:
        value = json.loads(raw or "")
    except (TypeError, ValueError):
        return default
    return value if isinstance(value, type(default)) else default


def load_trees(session: Session, palace_ids: Iterable[int] | None = None) -> tuple[dict, dict]:
    """返回 (宫殿 → 节点文字, 宫殿 → 节点父亲)。"""
    sql = "SELECT id, editor_doc FROM palaces WHERE deleted_at IS NULL"
    ids = sorted({int(p) for p in palace_ids or ()})
    if palace_ids is not None:
        if not ids:
            return {}, {}
        sql += f" AND id IN ({','.join(str(i) for i in ids)})"
    texts: dict[int, dict[str, str]] = {}
    parents: dict[int, dict[str, str]] = {}
    for pid, doc in session.execute(text(sql)).all():
        _root, nodes = build_tree_from_editor_doc(doc)
        texts[int(pid)] = {str(uid): _plain(node.get("text") or "") for uid, node in nodes.items()}
        parents[int(pid)] = {
            str(uid): str(node.get("parent_uid")) for uid, node in nodes.items() if node.get("parent_uid")
        }
    return texts, parents


def unit_of_nodes(session: Session) -> dict[int, dict[str, str]]:
    result: dict[int, dict[str, str]] = {}
    for uid, pid, nodes_json in session.execute(
        text("SELECT id, palace_id, node_uids_json FROM review_unit_states")
    ).all():
        mapping = result.setdefault(int(pid), {})
        for node in _json(nodes_json, []):
            mapping.setdefault(str(node), str(uid))
    return result


def _bindings(session: Session, question_ids: Iterable[int] | None = None) -> list[Binding]:
    sql = """
        SELECT b.question_id, b.palace_id, b.node_uid, b.confidence
        FROM palace_quiz_question_node_bindings b
        JOIN palace_quiz_questions q ON q.id = b.question_id
        WHERE q.deleted_at IS NULL AND b.palace_id = q.palace_id
    """
    ids = sorted({int(q) for q in question_ids or ()})
    if question_ids is not None:
        if not ids:
            return []
        sql += f" AND b.question_id IN ({','.join(str(i) for i in ids)})"
    return [Binding(int(q), int(p), str(n), c) for q, p, n, c in session.execute(text(sql)).all() if n]


def ensure_structure(session: Session) -> dict[str, int]:
    """没有知识点层就从现有题-节点绑定起步；有的话只给新题挂点。幂等，可反复调用。"""
    has_points = session.execute(text("SELECT 1 FROM knowledge_point LIMIT 1")).first() is not None
    if not has_points:
        return _full_bootstrap(session)
    missing = [
        int(r[0])
        for r in session.execute(
            text(
                """
                SELECT DISTINCT b.question_id FROM palace_quiz_question_node_bindings b
                JOIN palace_quiz_questions q ON q.id = b.question_id
                WHERE q.deleted_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM question_point qp WHERE qp.question_id = b.question_id)
                """
            )
        ).all()
    ]
    return _attach_questions(session, missing) if missing else {"points": 0, "questions": 0, "edges": 0}


def _full_bootstrap(session: Session) -> dict[str, int]:
    binds = _bindings(session)
    texts, parents = load_trees(session, {b.palace_id for b in binds})
    points, coverage, edges = bootstrap(binds, node_text=texts, parents=parents, unit_of_node=unit_of_nodes(session))
    now = utc_now_naive()
    node_of = {point_id_for(b.palace_id, b.node_uid): b.node_uid for b in binds}
    for order, p in enumerate(points):
        node_uid = node_of.get(p.id, "")
        session.add(
            KnowledgePoint(
                id=p.id,
                palace_id=p.palace_id,
                unit_id=p.unit_id,
                name=p.name,
                kind="concept",
                node_uids_json=json.dumps([node_uid], ensure_ascii=False),
                source="bootstrap",
                sort_order=order,
                created_at=now,
                updated_at=now,
            )
        )
    for qid, raw in coverage.items():
        for c in normalize_coverage(raw):
            session.add(
                QuestionPoint(
                    question_id=qid,
                    point_id=c.point_id,
                    weight=c.weight,
                    role="primary" if c.primary else "secondary",
                    source="bootstrap",
                )
            )
    for e in edges:
        session.add(PointEdge(src=e.src, dst=e.dst, kind=e.kind, reason="导图层级", source="tree", created_at=now))
    session.commit()
    return {"points": len(points), "questions": len(coverage), "edges": len(edges)}


def _attach_questions(session: Session, question_ids: list[int]) -> dict[str, int]:
    """新题：绑定节点 → 包含该节点的知识点；没有就为该节点新建一个起步知识点。"""
    binds = _bindings(session, question_ids)
    if not binds:
        return {"points": 0, "questions": 0, "edges": 0}
    palace_ids = {b.palace_id for b in binds}
    node_to_point: dict[tuple[int, str], str] = {}
    for pid, palace, nodes_json in session.execute(
        text(
            "SELECT id, palace_id, node_uids_json FROM knowledge_point WHERE status = 'active' AND palace_id IN ("
            + ",".join(str(p) for p in palace_ids)
            + ")"
        )
    ).all():
        for node in _json(nodes_json, []):
            node_to_point.setdefault((int(palace), str(node)), str(pid))
    texts, parents = load_trees(session, palace_ids)
    units = unit_of_nodes(session)
    now = utc_now_naive()
    created = 0
    raw: dict[int, list[tuple[str, float]]] = {}
    for b in binds:
        key = (b.palace_id, b.node_uid)
        pid = node_to_point.get(key)
        if pid is None:
            # 先找最近的已有知识点祖先（AI 划过点的宫殿）；没有再新建起步点
            current, seen = parents.get(b.palace_id, {}).get(b.node_uid), set()
            while current and current not in seen and pid is None:
                seen.add(current)
                pid = node_to_point.get((b.palace_id, current))
                current = parents.get(b.palace_id, {}).get(current)
        if pid is None:
            if b.node_uid not in texts.get(b.palace_id, {}):
                continue
            pid = point_id_for(b.palace_id, b.node_uid)
            if session.get(KnowledgePoint, pid) is None:
                session.add(
                    KnowledgePoint(
                        id=pid,
                        palace_id=b.palace_id,
                        unit_id=units.get(b.palace_id, {}).get(b.node_uid),
                        name=(texts[b.palace_id][b.node_uid] or "（无标题节点）")[:200],
                        node_uids_json=json.dumps([b.node_uid], ensure_ascii=False),
                        source="bootstrap",
                        created_at=now,
                        updated_at=now,
                    )
                )
                created += 1
            node_to_point[key] = pid
        raw.setdefault(b.question_id, []).append((pid, float(b.confidence or 0.8)))
    for qid, pairs in raw.items():
        for c in normalize_coverage(pairs):
            session.merge(
                QuestionPoint(
                    question_id=qid,
                    point_id=c.point_id,
                    weight=c.weight,
                    role="primary" if c.primary else "secondary",
                    source="bootstrap",
                )
            )
    session.commit()
    return {"points": created, "questions": len(raw), "edges": 0}


def structure_signature(session: Session) -> tuple:
    row = session.execute(
        text(
            """
            SELECT
              (SELECT COUNT(*) FROM knowledge_point WHERE status = 'active'),
              (SELECT MAX(updated_at) FROM knowledge_point),
              (SELECT COUNT(*) FROM point_edge WHERE status = 'active'),
              (SELECT MAX(id) FROM point_edge),
              (SELECT COUNT(*) FROM question_point),
              (SELECT COUNT(*) FROM question_meta),
              (SELECT MAX(seq) FROM study_round_event WHERE kind = 'answer_undone')
            """
        )
    ).first()
    return tuple(row) if row else ()


def load_graph(session: Session) -> Graph:
    points = [
        PointInfo(id=str(r.id), palace_id=int(r.palace_id), unit_id=r.unit_id, name=str(r.name or ""), kind=str(r.kind))
        for r in session.execute(
            text("SELECT id, palace_id, unit_id, name, kind FROM knowledge_point WHERE status = 'active'")
        ).all()
    ]
    edges = [
        Edge(str(r.src), str(r.dst), str(r.kind))
        for r in session.execute(text("SELECT src, dst, kind FROM point_edge WHERE status = 'active'")).all()
    ]
    return Graph(points, edges)


def load_questions(session: Session, graph: Graph) -> dict[int, QuestionInfo]:
    coverage: dict[int, list[tuple[str, float]]] = {}
    roles: dict[int, dict[str, str]] = {}
    for qid, pid, weight, role in session.execute(
        text("SELECT question_id, point_id, weight, role FROM question_point")
    ).all():
        if str(pid) in graph.points:
            coverage.setdefault(int(qid), []).append((str(pid), float(weight)))
            roles.setdefault(int(qid), {})[str(pid)] = str(role)
    meta = {
        int(r.question_id): r
        for r in session.execute(
            text("SELECT question_id, ladder, distractor_errors_json, check_status, origin FROM question_meta")
        ).all()
    }
    result: dict[int, QuestionInfo] = {}
    for qid, palace_id, qtype, options_json in session.execute(
        text("SELECT id, palace_id, question_type, options_json FROM palace_quiz_questions WHERE deleted_at IS NULL")
    ).all():
        qid = int(qid)
        m = meta.get(qid)
        if m is not None and m.check_status in ("failed", "flagged"):
            continue
        cov = normalize_coverage(coverage.get(qid, []))
        first = next((c.point_id for c in cov if c.primary), None)
        result[qid] = QuestionInfo(
            id=qid,
            palace_id=int(palace_id or 0),
            coverage=cov,
            subjective=str(qtype) == "short_answer",
            option_count=max(2, len(_json(options_json, []))) if str(qtype) == "multiple_choice" else 4,
            ladder=int(m.ladder) if m is not None and m.ladder else None,
            distractors=_json(m.distractor_errors_json, {}) if m is not None else {},
            origin=str(m.origin) if m is not None else "bank",
            unit_id=graph.points[first].unit_id if first else None,
        )
    return result


def _as_utc(raw: Any) -> datetime | None:
    if isinstance(raw, datetime):
        value = raw
    else:
        try:
            value = datetime.fromisoformat(str(raw))
        except (TypeError, ValueError):
            return None
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _chosen(state: dict) -> tuple[str, ...]:
    ids = state.get("selected_option_ids", state.get("selectedOptionIds"))
    if isinstance(ids, list):
        return tuple(str(i) for i in ids)
    one = state.get("selected_option_id") or state.get("selectedOptionId")
    return (str(one),) if one else ()


def load_attempts(session: Session, *, after_id: int = 0) -> tuple[list[Attempt], int]:
    """返回 (作答, 最大行号)。被撤销的作答（同轮同题之后有 answer_undone）不算。"""
    undo: dict[tuple[str, int], list[datetime]] = {}
    for round_id, payload, created in session.execute(
        text("SELECT round_id, payload_json, created_at FROM study_round_event WHERE kind = 'answer_undone'")
    ).all():
        qid = _json(payload, {}).get("question_id")
        when = _as_utc(created)
        if qid and when:
            undo.setdefault((str(round_id), int(qid)), []).append(when)
    rows = session.execute(
        text(
            """
            SELECT id, event_id, question_id, round_id, correct, answer_json, duration_ms, answered_at
            FROM question_attempt WHERE question_id IS NOT NULL AND id > :after ORDER BY answered_at, id
            """
        ),
        {"after": int(after_id)},
    ).all()
    max_id = int(after_id)
    attempts: list[Attempt] = []
    by_key: dict[tuple[str, int], list[int]] = {}
    for r in rows:
        max_id = max(max_id, int(r.id))
        at = _as_utc(r.answered_at)
        if at is None:
            continue
        state = _json(r.answer_json, {})
        honest = state.get("honest") if state.get("honest") in ("unknown", "guess") else None
        attempts.append(
            Attempt(
                event_id=str(r.event_id),
                question_id=int(r.question_id),
                at=at,
                correct=None if r.correct is None else bool(r.correct),
                duration_ms=r.duration_ms,
                hesitation_ms=state.get("hesitation_ms") if isinstance(state.get("hesitation_ms"), int) else None,
                changes=int(state.get("changes") or 0) if str(state.get("changes") or "0").isdigit() else 0,
                honest=honest,
                chosen=_chosen(state),
                probe_of=state.get("probe_of") if isinstance(state.get("probe_of"), int) else None,
            )
        )
        if r.round_id:
            by_key.setdefault((str(r.round_id), int(r.question_id)), []).append(len(attempts) - 1)
    voided: set[int] = set()
    for key, times in undo.items():
        indexes = by_key.get(key, [])
        for when in sorted(times):
            earlier = [i for i in indexes if i not in voided and attempts[i].at <= when]
            if earlier:
                voided.add(earlier[-1])
    return [a for i, a in enumerate(attempts) if i not in voided], max_id


__all__ = [
    "ensure_structure",
    "load_attempts",
    "load_graph",
    "load_questions",
    "load_trees",
    "structure_signature",
    "unit_of_nodes",
]
