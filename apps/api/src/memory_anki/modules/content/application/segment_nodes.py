from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.modules.mindmap_document.api import collect_node_descendants


def parse_segment_node_uids(raw: str | None) -> list[str]:
    try:
        data = json.loads(raw or "[]")
    except Exception:
        return []
    if not isinstance(data, list):
        return []
    result: list[str] = []
    for item in data:
        text = str(item or "").strip()
        if text and text not in result:
            result.append(text)
    return result


def serialize_segment_node_uids(node_uids: list[str]) -> str:
    return json.dumps(node_uids, ensure_ascii=False)


def collect_doc_nodes_with_descendants(
    editor_doc: Any,
) -> tuple[dict[str, set[str]], dict[str, str]]:
    return collect_node_descendants(editor_doc)


def cleanup_segment_node_uids(session: Session, palace: Palace) -> bool:
    descendants, _ = collect_doc_nodes_with_descendants(palace.editor_doc)
    valid_uids = set(descendants.keys())
    changed = False
    for segment in sorted(palace.segments, key=lambda item: (item.sort_order, item.id)):
        current_uids = parse_segment_node_uids(segment.node_uids_json)
        next_uids: list[str] = []
        for uid in current_uids:
            if uid not in valid_uids:
                changed = True
                continue
            next_uids.append(uid)
        if next_uids != current_uids:
            segment.node_uids_json = serialize_segment_node_uids(next_uids)
            changed = True
    if changed:
        session.flush()
    return changed


def remaining_unclaimed_node_uids(palace: Palace) -> list[str]:
    descendants, _ = collect_doc_nodes_with_descendants(palace.editor_doc)
    all_uids = set(descendants.keys())
    claimed_uids: set[str] = set()
    for segment in palace.segments:
        claimed_uids.update(parse_segment_node_uids(segment.node_uids_json))
    return sorted(uid for uid in all_uids if uid not in claimed_uids)
