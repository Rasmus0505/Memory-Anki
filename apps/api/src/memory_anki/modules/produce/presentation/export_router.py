from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.produce.application.export_bundle import (
    build_export_bundle,
    export_catalog,
)
from memory_anki.modules.produce.domain.export_schemas import (
    ExportBundleRequest,
    ExportBundleResponse,
    ExportCatalogResponse,
)

router = APIRouter(prefix="/produce", tags=["produce"])


@router.get("/export-catalog", response_model=ExportCatalogResponse)
def api_export_catalog(session: Session = Depends(session_dep)) -> ExportCatalogResponse:
    return export_catalog(session)


@router.post("/export-bundle", response_model=ExportBundleResponse)
def api_export_bundle(data: ExportBundleRequest, session: Session = Depends(session_dep)) -> ExportBundleResponse:
    try:
        with session.no_autoflush:
            return build_export_bundle(session, data)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
