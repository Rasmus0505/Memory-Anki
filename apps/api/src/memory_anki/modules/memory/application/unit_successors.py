from __future__ import annotations

import json
from collections.abc import Sequence

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState


def _members(raw: str | None) -> set[str]:
    try:
        value = json.loads(raw or "[]")
    except (TypeError, ValueError):
        return set()
    if not isinstance(value, list):
        return set()
    return {str(item) for item in value if item}


def pick_successor(
    retired: ReviewUnitState,
    live_rows: Sequence[ReviewUnitState],
) -> ReviewUnitState | None:
    anchor = str(retired.anchor_uid or "")
    live = list(live_rows)
    same_anchor = [row for row in live if str(row.anchor_uid or "") == anchor]
    if len(same_anchor) == 1:
        return same_anchor[0]
    same_kind = [row for row in same_anchor if str(row.unit_kind or "") == str(retired.unit_kind or "")]
    if len(same_kind) == 1:
        return same_kind[0]

    owners = [row for row in live if anchor and anchor in _members(row.node_uids_json)]
    if len(owners) == 1:
        return owners[0]

    retired_nodes = _members(retired.node_uids_json)
    if not retired_nodes:
        return None
    best: ReviewUnitState | None = None
    best_overlap = 0
    ambiguous = False
    for row in live:
        overlap = len(retired_nodes & _members(row.node_uids_json))
        if overlap > best_overlap:
            best, best_overlap, ambiguous = row, overlap, False
        elif overlap == best_overlap and overlap > 0:
            ambiguous = True
    if best is None or ambiguous:
        return None
    if best_overlap * 2 < len(retired_nodes):
        return None
    return best


def resolve_unit_successors(
    session: Session,
    unit_ids: Sequence[str],
) -> dict[str, str]:
    wanted = [str(item).strip() for item in unit_ids if str(item).strip()]
    if not wanted:
        return {}
    rows = (
        session.query(ReviewUnitState)
        .join(Palace, Palace.id == ReviewUnitState.palace_id)
        .filter(
            ReviewUnitState.id.in_(wanted),
            ReviewUnitState.permanently_removed.is_(False),
            Palace.deleted_at.is_(None),
            Palace.archived.is_(False),
        )
        .all()
    )
    retired = [row for row in rows if not row.active]
    if not retired:
        return {}
    palace_ids = sorted({int(row.palace_id) for row in retired})
    live_rows = (
        session.query(ReviewUnitState)
        .join(Palace, Palace.id == ReviewUnitState.palace_id)
        .filter(
            ReviewUnitState.palace_id.in_(palace_ids),
            ReviewUnitState.active.is_(True),
            Palace.deleted_at.is_(None),
            Palace.archived.is_(False),
        )
        .all()
    )
    by_palace: dict[int, list[ReviewUnitState]] = {}
    for row in live_rows:
        by_palace.setdefault(int(row.palace_id), []).append(row)
    result: dict[str, str] = {}
    for row in retired:
        successor = pick_successor(row, by_palace.get(int(row.palace_id), []))
        if successor is not None:
            result[str(row.id)] = str(successor.id)
    return result


__all__ = ["pick_successor", "resolve_unit_successors"]
