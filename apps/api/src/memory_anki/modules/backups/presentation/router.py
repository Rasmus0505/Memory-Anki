from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.backups.application.backup_lifecycle import (
    create_rolling_backup,
    list_backups,
    restore_database_backup,
    start_startup_backups,
)
from memory_anki.modules.backups.application.usb_courier_service import (
    courier_resolve,
    courier_save_now,
    courier_status,
)

router = APIRouter(tags=["backups"])


@router.get("/courier/status")
def api_courier_status():
    return courier_status()


@router.post("/courier/save-now")
def api_courier_save_now():
    try:
        return courier_save_now()
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/courier/resolve")
def api_courier_resolve(data: dict):
    keep = str((data or {}).get("keep") or "")
    try:
        return courier_resolve(keep)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/backups")
def api_list_backups():
    return {"items": list_backups()}


@router.post("/backups/create")
def api_create_backup(data: dict | None = None):
    reason = (data or {}).get("reason") or "manual"
    folder = create_rolling_backup(str(reason))
    return {"ok": True, "path": str(folder)}


@router.post("/backups/daily-check")
def api_daily_backup_check():
    """Launcher hook: once-per-day startup backup check off the request thread."""
    start_startup_backups()
    return {"ok": True}


@router.post("/backups/restore-database")
def api_restore_backup(data: dict, s: Session = Depends(session_dep)):
    backup_path = str(data.get("path") or "")
    if not backup_path:
        raise HTTPException(status_code=400, detail="missing backup path")
    try:
        rescue = restore_database_backup(backup_path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"ok": True, "rescue_path": str(rescue)}
