import json

from sqlalchemy.orm import Session, selectinload

from memory_anki.infrastructure.db._tables.palaces import Palace


def read_export_documents(session: Session, palace_ids: list[int] | None = None, *, documents: bool = True) -> list[dict]:
    with session.no_autoflush:
        query = session.query(Palace).options(
            selectinload(Palace.chapters), selectinload(Palace.subjects),
        ).filter(Palace.deleted_at.is_(None), Palace.archived.is_(False))
        if palace_ids is not None:
            query = query.filter(Palace.id.in_(palace_ids))
        result = []
        for row in query.order_by(Palace.group_sort_order, Palace.id).all():
            item = {
                "id": row.id, "title": row.title,
                "chapter_ids": sorted({c.id for c in row.chapters} | ({row.primary_chapter_id} if row.primary_chapter_id else set())),
                "subject_ids": sorted({s.id for s in row.subjects}),
                "primary_chapter_id": row.primary_chapter_id,
            }
            if documents:
                try:
                    item["document"] = json.loads(row.editor_doc or "{}")
                except (ValueError, TypeError):
                    item["document"] = {}
            result.append(item)
        return result
