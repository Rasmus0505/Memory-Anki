"""Question rating badges for a card-flow round (weakest bound node rating per question)."""

from __future__ import annotations

from sqlalchemy.orm import Session

from memory_anki.modules.content.public.queries import list_node_parent_uids
from memory_anki.modules.memory.api import list_unit_node_members
from memory_anki.modules.quiz.public.queries import list_node_bindings_for_palaces

OVERLAY_RATING_INHERIT_LOWEST = "lowest_reviewed"
OVERLAY_RATING_INHERIT_BLANK = "blank"


def _pick_question_node_rating(
    node_uids: list[str], rating_by_node: dict[str, int]
) -> int | None:
    scores = [rating_by_node[uid] for uid in node_uids if uid in rating_by_node]
    return min(scores) if scores else None


def _lowest_reviewed_ancestor_rating(
    node_uids: list[str],
    rating_by_node: dict[str, int],
    parents: dict[str, str],
) -> int | None:
    found: list[int] = []
    for uid in node_uids:
        current = parents.get(str(uid))
        seen: set[str] = set()
        while current and current not in seen:
            seen.add(current)
            rating = rating_by_node.get(current)
            if rating in {1, 2, 3, 4}:
                found.append(int(rating))
            current = parents.get(current)
    return min(found) if found else None


def classify_round_question_badges(
    session: Session,
    *,
    palace_ids: list[int],
    unit_ids: list[str],
    waiting_unit_ids: list[str] | None,
    round_ratings: dict[str, int],
    rating_inherit: str | None = None,
) -> tuple[dict[str, int], list[str]]:
    if not palace_ids:
        return {}, []
    members_by_unit = list_unit_node_members(session, list(unit_ids)) if unit_ids else {}
    node_unit: dict[str, str] = {}
    for unit_id, members in members_by_unit.items():
        for node_uid in members:
            node_unit.setdefault(str(node_uid), unit_id)
    rating_by_node: dict[str, int] = {}
    for node_uid, unit_id in node_unit.items():
        rating = round_ratings.get(unit_id)
        if rating in {1, 2, 3, 4}:
            rating_by_node[node_uid] = int(rating)
    waiting = {str(item) for item in (waiting_unit_ids or []) if str(item)}
    bindings = list_node_bindings_for_palaces(session, palace_ids=palace_ids)
    bound_by_question: dict[int, list[str]] = {}
    for row in bindings:
        qid = int(row.get("question_id") or 0)
        node_uid = str(row.get("node_uid") or "")
        if qid <= 0 or not node_uid:
            continue
        bound_by_question.setdefault(qid, []).append(node_uid)
    ratings: dict[str, int] = {}
    pending: list[str] = []
    inherit_later: list[tuple[str, list[str]]] = []
    inherit = str(rating_inherit or "").strip() != OVERLAY_RATING_INHERIT_BLANK
    for qid, node_uids in bound_by_question.items():
        picked = _pick_question_node_rating(node_uids, rating_by_node)
        if picked is not None:
            ratings[str(qid)] = picked
            continue
        if any(node_unit.get(uid) in waiting for uid in node_uids):
            pending.append(str(qid))
            continue
        if inherit:
            inherit_later.append((str(qid), node_uids))
    if inherit_later:
        parents = list_node_parent_uids(session, palace_ids)
        for qkey, node_uids in inherit_later:
            inherited = _lowest_reviewed_ancestor_rating(node_uids, rating_by_node, parents)
            if inherited is not None:
                ratings[qkey] = inherited
    return ratings, pending
