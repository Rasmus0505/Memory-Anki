"""Public palace context facade for cross-context composition."""

from .application.chapter_binding_commands import update_palace_chapter_binding
from .application.editor_state_service import (
    mark_palace_branches_permanent,
    mark_palace_root_permanent,
)
from .application.export_documents import read_export_documents
from .application.import_export_service import (
    export_json,
    export_markdown,
    import_json,
    import_markdown,
)
from .application.learning_progress_catalog import read_learning_progress_catalog
from .application.palace_serializer import palace_json
from .application.review_preview import build_review_preview_payload
from .application.segment_nodes import parse_segment_node_uids
from .application.title_sync_service import (
    build_today_new_palace_outline,
    get_palace_explicit_chapter_ids,
    resolve_palace_subject,
    resolve_palace_title,
)
from .application.tree_structure import (
    ancestor_path,
    build_tree_from_editor_doc,
    get_palace_tree_structure,
    list_active_palace_ids_by_subject_ids,
    list_active_palace_ids_by_subject_scope,
    list_active_palace_tree_structures,
    list_node_parent_uids,
    list_palace_node_paths,
    resolve_palace_titles,
    stable_tree_order,
    subtree_node_uids,
)

__all__ = [
    "mark_palace_branches_permanent",
    "mark_palace_root_permanent",
    "read_export_documents",
    "read_learning_progress_catalog",
    "ancestor_path",
    "build_review_preview_payload",
    "build_today_new_palace_outline",
    "build_tree_from_editor_doc",
    "export_json",
    "export_markdown",
    "get_palace_explicit_chapter_ids",
    "get_palace_tree_structure",
    "import_json",
    "import_markdown",
    "list_active_palace_tree_structures",
    "list_node_parent_uids",
    "list_palace_node_paths",
    "list_active_palace_ids_by_subject_ids",
    "list_active_palace_ids_by_subject_scope",
    "palace_json",
    "parse_segment_node_uids",
    "resolve_palace_subject",
    "resolve_palace_title",
    "resolve_palace_titles",
    "stable_tree_order",
    "subtree_node_uids",
    "update_palace_chapter_binding",
]
