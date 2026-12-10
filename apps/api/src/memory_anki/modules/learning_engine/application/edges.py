"""在地图上改关系（白皮书 D14）：删、改类型、补一条。删掉的边保留为 user_deleted，下次 AI 建网不会再长回来。"""

from __future__ import annotations

from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.adaptive import PointEdge
from memory_anki.modules.study_engine.adaptive.model import SYMMETRIC_KINDS

from .engine import invalidate

EDITABLE_KINDS = ("prereq_hard", "prereq_soft", "confusable", "contrast", "causal")
PREREQ_KINDS = ("prereq_hard", "prereq_soft")


class EdgeError(ValueError):
    pass


def _normalize(src: str, dst: str, kind: str) -> tuple[str, str]:
    return (min(src, dst), max(src, dst)) if kind in SYMMETRIC_KINDS else (src, dst)


def _creates_cycle(session: Session, src: str, dst: str, *, ignore_id: int | None = None) -> bool:
    """加一条 src → dst 的前置后，是否能从 dst 走回 src。"""
    out: dict[str, list[str]] = {}
    for r in session.execute(
        text("SELECT id, src, dst FROM point_edge WHERE status = 'active' AND kind IN ('prereq_hard', 'prereq_soft')")
    ).all():
        if ignore_id is not None and int(r.id) == ignore_id:
            continue
        out.setdefault(str(r.src), []).append(str(r.dst))
    stack, seen = [dst], {dst}
    while stack:
        node = stack.pop()
        if node == src:
            return True
        for nxt in out.get(node, ()):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return False


def _require_points(session: Session, *ids: str) -> None:
    found = {
        str(r[0])
        for r in session.execute(
            text(f"SELECT id FROM knowledge_point WHERE status = 'active' AND id IN ({','.join(':p' + str(i) for i in range(len(ids)))})"),
            {f"p{i}": pid for i, pid in enumerate(ids)},
        ).all()
    }
    if len(found) != len(set(ids)):
        raise EdgeError("知识点不存在或已被重新划分")


def _payload(edge: PointEdge) -> dict[str, Any]:
    return {"id": edge.id, "src": edge.src, "dst": edge.dst, "kind": edge.kind, "reason": edge.reason, "source": edge.source}


def add_edge(session: Session, *, src: str, dst: str, kind: str, reason: str) -> dict[str, Any]:
    if kind not in EDITABLE_KINDS:
        raise EdgeError("不支持的关系类型")
    if src == dst:
        raise EdgeError("不能和自己连关系")
    _require_points(session, src, dst)
    src, dst = _normalize(src, dst, kind)
    if kind in PREREQ_KINDS and _creates_cycle(session, src, dst):
        raise EdgeError("这样连会绕成一个圈（A 是 B 的前置，B 又是 A 的前置）")
    edge = session.execute(
        text("SELECT id FROM point_edge WHERE src = :s AND dst = :d AND kind = :k"), {"s": src, "d": dst, "k": kind}
    ).first()
    row = session.get(PointEdge, int(edge[0])) if edge else None
    if row is None:
        row = PointEdge(src=src, dst=dst, kind=kind, created_at=utc_now_naive())
        session.add(row)
    row.status, row.source, row.reason = "active", "user", reason.strip()[:200] or "我自己补的"
    session.commit()
    invalidate()
    return _payload(row)


def update_edge(session: Session, edge_id: int, *, kind: str | None = None, reason: str | None = None) -> dict[str, Any]:
    row = session.get(PointEdge, int(edge_id))
    if row is None or row.status != "active":
        raise EdgeError("这条关系已经不在了")
    if kind is not None and kind != row.kind:
        if kind not in EDITABLE_KINDS:
            raise EdgeError("不支持的关系类型")
        src, dst = _normalize(row.src, row.dst, kind)
        if kind in PREREQ_KINDS and _creates_cycle(session, src, dst, ignore_id=row.id):
            raise EdgeError("改成前置会绕成一个圈")
        clash = session.execute(
            text("SELECT id FROM point_edge WHERE src = :s AND dst = :d AND kind = :k AND id != :id"),
            {"s": src, "d": dst, "k": kind, "id": row.id},
        ).first()
        if clash:
            # 目标那条已存在（可能是删过的）：把它复活，当前这条标删除
            other = session.get(PointEdge, int(clash[0]))
            row.status = "user_deleted"
            other.status, other.source = "active", "user"
            other.reason = (reason if reason is not None else row.reason) or other.reason
            row = other
        else:
            row.src, row.dst, row.kind = src, dst, kind
    if reason is not None:
        row.reason = reason.strip()[:200]
    row.source = "user"
    session.commit()
    invalidate()
    return _payload(row)


def delete_edge(session: Session, edge_id: int) -> None:
    row = session.get(PointEdge, int(edge_id))
    if row is None:
        return
    row.status = "user_deleted"
    session.commit()
    invalidate()


__all__ = ["EDITABLE_KINDS", "EdgeError", "add_edge", "delete_edge", "update_edge"]
