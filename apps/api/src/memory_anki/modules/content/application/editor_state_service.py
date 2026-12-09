from __future__ import annotations

import json
from typing import Any, cast

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.modules.backups.api import (
    MIN_DANGEROUS_NODE_COUNT,
    count_editor_doc_nodes,
    create_effective_palace_version,
    is_dangerous_structure_change,
)
from memory_anki.modules.mindmap_document.api import (
    EDITOR_FINGERPRINT_KEY,
    EditorStateConflictError,
    assert_expected_fingerprint,
    build_editor_state,
    build_editor_state_fingerprint,
    ensure_editor_dict,
    extract_editor_lang,
    normalize_editor_doc,
    resolve_local_config,
    serialize_editor_payload,
    sync_editor_root_payload,
    unpack_editor_save_payload,
)
from memory_anki.platform.application import UnitOfWork

from .editor_document_projection import build_palace_editor_doc, sanitize_palace_editor_doc
from .editor_tree_sync import sync_palace_tree_from_doc

SAFE_EXPLICIT_OVERWRITE_SOURCES = {
    "palace_edit",
    "version_restore",
    "backup_restore",
    "import_apply",
}
# Stale fingerprints may only be bypassed by an explicit restore operation.
# Normal editor saves and imports must still prove which server revision they edit.
STALE_OVERWRITE_SOURCES = {"version_restore", "backup_restore"}
DANGEROUS_EDITOR_SOURCES = {"review_edit", "practice_edit", "unknown"}
# Autosave (including mid-pass permanent-mark toggles) skips schedule reconcile.
# Explicit leave / idle / finished-mark-pass / return-to-review still run it.
RECONCILE_SYNC_REASONS = frozenset(
    {"editor_leave", "editor_idle", "mark_change", "return_to_review"}
)


def _editor_doc_matches_stored(palace: Palace, doc_input: Any) -> bool:
    """Deep equality between the incoming doc and the stored one.

    The stored doc is the serialized normalized form; comparing the parsed
    stored doc to the client doc ignores key ordering while still treating
    child order as content.
    """
    try:
        stored_doc = json.loads(palace.editor_doc or "")
    except (TypeError, ValueError):
        return False
    return isinstance(stored_doc, dict) and stored_doc == doc_input


def _should_reconcile_units(
    *,
    payload: dict[str, Any],
    editor_source: str,
    sync_reason: str | None,
) -> bool:
    """Decide whether this save should reconcile review units.

    Pure ``palace_edit_autosave`` never reconciles mid-edit — including permanent-mark
    set changes — so the user can toggle many marks continuously. Mark / membership
    reconcile runs only when the client sends an explicit leave/idle/mark_change /
    return_to_review reason, ``reconcile_units``, or a non-autosave editor source.
    Due/projection paths still heal lagging unit hashes if a session dies mid-edit.
    """
    if bool(payload.get("reconcile_units")):
        return True
    if editor_source != "palace_edit_autosave":
        return True
    if sync_reason in RECONCILE_SYNC_REASONS:
        return True
    return False


def get_palace_editor_state(palace: Palace) -> dict[str, Any]:
    return build_editor_state(
        stored_doc=palace.editor_doc,
        stored_config=palace.editor_config,
        stored_local_config=palace.editor_local_config,
        root_text=palace.title,
        root_kind="palace",
        build_default_doc=lambda: build_palace_editor_doc(palace),
        sanitize_doc=lambda doc: sanitize_palace_editor_doc(palace, doc),
    )


def _build_editor_save_ack(
    *,
    editor_doc: Any,
    editor_config: dict[str, Any],
    editor_local_config: dict[str, Any],
    lang: str,
    unit_reconcile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    state = {
        "editor_doc": editor_doc,
        "editor_config": editor_config,
        "editor_local_config": editor_local_config,
        "lang": lang,
    }
    fingerprint = build_editor_state_fingerprint(state)
    result: dict[str, Any] = {
        EDITOR_FINGERPRINT_KEY: fingerprint,
        "snapshot": {
            "schemaVersion": 1,
            "editorPreferences": editor_config,
            "localPreferences": editor_local_config,
            "language": lang,
            "revision": fingerprint,
        },
    }
    if unit_reconcile is not None:
        result["unit_reconcile"] = unit_reconcile
    return result


def save_palace_editor_state(
    session: Session,
    palace: Palace,
    payload: dict[str, Any],
    *,
    uow: UnitOfWork | None = None,
) -> dict[str, Any]:
    transaction = uow or cast(UnitOfWork, session)
    payload = unpack_editor_save_payload(payload)
    doc_input = payload.get("editor_doc")
    config_input = payload.get("editor_config")
    local_input = payload.get("editor_local_config")
    lang_input = payload.get("lang")
    allow_dangerous_delete = bool(payload.get("confirm_dangerous_change"))
    response_mode = str(payload.get("response_mode") or "full").strip().lower()
    editor_source = str(payload.get("editor_source") or "unknown").strip() or "unknown"
    sync_reason = str(payload.get("sync_reason") or "").strip() or None
    allow_stale_overwrite = bool(payload.get("allow_stale_overwrite"))
    if allow_stale_overwrite and editor_source not in STALE_OVERWRITE_SOURCES:
        raise ValueError(
            "已拒绝普通编辑器保存绕过版本校验；请重新加载当前宫殿后再保存。"
        )
    current_state = get_palace_editor_state(palace)
    local_config = resolve_local_config(palace.editor_local_config, local_input, lang_input)
    incoming_config = (
        ensure_editor_dict(config_input)
        if config_input is not None
        else current_state["editor_config"]
    )
    incoming_lang = extract_editor_lang(local_config)
    saved_editor_doc = current_state["editor_doc"]
    saved_editor_config = current_state["editor_config"]
    saved_editor_local_config = local_config
    saved_lang = incoming_lang

    # An exact replay of the current document is idempotent even when the client
    # still carries the previous revision token. This heals a stale fingerprint
    # after this device's own successful autosave without weakening conflict
    # protection for genuinely different content.
    identical_editor_doc = (
        doc_input is not None
        and incoming_config == current_state["editor_config"]
        and local_config == current_state["editor_local_config"]
        and incoming_lang == current_state["lang"]
        and _editor_doc_matches_stored(palace, doc_input)
    )
    if not identical_editor_doc:
        try:
            assert_expected_fingerprint(
                current_fingerprint=current_state.get(EDITOR_FINGERPRINT_KEY),
                expected_fingerprint=str(payload.get("expected_editor_fingerprint") or "").strip(),
                allow_stale_overwrite=allow_stale_overwrite,
            )
        except EditorStateConflictError as exc:
            exc.current_snapshot = current_state.get("snapshot")
            raise

    unit_reconcile: dict[str, Any] | None = None

    # Identical input needs no tree sync, version snapshot, or commit. Schedule
    # reconcile still runs when the caller explicitly asks for it.
    if identical_editor_doc:
        if _should_reconcile_units(
            payload=payload,
            editor_source=editor_source,
            sync_reason=sync_reason,
        ):
            from memory_anki.modules.memory.public.commands import reconcile_palace_units

            session.flush()
            unit_reconcile = reconcile_palace_units(session, palace.id)
            transaction.commit()
            transaction.refresh(palace)
            if response_mode == "ack":
                return _build_editor_save_ack(
                    editor_doc=saved_editor_doc,
                    editor_config=saved_editor_config,
                    editor_local_config=saved_editor_local_config,
                    lang=saved_lang,
                    unit_reconcile=unit_reconcile,
                )
            result = get_palace_editor_state(palace)
            result["unit_reconcile"] = unit_reconcile
            return result
        if response_mode == "ack":
            return _build_editor_save_ack(
                editor_doc=saved_editor_doc,
                editor_config=saved_editor_config,
                editor_local_config=saved_editor_local_config,
                lang=saved_lang,
            )
        return get_palace_editor_state(palace)

    if doc_input is not None:
        previous_doc = palace.editor_doc
        existing_node_count = count_editor_doc_nodes(previous_doc)
        doc = normalize_editor_doc(doc_input, root_text=palace.title, root_kind="palace")
        doc = sanitize_palace_editor_doc(palace, doc, session=session)
        next_node_count = count_editor_doc_nodes(doc)
        node_drop = existing_node_count - next_node_count
        # Only block bootstrap/hydration echoes that replay a much smaller tree.
        # Normal palace_edit_autosave must accept intentional branch deletes; near-wipes
        # still go through is_dangerous_structure_change + confirm_dangerous_change.
        stale_bootstrap_like_write = (
            editor_source == "host_bootstrap_sync"
            and existing_node_count >= MIN_DANGEROUS_NODE_COUNT
            and next_node_count < existing_node_count
            and node_drop >= max(3, existing_node_count // 4)
            and not allow_stale_overwrite
        )
        if stale_bootstrap_like_write:
            raise ValueError(
                "已阻止旧态覆盖当前宫殿：启动同步/自动保存写回的节点数明显少于当前库，请先完成恢复或显式确认覆盖。"
            )
        if editor_source in DANGEROUS_EDITOR_SOURCES and next_node_count < existing_node_count:
            raise ValueError(
                "当前编辑内容来自复习/练习视图或未确认同步态，已拒绝写回宫殿，避免未显示节点被误删。"
            )
        if editor_source not in SAFE_EXPLICIT_OVERWRITE_SOURCES and allow_dangerous_delete:
            raise ValueError("只有正式宫殿编辑器或受控恢复流程才能确认危险删除。")
        if (
            editor_source == "palace_edit_autosave"
            and sync_reason in {"host_bootstrap_sync", "initial_hydration"}
            and next_node_count < existing_node_count
            and not allow_stale_overwrite
        ):
            raise ValueError("已阻止旧态覆盖当前宫殿：首屏同步期间的自动保存仍在回放旧态。")
        if (
            is_dangerous_structure_change(existing_node_count, next_node_count)
            and not allow_dangerous_delete
            and not (allow_stale_overwrite and editor_source in SAFE_EXPLICIT_OVERWRITE_SOURCES)
        ):
            raise ValueError(
                "检测到危险结构变更：新导图节点数骤减，已拒绝保存。请在正式编辑中确认后再执行。"
            )
        should_reconcile = _should_reconcile_units(
            payload=payload,
            editor_source=editor_source,
            sync_reason=sync_reason,
        )
        sync_palace_tree_from_doc(session, palace, doc)
        palace.editor_doc = serialize_editor_payload(doc)
        saved_editor_doc = doc
        # A card that just went away must not take its questions with it: move
        # orphaned bindings to the nearest surviving ancestor in the same transaction.
        from memory_anki.modules.quiz.public.commands import (
            rehome_orphaned_question_bindings,
        )

        rehome_orphaned_question_bindings(
            session,
            palace_id=palace.id,
            editor_doc=doc,
            previous_editor_doc=previous_doc,
        )
    else:
        should_reconcile = False
    if config_input is not None:
        saved_editor_config = ensure_editor_dict(config_input)
        palace.editor_config = serialize_editor_payload(saved_editor_config)
    if local_config is not None:
        palace.editor_local_config = serialize_editor_payload(local_config)

    create_effective_palace_version(session, palace, "editor_save")

    if doc_input is not None and should_reconcile:
        from memory_anki.modules.memory.public.commands import reconcile_palace_units

        session.flush()
        unit_reconcile = reconcile_palace_units(session, palace.id)

    transaction.commit()
    transaction.refresh(palace)
    if response_mode == "ack":
        return _build_editor_save_ack(
            editor_doc=saved_editor_doc,
            editor_config=saved_editor_config,
            editor_local_config=saved_editor_local_config,
            lang=saved_lang,
            unit_reconcile=unit_reconcile,
        )
    result = get_palace_editor_state(palace)
    if unit_reconcile is not None:
        result["unit_reconcile"] = unit_reconcile
    return result


def mark_palace_root_permanent(
    session: Session,
    palace: Palace,
    *,
    uow: UnitOfWork | None = None,
) -> dict[str, Any]:
    """Mark the palace root as one permanent scheduling unit.

    The review queue can never serve an unmarked palace, so 「加入本轮」 from the
    freestyle directory needs a way to create the unit it is about to schedule.
    Repeating the call is a no-op for the document; the reconcile still runs so a
    lagging projection heals.
    """
    state = get_palace_editor_state(palace)
    doc = state.get("editor_doc")
    if not isinstance(doc, dict):
        raise ValueError("这座宫殿还没有内容，无法生成复习单元")
    root = doc.get("root")
    if not isinstance(root, dict):
        raise ValueError("这座宫殿还没有内容，无法生成复习单元")
    children = root.get("children")
    if not isinstance(children, list) or not children:
        raise ValueError("这座宫殿还没有内容，无法生成复习单元")
    data = root.get("data")
    data = data if isinstance(data, dict) else {}
    data["permanentSplitMark"] = True
    root["data"] = data
    doc["root"] = root
    payload = {
        "editor_doc": doc,
        "editor_config": state.get("editor_config"),
        "editor_local_config": state.get("editor_local_config"),
        "lang": state.get("lang"),
        "expected_editor_fingerprint": state.get(EDITOR_FINGERPRINT_KEY),
        "editor_source": "palace_mark_root",
        "sync_reason": "mark_change",
        "reconcile_units": True,
        "response_mode": "ack",
    }
    return save_palace_editor_state(session, palace, payload, uow=uow)


def mark_palace_branches_permanent(
    session: Session,
    palace: Palace,
    *,
    uow: UnitOfWork | None = None,
) -> dict[str, Any] | None:
    """按主干分支切复习单元：根节点不再整体标记，每个一级分支各标一个永久标记。

    每个分支单独评分、单独排复习——错在哪个分支就只复习哪个分支。已有的
    整宫单元在调和时按重叠继承进度（已学阶段、到期日、FSRS 记忆状态），不会从头学。
    已经是这个形状时不保存，返回 None。
    """
    state = get_palace_editor_state(palace)
    doc = state.get("editor_doc")
    root = doc.get("root") if isinstance(doc, dict) else None
    children = root.get("children") if isinstance(root, dict) else None
    if not isinstance(root, dict) or not isinstance(children, list) or not children:
        raise ValueError("这座宫殿还没有内容，无法生成复习单元")
    raw_data = root.get("data")
    data: dict[str, Any] = raw_data if isinstance(raw_data, dict) else {}
    changed = bool(data.pop("permanentSplitMark", None)) | bool(data.pop("permanent_split_mark", None))
    root["data"] = data
    for child in children:
        if not isinstance(child, dict):
            continue
        raw_child_data = child.get("data")
        child_data: dict[str, Any] = raw_child_data if isinstance(raw_child_data, dict) else {}
        if child_data.get("permanentSplitMark") is not True:
            child_data["permanentSplitMark"] = True
            changed = True
        child["data"] = child_data
    if not changed:
        return None
    payload = {
        "editor_doc": doc,
        "editor_config": state.get("editor_config"),
        "editor_local_config": state.get("editor_local_config"),
        "lang": state.get("lang"),
        "expected_editor_fingerprint": state.get(EDITOR_FINGERPRINT_KEY),
        "editor_source": "palace_mark_branches",
        "sync_reason": "mark_change",
        "reconcile_units": True,
        "response_mode": "ack",
    }
    return save_palace_editor_state(session, palace, payload, uow=uow)


def sync_palace_editor_root(palace: Palace) -> None:
    payload = sync_editor_root_payload(
        palace.editor_doc, root_text=palace.title, root_kind="palace"
    )
    if payload is not None:
        palace.editor_doc = payload


__all__ = [
    "EditorStateConflictError",
    "get_palace_editor_state",
    "mark_palace_branches_permanent",
    "mark_palace_root_permanent",
    "save_palace_editor_state",
    "sync_palace_editor_root",
]
