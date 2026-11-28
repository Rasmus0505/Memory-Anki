from sqlalchemy.orm import Session

from memory_anki.core.time import local_day
from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.unit_reviews import (
    ReviewUnitRatingOperation,
    ReviewUnitState,
)

from .unit_review_projection import _definitions_for_palace


def read_export_units(session: Session, palace_ids: list[int]) -> list[dict]:
    with session.no_autoflush:
        palaces = session.query(Palace).filter(Palace.id.in_(palace_ids)).all()
        states = session.query(ReviewUnitState).filter(ReviewUnitState.palace_id.in_(palace_ids)).all()
        ratings = session.query(ReviewUnitRatingOperation).filter(
            ReviewUnitRatingOperation.palace_id.in_(palace_ids),
            ReviewUnitRatingOperation.undone_at.is_(None),
            ReviewUnitRatingOperation.replaced_at.is_(None),
        ).order_by(ReviewUnitRatingOperation.created_at.desc(), ReviewUnitRatingOperation.id.desc()).all()
    latest: dict[tuple[str, int], int] = {}
    for operation in ratings:
        latest.setdefault((operation.unit_id, operation.unit_revision), operation.rating)
    by_key = {(s.palace_id, s.anchor_uid, s.unit_kind): s for s in states if s.active}
    removed = {(s.palace_id, s.anchor_uid, s.unit_kind) for s in states if s.permanently_removed}
    result = []
    for palace in palaces:
        _, definitions = _definitions_for_palace(palace)
        for definition in definitions:
            key = (palace.id, definition.anchor_uid, definition.unit_kind)
            if key in removed:
                continue
            state = by_key.get(key)
            if state is not None and (state.membership_hash != definition.membership_hash or state.content_hash != definition.content_hash):
                state = None
            valid = state is not None
            rating = latest.get((state.id, state.revision)) if state is not None else None
            result.append({
                "id": state.id if state is not None else f"{palace.id}:{definition.unit_kind}:{definition.anchor_uid}",
                "palace_id": palace.id, "anchor_uid": definition.anchor_uid,
                "node_uids": list(definition.node_uids), "title": definition.title,
                "learned": bool(state is not None and (rating is not None or state.has_passed or state.fsrs_last_review)),
                "due": bool(state is not None and state.due_date <= local_day()),
                "weak": rating in (1, 2), "rating": rating,
                "due_date": state.due_date.isoformat() if state is not None else None,
                "state_current": valid,
            })
    return result
