"""HTTP API for permanent-mark review units."""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.memory.api import (
    adjust_unit_schedule,
    cancel_unrated_unit_review_encounter,
    close_unit_review_encounter,
    domain_error_detail,
    get_palace_unit_projection,
    get_subject_memory_ladder,
    get_unit_review_preview,
    list_latest_unit_ratings,
    list_palace_unit_pass_states,
    rate_review_unit,
    reconcile_palace_units,
    rerate_unit_ratings,
    start_freestyle_unit_review_session,
    undo_content_schedule_batch,
)
from memory_anki.platform.application import MutationIdentity, mutation_identity_from_headers
from memory_anki.platform.persistence import SqlAlchemyMutationResponseStore

router = APIRouter(tags=["review"])


def _bad_request(exc: Exception) -> HTTPException:
    return HTTPException(status_code=400, detail=domain_error_detail(exc))


@router.get("/review/palaces/{palace_id}/units")
def palace_units(palace_id: int, session: Session = Depends(session_dep)):
    try:
        return {"item": get_palace_unit_projection(session, palace_id, allow_reconcile=False)}
    except ValueError as exc:
        raise _bad_request(exc) from exc


@router.get("/review/palaces/{palace_id}/unit-pass-states")
def palace_unit_pass_states(palace_id: int, session: Session = Depends(session_dep)):
    items = list_palace_unit_pass_states(session, palace_id)
    return {"items": items, "item_count": len(items)}


@router.get("/review/palaces/{palace_id}/unit-ratings")
def palace_unit_ratings(palace_id: int, session: Session = Depends(session_dep)):
    return {"items": list_latest_unit_ratings(session, palace_id)}


@router.get("/review/subject-ladder")
def subject_memory_ladder(session: Session = Depends(session_dep)):
    return get_subject_memory_ladder(session)


@router.post("/review/palaces/{palace_id}/units/reconcile")
def reconcile_units(palace_id: int, session: Session = Depends(session_dep)):
    try:
        item = reconcile_palace_units(session, palace_id)
        session.commit()
        return {"item": item}
    except ValueError as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.patch("/review/units/{unit_id}/schedule")
def patch_unit_schedule(
    unit_id: str,
    data: dict,
    request: Request,
    session: Session = Depends(session_dep),
):
    try:
        payload = data if isinstance(data, dict) else {}
        mutation_identity = mutation_identity_from_headers(request.headers)
        mutation_store = SqlAlchemyMutationResponseStore(session)
        stage_raw = payload.get("stage_index", payload.get("stageIndex"))
        body_operation_id = str(payload.get("operation_id") or payload.get("operationId") or "").strip()
        if mutation_identity is None and body_operation_id:
            mutation_identity = MutationIdentity(operation_id=body_operation_id)
        existing_response = mutation_store.get(mutation_identity)
        if existing_response is not None:
            saved_item = existing_response.get("item") if isinstance(existing_response, dict) else None
            saved_unit = saved_item.get("unit") if isinstance(saved_item, dict) else None
            if not isinstance(saved_unit, dict) or saved_unit.get("id") != unit_id:
                raise ValueError("operation_id belongs to another operation or unit")
            return existing_response
        due_raw = payload.get("due_date", payload.get("dueDate"))
        passed_raw = payload.get("has_passed", payload.get("hasPassed"))
        item = adjust_unit_schedule(
            session,
            unit_id=unit_id,
            operation_id=str(payload.get("operation_id") or payload.get("operationId") or ""),
            stage_index=None if stage_raw is None else int(stage_raw),
            due_date=None if due_raw is None else due_raw,
            has_passed=None if passed_raw is None else bool(passed_raw),
            reason=str(payload.get("reason") or "manual_adjust"),
        )
        response = {"item": item}
        mutation_store.save(mutation_identity, response)
        session.commit()
        return response
    except (TypeError, ValueError) as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.post("/review/palaces/{palace_id}/schedule-batches/{batch_id}/undo")
def undo_schedule_batch(
    palace_id: int,
    batch_id: str,
    data: dict | None = Body(default=None),
    session: Session = Depends(session_dep),
):
    try:
        payload = data if isinstance(data, dict) else {}
        item = undo_content_schedule_batch(
            session,
            batch_id,
            palace_id=palace_id,
            operation_id=payload.get("operation_id") or payload.get("operationId"),
        )
        session.commit()
        return {"item": item}
    except ValueError as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.post("/review/units/{unit_id}/sessions")
def start_freestyle_session(
    unit_id: str,
    data: dict,
    session: Session = Depends(session_dep),
):
    try:
        return {
            "item": start_freestyle_unit_review_session(
                session,
                unit_id=unit_id,
                unit_revision=int(data.get("unit_revision") or 0),
                encounter_id=str(data.get("encounter_id") or ""),
                round_id=str(data.get("round_id") or ""),
                client_source=data.get("client_source") or data.get("clientSource"),
                allow_not_due=bool(data.get("allow_not_due") or data.get("allowNotDue")),
                card_id=str(data.get("card_id") or ""),
                occurrence_id=str(data.get("occurrence_id") or ""),
                retry_attempt=int(data.get("retry_attempt") or 0),
            )
        }
    except (TypeError, ValueError) as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.get("/review/units/{unit_id}/preview")
def unit_preview(unit_id: str, session: Session = Depends(session_dep)):
    try:
        return {"item": get_unit_review_preview(session, unit_id)}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/review/session/{study_session_id}/units/{unit_id}/ratings")
def rate_unit(
    study_session_id: str,
    unit_id: str,
    data: dict,
    session: Session = Depends(session_dep),
):
    try:
        rating = data.get("rating")
        if not isinstance(rating, int | str):
            raise ValueError("rating is required")
        return {
            "item": rate_review_unit(
                session,
                study_session_id=study_session_id,
                unit_id=unit_id,
                unit_revision=int(data.get("unit_revision") or 0),
                encounter_id=str(data.get("encounter_id") or ""),
                operation_id=str(data.get("operation_id") or ""),
                rating=rating,
                round_id=str(data.get("round_id") or "") or None,
            )
        }
    except (TypeError, ValueError) as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.post("/review/session/{study_session_id}/units/{unit_id}/encounters/{encounter_id}/close")
def close_encounter(
    study_session_id: str,
    unit_id: str,
    encounter_id: str,
    data: dict,
    session: Session = Depends(session_dep),
):
    try:
        return {
            "item": close_unit_review_encounter(
                session,
                study_session_id=study_session_id,
                unit_id=unit_id,
                encounter_id=encounter_id,
                operation_id=str(data.get("operation_id") or ""),
                round_id=str(data.get("round_id") or "") or None,
            )
        }
    except ValueError as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.post("/review/session/{study_session_id}/units/{unit_id}/encounters/{encounter_id}/cancel")
def cancel_unrated_encounter(
    study_session_id: str,
    unit_id: str,
    encounter_id: str,
    session: Session = Depends(session_dep),
):
    try:
        return {
            "item": cancel_unrated_unit_review_encounter(
                session,
                study_session_id=study_session_id,
                unit_id=unit_id,
                encounter_id=encounter_id,
            )
        }
    except ValueError as exc:
        session.rollback()
        raise _bad_request(exc) from exc


@router.post("/review/palaces/{palace_id}/unit-ratings/rerate")
def rerate_palace_unit_ratings(palace_id: int, data: dict, session: Session = Depends(session_dep)):
    try:
        rating = data.get("rating")
        if not isinstance(rating, int | str):
            raise ValueError("rating is required")
        items = data.get("items")
        if not isinstance(items, list):
            raise ValueError("items is required")
        return {
            "item": rerate_unit_ratings(
                session,
                palace_id=palace_id,
                rating=rating,
                items=items,
            )
        }
    except (TypeError, ValueError) as exc:
        session.rollback()
        raise _bad_request(exc) from exc
