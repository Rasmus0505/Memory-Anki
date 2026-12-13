from __future__ import annotations

from typing import Any

from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm import Session

from memory_anki.modules.content.application.segment_projection import (
    build_unassigned_segment_summary,
    list_palace_segments,
)
from memory_anki.modules.content.application.title_sync_service import (
    chapter_summary,
    get_palace_explicit_chapter_ids,
    resolve_palace_binding_status,
    resolve_palace_subject,
    resolve_palace_title,
    subject_summary,
)
from memory_anki.modules.memory.api import (
    get_palace_review_summary,
    project_palace_review_summaries,
)


def _loaded_collection(obj: Any, name: str) -> list[Any]:
    """Return a relationship collection only if already eagerly loaded (avoid list N+1)."""
    try:
        state = sa_inspect(obj)
    except Exception:
        return list(getattr(obj, name, None) or [])
    if name in state.unloaded:
        return []
    return list(getattr(obj, name, None) or [])


def batch_palace_due_rollups(session: Session, palaces: list[Any]) -> dict[int, dict[str, Any]]:
    """Precompute due rollups for a palace list in one batch (catalog/list paths)."""
    if not palaces:
        return {}
    return project_palace_review_summaries(session, list(palaces))


_EMPTY_REVIEW: dict[str, Any] = {
    "mark_required": True,
    "permanent_mark_count": 0,
    "unit_count": 0,
    "active_unit_count": 0,
    "favorite_unit_count": 0,
    "all_active_units_favorite": False,
    "due_unit_count": 0,
    "next_review_at": None,
    "has_due_review": False,
    "next_review_date": None,
    "review_status": "marking_required",
}


def peg_json(peg) -> dict:
    return {
        "id": peg.id,
        "name": peg.name,
        "content": peg.content,
        "sort_order": peg.sort_order,
        "parent_id": peg.parent_id,
        "children": [peg_json(c) for c in (peg.children or [])],
    }


def _review_fields(review_projection: dict[str, Any]) -> dict[str, Any]:
    return {
        "review_status": review_projection.get("review_status") or "marking_required",
        "review_unit_count": int(review_projection.get("unit_count") or 0),
        "favorite_review_unit_count": int(review_projection.get("favorite_unit_count") or 0),
        "all_review_units_favorite": bool(review_projection.get("all_active_units_favorite")),
        "due_review_unit_count": int(review_projection.get("due_unit_count") or 0),
        "permanent_mark_count": int(review_projection.get("permanent_mark_count") or 0),
        "next_review_date": review_projection.get("next_review_date"),
        "next_review_at": review_projection.get("next_review_at"),
        "has_due_review": bool(review_projection.get("has_due_review")),
    }


def _review_context(
    palace,
    session: Session | None,
    precomputed_explicit_chapter_ids: set[int] | None,
    precomputed_memory_projection: dict[str, Any] | None,
) -> tuple[set[int], dict[str, Any]]:
    explicit_chapter_ids: set[int] = set()
    if session is not None:
        explicit_chapter_ids = (
            precomputed_explicit_chapter_ids
            if precomputed_explicit_chapter_ids is not None
            else get_palace_explicit_chapter_ids(session, palace)
        )
    if precomputed_memory_projection is not None:
        memory_projection = precomputed_memory_projection
    elif session is not None:
        memory_projection = get_palace_review_summary(session, palace.id)
    else:
        memory_projection = dict(_EMPTY_REVIEW)
    return explicit_chapter_ids, memory_projection


def _binding_fields(palace) -> dict:
    primary = getattr(palace, "primary_chapter", None)
    subject = resolve_palace_subject(palace)
    parent = getattr(primary, "parent", None) if primary else None
    return {
        "binding_revision": int(getattr(palace, "binding_revision", 0) or 0),
        "title_mode": getattr(palace, "title_mode", "sync") or "sync",
        "manual_title": getattr(palace, "manual_title", "") or "",
        "resolved_title": resolve_palace_title(palace),
        "grouping_mode": getattr(palace, "grouping_mode", "auto") or "auto",
        "manual_group_chapter_id": getattr(palace, "manual_group_chapter_id", None),
        "binding_status": resolve_palace_binding_status(palace),
        "primary_chapter_id": getattr(palace, "primary_chapter_id", None),
        "primary_chapter": chapter_summary(primary) if primary else None,
        "resolved_subject": subject_summary(subject) if subject else None,
        "resolved_parent_chapter": chapter_summary(parent) if parent else None,
        "group_id": getattr(palace, "group_id", None),
        "group_sort_order": getattr(palace, "group_sort_order", 0),
    }


def _attachment_json(attachment) -> dict:
    return {
        "id": attachment.id,
        "filename": attachment.filename,
        "original_name": attachment.original_name,
        "file_size": attachment.file_size,
    }


def _chapter_json(chapter, explicit_ids: set[int], *, with_subject: bool = True) -> dict:
    payload = {
        "id": chapter.id,
        "name": chapter.name,
        "subject_id": chapter.subject_id,
        "parent_id": chapter.parent_id,
        "is_explicit": chapter.id in explicit_ids,
    }
    if with_subject:
        subject = chapter.subject
        payload["subject"] = {"id": subject.id, "name": subject.name} if subject else None
    return payload


def _subject_json(subject) -> dict:
    return {
        "id": subject.id,
        "name": subject.name,
        "color": subject.color,
        "sort_order": subject.sort_order,
    }


def palace_json(
    p,
    session: Session | None = None,
    *,
    precomputed_explicit_chapter_ids: set[int] | None = None,
    precomputed_memory_projection: dict[str, Any] | None = None,
    include_heavy_collections: bool = True,
) -> dict:
    explicit_chapter_ids, memory_projection = _review_context(
        p, session, precomputed_explicit_chapter_ids, precomputed_memory_projection
    )
    unassigned_segment = (
        build_unassigned_segment_summary(p) if session is not None and include_heavy_collections else None
    )

    pegs = p.pegs if include_heavy_collections else _loaded_collection(p, "pegs")
    attachments = p.attachments if include_heavy_collections else _loaded_collection(p, "attachments")
    chapters = list(getattr(p, "chapters", None) or [])

    return {
        "id": p.id,
        "title": p.title,
        "description": p.description,
        "archived": p.archived,
        "is_favorite": bool(getattr(p, "is_favorite", False)),
        "editor_doc": p.editor_doc if include_heavy_collections else "",
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        **_review_fields(memory_projection),
        "pegs": [peg_json(peg) for peg in pegs],
        "attachments": [_attachment_json(item) for item in attachments],
        "chapters": [_chapter_json(chapter, explicit_chapter_ids) for chapter in chapters],
        "segments": (
            list_palace_segments(session, p, unassigned_segment=unassigned_segment)
            if session is not None and include_heavy_collections
            else []
        ),
        "subjects": [_subject_json(subject) for subject in (getattr(p, "subjects", []) or [])],
        "explicit_chapter_ids": sorted(explicit_chapter_ids),
        "inherited_chapter_ids": sorted(c.id for c in chapters if c.id not in explicit_chapter_ids),
        **_binding_fields(p),
    }


def palace_summary_json(
    p,
    session: Session | None = None,
    *,
    precomputed_explicit_chapter_ids: set[int] | None = None,
    precomputed_memory_projection: dict[str, Any] | None = None,
) -> dict:
    explicit_chapter_ids, memory_projection = _review_context(
        p, session, precomputed_explicit_chapter_ids, precomputed_memory_projection
    )
    chapters = list(getattr(p, "chapters", []) or [])
    segments = list(getattr(p, "segments", []) or [])
    return {
        "id": p.id,
        "title": p.title,
        "description": p.description,
        "archived": p.archived,
        "is_favorite": bool(getattr(p, "is_favorite", False)),
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        **_review_fields(memory_projection),
        "chapter_count": len(chapters),
        "segment_count": len(segments),
        "chapters": [_chapter_json(chapter, explicit_chapter_ids, with_subject=False) for chapter in chapters],
        "explicit_chapter_ids": sorted(explicit_chapter_ids),
        **_binding_fields(p),
    }


palace_card_json = palace_summary_json


def palace_editor_meta_json(
    p,
    session: Session | None = None,
    *,
    precomputed_explicit_chapter_ids: set[int] | None = None,
    precomputed_memory_projection: dict[str, Any] | None = None,
) -> dict:
    payload = palace_summary_json(
        p,
        session,
        precomputed_explicit_chapter_ids=precomputed_explicit_chapter_ids,
        precomputed_memory_projection=precomputed_memory_projection,
    )
    if precomputed_explicit_chapter_ids is not None:
        explicit_chapter_ids = precomputed_explicit_chapter_ids
    elif session is not None:
        explicit_chapter_ids = get_palace_explicit_chapter_ids(session, p)
    else:
        explicit_chapter_ids = set()
    subjects = list(getattr(p, "subjects", []) or [])
    payload.update(
        {
            "editor_doc": p.editor_doc,
            "attachments": [_attachment_json(item) for item in (getattr(p, "attachments", []) or [])],
            "chapters": [
                _chapter_json(chapter, explicit_chapter_ids) for chapter in (getattr(p, "chapters", []) or [])
            ],
            "subjects": [
                _subject_json(subject)
                for subject in sorted(
                    subjects,
                    key=lambda item: (item.sort_order or 0, item.name or "", item.id),
                )
            ],
            "inherited_chapter_ids": sorted(
                c.id for c in (getattr(p, "chapters", []) or []) if c.id not in explicit_chapter_ids
            ),
        }
    )
    return payload
