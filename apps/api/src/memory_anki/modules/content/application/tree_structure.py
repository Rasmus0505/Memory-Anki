"""Stable palace mind-map tree projections for cross-context consumers."""

from __future__ import annotations

from typing import Any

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


__all__ = ["ancestor_path", "build_tree_from_editor_doc"]
