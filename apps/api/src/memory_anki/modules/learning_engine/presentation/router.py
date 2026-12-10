"""学习引擎接口：设置、今日达标、成长报告、引擎体检、历史回放、宫殿关系网、题目标错、AI 任务。"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.learning_engine.application import (
    coach,
    edges,
    engine,
    jobs,
    reports,
    science,
)
from memory_anki.modules.learning_engine.application import settings as engine_settings
from memory_anki.modules.learning_engine.application.questions import (
    flag_question,
    mark_honest,
    unflag_question,
)

router = APIRouter(tags=["learning-engine"])


def _now() -> datetime:
    return datetime.now(UTC)


@router.get("/learning-engine/settings")
def api_settings(session: Session = Depends(session_dep)) -> dict[str, Any]:
    replay = reports.replay_report(session)
    return {
        "settings": engine_settings.read(session),
        "can_take_over": bool(replay and replay.get("passed")),
        "usage_today": jobs.usage_today(session),
    }


@router.put("/learning-engine/settings")
def api_update_settings(data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)) -> dict[str, Any]:
    patch = {k: v for k, v in data.items() if k in engine_settings.DEFAULTS and k != "params"}
    if patch.get("mode") == "adaptive":
        replay = reports.replay_report(session)
        if not (replay and replay.get("passed")):
            raise HTTPException(status_code=409, detail="历史回放四道门槛还没全部达标，引擎只能先在后台旁听（影子模式）")
    for key in ("route_strong", "route_cheap"):
        if key in patch and patch[key] is not None and not isinstance(patch[key], dict):
            raise HTTPException(status_code=400, detail=f"{key} 格式不对")
    result = engine_settings.write(session, patch)
    engine.invalidate()
    return {"settings": result}


@router.get("/learning-engine/growth")
def api_growth(days: int = Query(7, ge=1, le=90), session: Session = Depends(session_dep)) -> dict[str, Any]:
    return {**reports.growth(session, now=_now(), days=days), "coach": coach.weekly_notes(session, now=_now())}


@router.get("/learning-engine/today")
def api_today(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return coach.today_card(session, now=_now())


@router.get("/learning-engine/weekly")
def api_weekly(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return reports.weekly(session, now=_now(), notes=coach.weekly_notes(session, now=_now()), week=coach.week_of(_now()))


@router.get("/learning-engine/science")
def api_science(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return science.status(session)


@router.post("/learning-engine/science")
def api_create_science(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return science.create_palace(session)


@router.post("/learning-engine/edges")
def api_add_edge(data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return edges.add_edge(
            session,
            src=str(data.get("src") or ""),
            dst=str(data.get("dst") or ""),
            kind=str(data.get("kind") or ""),
            reason=str(data.get("reason") or ""),
        )
    except edges.EdgeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/learning-engine/edges/{edge_id}")
def api_update_edge(edge_id: int, data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return edges.update_edge(
            session,
            edge_id,
            kind=str(data["kind"]) if data.get("kind") else None,
            reason=str(data["reason"]) if "reason" in data else None,
        )
    except edges.EdgeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/learning-engine/edges/{edge_id}")
def api_delete_edge(edge_id: int, session: Session = Depends(session_dep)) -> dict[str, Any]:
    edges.delete_edge(session, edge_id)
    return {"deleted": True}


@router.get("/learning-engine/health")
def api_health(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return {**reports.health(session, now=_now()), "usage_today": jobs.usage_today(session)}


@router.post("/learning-engine/replay")
def api_replay(data: dict[str, Any] = Body(default={}), session: Session = Depends(session_dep)) -> dict[str, Any]:
    return reports.run_replay(session, refit=bool(data.get("refit")))


@router.get("/learning-engine/palaces")
def api_palaces(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return {"items": reports.palace_overview(session)}


@router.get("/learning-engine/palaces/{palace_id}/graph")
def api_palace_graph(palace_id: int, session: Session = Depends(session_dep)) -> dict[str, Any]:
    return reports.palace_graph(session, palace_id, now=_now())


@router.post("/learning-engine/questions/{question_id}/flag")
def api_flag(question_id: int, data: dict[str, Any] = Body(default={}), session: Session = Depends(session_dep)) -> dict[str, Any]:
    return flag_question(session, question_id, reason=str(data.get("reason") or "")[:300])


@router.delete("/learning-engine/questions/{question_id}/flag")
def api_unflag(question_id: int, session: Session = Depends(session_dep)) -> dict[str, Any]:
    return unflag_question(session, question_id)


@router.get("/learning-engine/jobs")
def api_jobs(session: Session = Depends(session_dep)) -> dict[str, Any]:
    return {"jobs": jobs.list_jobs(session), "usage_today": jobs.usage_today(session)}


@router.post("/learning-engine/jobs")
def api_create_job(data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        palace_id = int(data.get("palace_id") or 0)
    except (TypeError, ValueError):
        palace_id = 0
    if palace_id <= 0:
        raise HTTPException(status_code=400, detail="需要 palace_id")
    try:
        return jobs.create_job(session, kind=str(data.get("kind") or ""), palace_id=palace_id,
                               extra={"count": data.get("count")} if data.get("count") else None)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/learning-engine/jobs/{job_id}/retry")
def api_retry_job(job_id: str, session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return jobs.retry_job(session, job_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/learning-engine/jobs/{job_id}/cancel")
def api_cancel_job(job_id: str, session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return jobs.cancel_job(session, job_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/learning-engine/honest")
def api_honest(data: dict[str, Any] = Body(...), session: Session = Depends(session_dep)) -> dict[str, Any]:
    try:
        return mark_honest(
            session,
            round_id=str(data.get("round_id") or ""),
            question_id=int(data.get("question_id") or 0),
            honest=data.get("honest") or None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
