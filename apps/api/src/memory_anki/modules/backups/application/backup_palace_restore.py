from __future__ import annotations

import copy
import json
from datetime import datetime

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.knowledge import Chapter
from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceVersion, Peg

from .backup_palace_versions import create_palace_version


def restore_palace_version(session: Session, palace: Palace, version_id: int):
    version = session.query(PalaceVersion).filter_by(id=version_id, palace_id=palace.id).first()
    if version is None:
        raise ValueError("未找到该宫殿版本。")
    create_palace_version(session, palace, "before-version-restore")
    apply_snapshot_to_palace(
        session,
        palace,
        {
            "title": version.title,
            "created_at": version.created_at_value.isoformat() if version.created_at_value else None,
            "editor_doc": version.editor_doc,
            "editor_config": version.editor_config,
            "editor_local_config": version.editor_local_config,
            "pegs": json.loads(version.peg_snapshot or "[]"),
            "chapter_ids": [
                item["id"]
                for item in json.loads(version.chapter_snapshot or "[]")
                if isinstance(item, dict) and item.get("id") is not None
            ],
        },
    )
    session.commit()
    session.refresh(version)
    return version


def apply_snapshot_to_palace(session: Session, palace: Palace, snapshot: dict) -> None:
    editor_doc_raw = snapshot.get("editor_doc")
    palace.title = snapshot.get("title") or palace.title
    if "description" in snapshot:
        palace.description = snapshot.get("description") or ""
    if "created_at" in snapshot:
        palace.created_at = coerce_datetime(snapshot.get("created_at"))
    if "editor_config" in snapshot:
        palace.editor_config = snapshot.get("editor_config") or ""
    if "editor_local_config" in snapshot:
        palace.editor_local_config = snapshot.get("editor_local_config") or ""

    for root_peg in list(palace.pegs):
        session.delete(root_peg)
    session.flush()

    id_map: dict[int, int] = {}
    for peg_data in snapshot.get("pegs", []):
        peg = Peg(
            palace_id=palace.id,
            parent_id=None,
            name=peg_data.get("name", ""),
            content=peg_data.get("content", ""),
            sort_order=int(peg_data.get("sort_order") or 0),
        )
        session.add(peg)
        session.flush()
        old_id = peg_data.get("id")
        if isinstance(old_id, int):
            id_map[old_id] = peg.id
        peg_data["_new_id"] = peg.id

    ordered_pegs = sorted(
        snapshot.get("pegs", []),
        key=lambda item: (item.get("parent_id") is not None, item.get("sort_order", 0), item.get("id", 0)),
    )
    created_by_new_id = {peg_data["_new_id"]: peg_data for peg_data in ordered_pegs if "_new_id" in peg_data}
    for peg in session.query(Peg).filter_by(palace_id=palace.id).all():
        peg_data = created_by_new_id.get(peg.id)
        if not peg_data:
            continue
        old_parent_id = peg_data.get("parent_id")
        peg.parent_id = id_map.get(old_parent_id) if isinstance(old_parent_id, int) else None

    if "editor_doc" in snapshot:
        palace.editor_doc = remap_editor_doc_ids(editor_doc_raw, id_map)

    chapter_ids = [int(chapter_id) for chapter_id in snapshot.get("chapter_ids", []) if chapter_id is not None]
    palace.chapters = session.query(Chapter).filter(Chapter.id.in_(chapter_ids)).all() if chapter_ids else []


def coerce_datetime(value):
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    return None


def remap_editor_doc_ids(editor_doc: dict | str | None, id_map: dict[int, int]) -> str:
    if editor_doc in (None, ""):
        return ""
    if isinstance(editor_doc, str):
        try:
            parsed = json.loads(editor_doc)
        except Exception:
            return editor_doc
    else:
        parsed = copy.deepcopy(editor_doc)

    if not isinstance(parsed, dict):
        return json.dumps(parsed, ensure_ascii=False)

    def walk(node: dict) -> None:
        data = node.get("data")
        if isinstance(data, dict):
            current_id = data.get("memoryAnkiId")
            if isinstance(current_id, int) and current_id in id_map:
                data["memoryAnkiId"] = id_map[current_id]
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child)

    root = parsed.get("root")
    if isinstance(root, dict):
        walk(root)
    return json.dumps(parsed, ensure_ascii=False)
