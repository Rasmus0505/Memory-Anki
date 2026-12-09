"""Focused read queries for unit membership, pass states, and this-round ratings."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.study import ReviewLog
from memory_anki.infrastructure.db._tables.unit_reviews import (
    ReviewUnitEncounter,
    ReviewUnitState,
)

from .unit_review_projection import json_load_list

__all__ = [
    "list_palace_unit_pass_states",
    "list_round_unit_ratings",
    "list_unit_node_members",
]


def list_round_unit_ratings(
    session: Session,
    round_id: str,
) -> dict[str, int]:
    """Authoritative this-round weakest 1–4 rating per ``unit_id`` (ReviewLog + legacy fallback)."""
    rid = str(round_id or "").strip()
    if not rid:
        return {}
    ratings: dict[str, int] = {}

    # 1. Authoritative study core ReviewLog
    log_rows = (
        session.query(ReviewLog.unit_id, ReviewLog.rating, ReviewLog.event_id, ReviewLog.kind, ReviewLog.target_event_id)
        .filter(ReviewLog.round_id == rid)
        .all()
    )
    undone = {str(t) for _, _, _, k, t in log_rows if k == "undo" and t}
    for uid, rating, eid, kind, _ in log_rows:
        if kind != "rating" or eid in undone or rating not in {1, 2, 3, 4}:
            continue
        key = str(uid or "").strip()
        if not key:
            continue
        r = int(rating)
        existing = ratings.get(key)
        ratings[key] = r if existing is None else min(existing, r)

    # 2. Historical encounter fallback for pre-cutover rounds
    rows = (
        session.query(
            ReviewUnitEncounter.unit_id,
            ReviewUnitEncounter.selected_rating,
        )
        .filter(
            ReviewUnitEncounter.round_id == rid,
            ReviewUnitEncounter.selected_rating.isnot(None),
        )
        .all()
    )
    for row in rows:
        unit_id = str(row.unit_id or "").strip()
        rating = int(row.selected_rating or 0)
        if not unit_id or rating not in {1, 2, 3, 4}:
            continue
        existing = ratings.get(unit_id)
        ratings[unit_id] = rating if existing is None else min(existing, rating)
    return ratings


def list_unit_node_members(
    session: Session,
    unit_ids: list[str],
) -> dict[str, list[str]]:
    wanted = [str(item).strip() for item in unit_ids if str(item).strip()]
    if not wanted:
        return {}
    rows = (
        session.query(ReviewUnitState.id, ReviewUnitState.node_uids_json)
        .join(Palace, Palace.id == ReviewUnitState.palace_id)
        .filter(
            ReviewUnitState.id.in_(wanted),
            Palace.deleted_at.is_(None),
            Palace.archived.is_(False),
        )
        .all()
    )
    result: dict[str, list[str]] = {}
    for row in rows:
        members = [uid for uid in json_load_list(row.node_uids_json) if uid]
        if members:
            result[str(row.id)] = members
    return result


def list_palace_unit_pass_states(session: Session, palace_id: int) -> list[dict[str, Any]]:
    rows = (
        session.query(
            ReviewUnitState.id,
            ReviewUnitState.anchor_uid,
            ReviewUnitState.unit_kind,
            ReviewUnitState.node_uids_json,
            ReviewUnitState.has_passed,
            ReviewUnitState.due_date,
        )
        .join(Palace, Palace.id == ReviewUnitState.palace_id)
        .filter(
            ReviewUnitState.palace_id == palace_id,
            ReviewUnitState.active.is_(True),
            Palace.deleted_at.is_(None),
            Palace.archived.is_(False),
        )
        .order_by(ReviewUnitState.topology_order.asc(), ReviewUnitState.id.asc())
        .all()
    )
    return [
        {
            "unit_id": str(row.id),
            "anchor_uid": str(row.anchor_uid or ""),
            "unit_kind": str(row.unit_kind or "branch"),
            "node_uids": [uid for uid in json_load_list(row.node_uids_json) if uid],
            "has_passed": bool(row.has_passed),
            "due_date": row.due_date.isoformat() if row.due_date is not None else None,
        }
        for row in rows
    ]
