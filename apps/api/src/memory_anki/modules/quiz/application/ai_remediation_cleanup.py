"""Cleanup and summary operations for collected external AI remediation questions."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import PalaceQuizQuestion

from .questions.commands import batch_delete_questions
from .questions.source_meta import is_external_ai_remediation_source_meta
from .questions.validation import PalaceQuizValidationError, json_load


def _parse_source_meta(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        loaded = json_load(raw, {})
        return loaded if isinstance(loaded, dict) else {}
    return {}


def _list_ai_remediation_rows(session: Session) -> list[PalaceQuizQuestion]:
    rows = (
        session.query(PalaceQuizQuestion)
        .filter(PalaceQuizQuestion.deleted_at.is_(None))
        .all()
    )
    return [
        row
        for row in rows
        if is_external_ai_remediation_source_meta(_parse_source_meta(row.source_meta_json))
    ]


def summarize_ai_remediation_questions(
    session: Session,
    *,
    palace_ids: list[int] | None = None,
) -> dict[str, Any]:
    target_palaces = {int(pid) for pid in (palace_ids or []) if int(pid) > 0}
    rows = _list_ai_remediation_rows(session)
    palace_counts: dict[str, int] = {}
    scoped_count = 0
    for row in rows:
        pid = int(row.palace_id or 0)
        if pid > 0:
            key = str(pid)
            palace_counts[key] = palace_counts.get(key, 0) + 1
        if not target_palaces or pid in target_palaces:
            scoped_count += 1
    return {
        "total_count": len(rows),
        "scoped_count": scoped_count if target_palaces else len(rows),
        "palace_counts": palace_counts,
    }


def clear_ai_remediation_questions(
    session: Session,
    *,
    scope: str,
    palace_ids: list[int] | None = None,
) -> dict[str, Any]:
    normalized_scope = str(scope or "").strip()
    if normalized_scope not in {"palaces", "all"}:
        raise PalaceQuizValidationError("scope 必须是 palaces 或 all。")
    target_palaces = {int(pid) for pid in (palace_ids or []) if int(pid) > 0}
    if normalized_scope == "palaces" and not target_palaces:
        return {"ok": True, "deleted_count": 0, "deleted_ids": []}
    rows = _list_ai_remediation_rows(session)
    if normalized_scope == "palaces":
        target_ids = [int(row.id) for row in rows if int(row.palace_id or 0) in target_palaces]
    else:
        target_ids = [int(row.id) for row in rows]
    if not target_ids:
        return {"ok": True, "deleted_count": 0, "deleted_ids": []}
    deleted_count = batch_delete_questions(session, target_ids)
    return {
        "ok": True,
        "deleted_count": deleted_count,
        "deleted_ids": target_ids,
    }


__all__ = [
    "clear_ai_remediation_questions",
    "summarize_ai_remediation_questions",
]
