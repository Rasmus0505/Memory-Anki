"""刷题流接口（新核心）：打开一次请求、事件一次请求、设置即时生效。"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.study.application import quiz_flow_service as flow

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
    return flow.settle_and_restart(session, workspace=workspace, now=_now())


@router.get("/quiz-flow/history")
def api_quiz_flow_history(
    workspace: str = Query("primary"), session: Session = Depends(session_dep)
) -> dict[str, Any]:
    return {"items": flow.list_history(session, workspace=workspace)}
