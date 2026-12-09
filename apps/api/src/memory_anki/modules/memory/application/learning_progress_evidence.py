"""Read current, topology-matching review evidence in a bounded batch."""
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import local_day
from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.study import ReviewLog
from memory_anki.infrastructure.db._tables.unit_reviews import (
    ReviewUnitRatingOperation,
    ReviewUnitState,
)

from .unit_review_projection import _definitions_for_palace


def read_learning_progress_evidence(session: Session) -> dict[int, dict[str, set[str]]]:
    with session.no_autoflush:
        palaces = session.query(Palace).filter(Palace.deleted_at.is_(None), Palace.archived.is_(False)).all()
        states = session.query(ReviewUnitState).filter(ReviewUnitState.active.is_(True)).all()
        rated = {
            (uid, revision)
            for uid, revision in session.query(
                ReviewUnitRatingOperation.unit_id, ReviewUnitRatingOperation.unit_revision
            ).filter(
                ReviewUnitRatingOperation.undone_at.is_(None),
                ReviewUnitRatingOperation.replaced_at.is_(None),
            ).distinct().all()
        }
        undone_log_ids = {
            str(target)
            for (target,) in session.query(ReviewLog.target_event_id)
            .filter(ReviewLog.kind == "undo", ReviewLog.target_event_id.isnot(None))
            .all()
        }
        rated_in_log = {
            str(uid)
            for uid, eid in session.query(ReviewLog.unit_id, ReviewLog.event_id)
            .filter(ReviewLog.kind == "rating")
            .all()
            if eid not in undone_log_ids
        }
    definitions: dict[tuple[int, str, str], Any] = {}
    for palace in palaces:
        _, units = _definitions_for_palace(palace)
        for unit in units:
            definitions[(palace.id, unit.anchor_uid, unit.unit_kind)] = unit
    result: dict[int, dict[str, set[str]]] = {}
    today = local_day()
    for state in states:
        definition = definitions.get((state.palace_id, state.anchor_uid, state.unit_kind))
        if definition is None or (
            definition.membership_hash != state.membership_hash
            or definition.content_hash != state.content_hash
        ):
            continue
        evidence = result.setdefault(state.palace_id, {"reviewed": set(), "due": set()})
        if (state.id, state.revision) in rated or state.id in rated_in_log or state.has_passed:
            evidence["reviewed"].update(definition.node_uids)
        if state.due_date <= today:
            evidence["due"].update(definition.node_uids)
    return result
