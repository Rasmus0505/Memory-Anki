"""Quiz↔node binding search helper."""

from __future__ import annotations

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.modules.content.public.queries import resolve_palace_title

from .node_binding import compact_mindmap_with_uids


def search_mindmap_nodes(
    session: Session,
    *,
    query: str,
    palace_id: int | None = None,
    limit: int = 30,
) -> list[dict[str, object]]:
    """Search node text inside one palace."""
    text = (query or "").strip()
    if not text or palace_id is None:
        return []
    limit = max(1, min(int(limit), 80))
    palaces = (
        session.query(Palace)
        .filter(Palace.id == palace_id, Palace.deleted_at.is_(None), Palace.archived.is_(False))
        .all()
    )
    needle = text.lower()
    hits: list[dict[str, object]] = []
    for palace in palaces:
        nodes = compact_mindmap_with_uids(getattr(palace, "editor_doc", None), max_nodes=500)
        title = resolve_palace_title(palace)
        for node in nodes:
            node_text_value = str(node.get("text") or "")
            if needle not in node_text_value.lower() and needle not in str(node.get("uid") or "").lower():
                continue
            hits.append(
                {
                    "palace_id": int(palace.id),
                    "palace_title": title,
                    "node_uid": str(node["uid"]),
                    "node_text": node_text_value,
                    "depth": int(node.get("depth") or 0),
                }
            )
            if len(hits) >= limit:
                return hits
    return hits


__all__ = ["search_mindmap_nodes"]
