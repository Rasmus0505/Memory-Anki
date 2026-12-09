"""Stable palace mind-map tree projections for cross-context consumers."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.modules.mindmap_document.api import build_document_tree


def build_tree_from_editor_doc(editor_doc: Any) -> tuple[str | None, dict[str, dict[str, Any]]]:
    """Return (root_uid, nodes) with children ordered as stored in the document."""
    return build_document_tree(editor_doc, compact=True)


def ancestor_path(
    nodes: dict[str, dict[str, Any]],
    uid: str,
    *,
    stop_at: str | None = None,
) -> list[dict[str, str]]:
    """Root-to-parent path for readonly context (does not include ``uid``)."""
    path: list[dict[str, str]] = []
    current = nodes.get(uid, {}).get("parent_uid")
    while current and current in nodes:
        path.append({"uid": current, "text": str(nodes[current].get("text") or "")})
        if stop_at is not None and current == stop_at:
            break
        current = nodes[current].get("parent_uid")
    path.reverse()
    return path


def list_node_parent_uids(session: Session, palace_ids: Sequence[int]) -> dict[str, str]:
    """``node_uid`` → ``parent_uid`` for the given palaces."""
    ids = sorted({int(item) for item in palace_ids if int(item) > 0})
    if not ids:
        return {}
    rows = session.query(Palace.id, Palace.editor_doc).filter(Palace.id.in_(ids)).all()
    parents: dict[str, str] = {}
    for _palace_id, editor_doc in rows:
        _root, nodes = build_tree_from_editor_doc(editor_doc)
        for uid, node in nodes.items():
            parent = str(node.get("parent_uid") or "").strip()
            node_uid = str(uid or "").strip()
            if node_uid and parent:
                parents[node_uid] = parent
    return parents


__all__ = [
    "ancestor_path",
    "build_tree_from_editor_doc",
    "list_node_parent_uids",
]
