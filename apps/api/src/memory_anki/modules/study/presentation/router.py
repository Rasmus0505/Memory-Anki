"""刷题流接口（新核心）：打开一次请求、事件一次请求、设置即时生效。"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.study.application import quiz_flow_service as flow
from memory_anki.modules.study.application import remediation_doc, remediation_jobs

router = APIRouter(tags=["quiz-flow"])


def _now() -> datetime:
    return datetime.now(UTC)


@router.get("/quiz-flow/session")
def api_quiz_flow_session(
    workspace: str = Query("primary"), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    return flow.read_session(session, workspace=workspace, now=_now())


@router.post("/quiz-flow/rounds/{round_id}/events")
def api_quiz_flow_events(
    round_id: str,
    data: dict[str, Any] = Body(...),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    events = data.get("events")
    if not isinstance(events, list) or len(events) > 200:
        raise HTTPException(status_code=400, detail="events 必须是不超过 200 条的列表")
    try:
        return flow.post_events(
            session,
            round_id=round_id,
            events_raw=[e for e in events if isinstance(e, dict)],
            device=str(data.get("device") or "")[:60] or None,
            now=_now(),
        )
    except ValueError as exc:
        session.rollback()
        status = 409 if "not active" in str(exc) else 400
        raise HTTPException(status_code=status, detail=str(exc)) from exc


@router.put("/quiz-flow/rounds/{round_id}/settings")
def api_quiz_flow_settings(
    round_id: str,
    data: dict[str, Any] = Body(...),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    try:
        return flow.update_settings(
            session,
            round_id=round_id,
            quiz=data.get("quiz") if isinstance(data.get("quiz"), dict) else None,
            flow=data.get("flow") if isinstance(data.get("flow"), dict) else None,
            now=_now(),
        )
    except ValueError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/quiz-flow/rounds/{round_id}/unit-rating")
def api_quiz_flow_unit_rating(
    round_id: str,
    data: dict[str, Any] = Body(...),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    try:
        return flow.rate_unit_manually(
            session,
            round_id=round_id,
            unit_id=str(data.get("unit_id") or ""),
            rating=int(data.get("rating") or 0),
            now=_now(),
        )
    except ValueError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/quiz-flow/rounds")
def api_quiz_flow_new_round(
    data: dict[str, Any] = Body(default={}),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    workspace = str(data.get("workspace") or "primary")
    carry = data.get("carry_remediation")
    return flow.settle_and_restart(
        session,
        workspace=workspace,
        now=_now(),
        carry_remediation=carry if isinstance(carry, dict) else None,
        expected_round_id=str(data["expected_round_id"]) if data.get("expected_round_id") else None,
    )


@router.get("/quiz-flow/wrong-questions")
def api_quiz_flow_wrong_questions(
    workspace: str = Query("primary"), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    return flow.read_wrong_question_ids(session, workspace=workspace)


@router.get("/quiz-flow/history")
def api_quiz_flow_history(
    workspace: str = Query("primary"), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    return {"items": flow.list_history(session, workspace=workspace)}


@router.get("/quiz-flow/rounds/{round_id}/remediation/jobs")
def api_remediation_jobs(round_id: str, session: Session = Depends(session_dep)) -> dict[str, Any]:
    return {"items": remediation_jobs.list_jobs(session, round_id=round_id)}


@router.post("/quiz-flow/rounds/{round_id}/remediation/jobs")
def api_remediation_create_jobs(
    round_id: str, data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    jobs = data.get("jobs")
    try:
        items = remediation_jobs.create_jobs(
            session,
            round_id=round_id,
            jobs=[j for j in jobs if isinstance(j, dict)] if isinstance(jobs, list) else [],
            effort=data.get("effort"),
            route=(data.get("ai_options") or {}).get("route") if isinstance(data.get("ai_options"), dict) else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"items": items}


@router.post("/quiz-flow/remediation/jobs/{job_id}/{action}")
def api_remediation_job_action(
    job_id: str,
    action: str,
    data: dict[str, Any] = Body(default={}),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    try:
        if action == "retry":
            return remediation_jobs.retry_job(session, job_id=job_id)
        if action == "cancel":
            return remediation_jobs.cancel_job(session, job_id=job_id)
        if action == "imported":
            return remediation_jobs.mark_imported(
                session,
                job_id=job_id,
                count=int(data.get("count") or 0),
                note=str(data.get("note") or ""),
            )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    raise HTTPException(status_code=404, detail="unknown action")


@router.get("/quiz-flow/rounds/{round_id}/remediation/doc")
def api_remediation_doc(round_id: str, session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return remediation_doc.read_doc(session, round_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.put("/quiz-flow/rounds/{round_id}/remediation/doc")
def api_remediation_doc_write(
    round_id: str, data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    doc = data.get("doc")
    if not isinstance(doc, dict):
        raise HTTPException(status_code=400, detail="doc 必须是对象")
    try:
        return remediation_doc.write_doc(
            session, round_id, base_version=int(data.get("base_version") or 0), doc=doc
        )
    except remediation_doc.RemediationConflict as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail={"code": "stale", **exc.current}) from exc
    except ValueError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _int_list(raw: str | None) -> list[int]:
    out = []
    for part in (raw or "").split(","):
        part = part.strip()
        if part.isdigit():
            out.append(int(part))
    return out


@router.get("/card-flow/session")
def api_card_flow_session(
    workspace: str = Query("primary"),
    palace_ids: str | None = Query(None),
    chapter_id: int | None = Query(None),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    from memory_anki.modules.study.application.card_flow_service import read_card_session
    from memory_anki.modules.study.application.card_focus import resolve_palace_ids

    focus = (
        resolve_palace_ids(session, palace_ids=_int_list(palace_ids), chapter_id=chapter_id)
        if palace_ids or chapter_id
        else None
    )
    return read_card_session(session, workspace=workspace, now=_now(), focus_palace_ids=focus)


@router.get("/card-flow/overview")
def api_card_flow_overview(
    workspace: str = Query("primary"),
    tz: str | None = Query(None),
    session: Session = Depends(session_dep),
) -> dict[str, Any]:
    from memory_anki.modules.study.application.card_overview import read_card_overview

    return read_card_overview(session, workspace=workspace, now=_now(), tz_name=tz)


@router.get("/card-flow/rounds/{round_id}/question-ratings")
def api_card_flow_question_ratings(
    round_id: str, session: Session = Depends(session_dep)
) -> dict[str, Any]:
    from memory_anki.modules.study.application.card_flow_service import read_card_question_badges

    return read_card_question_badges(session, round_id=round_id, now=_now())


@router.post("/card-flow/rounds/{round_id}/early")
def api_card_flow_early(
    round_id: str, data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    from memory_anki.modules.study.application.card_flow_service import add_cards_early

    palace_ids = [int(p) for p in data.get("palace_ids") or [] if str(p).isdigit()]
    try:
        return add_cards_early(
            session,
            round_id=round_id,
            palace_ids=palace_ids,
            workspace=str(data.get("workspace") or "primary"),
            now=_now(),
        )
    except ValueError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/card-flow/rounds/{round_id}/rate")
def api_card_flow_rate(
    round_id: str, data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    from memory_anki.modules.study.application.card_flow_service import rate_card

    try:
        return rate_card(
            session,
            round_id=round_id,
            unit_id=str(data.get("unit_id") or ""),
            occurrence=int(data.get("occurrence") or 0),
            rating=int(data.get("rating") or 0),
            index=int(data.get("index") or 0),
            now=_now(),
        )
    except ValueError as exc:
        session.rollback()
        raise HTTPException(
            status_code=409 if "不能再改" in str(exc) or "not active" in str(exc) else 400,
            detail=str(exc),
        ) from exc
