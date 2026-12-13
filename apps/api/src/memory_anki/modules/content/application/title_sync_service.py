"""Facade for palace chapter binding, projections, and review rollups."""

from __future__ import annotations

from .palace_chapter_binding import (
    _chapter_depth,
    _chapter_outline_path,
    auto_assign_group,
    get_explicit_chapter_ids_by_palace,
    get_palace_explicit_chapter_ids,
    infer_primary_chapter,
    reconcile_palace_chapter_binding,
    set_palace_chapter_links,
    set_primary_chapter,
)
from .palace_review_rollups import _review_datetime_is_later_today
from .palace_view_resolvers import (
    _palace_outline_sort_key,
    _subject_sort_key,
    build_chapter_grouped_palace_list,
    build_grouped_palace_list,
    build_subject_shelf_summary,
    chapter_summary,
    resolve_palace_binding_status,
    resolve_palace_subject,
    resolve_palace_title,
    subject_summary,
)

__all__ = [
    "_chapter_depth",
    "_chapter_outline_path",
    "_palace_outline_sort_key",
    "_review_datetime_is_later_today",
    "_subject_sort_key",
    "auto_assign_group",
    "build_chapter_grouped_palace_list",
    "build_grouped_palace_list",
    "build_subject_shelf_summary",
    "chapter_summary",
    "get_explicit_chapter_ids_by_palace",
    "get_palace_explicit_chapter_ids",
    "infer_primary_chapter",
    "reconcile_palace_chapter_binding",
    "resolve_palace_binding_status",
    "resolve_palace_subject",
    "resolve_palace_title",
    "set_palace_chapter_links",
    "set_primary_chapter",
    "subject_summary",
]
