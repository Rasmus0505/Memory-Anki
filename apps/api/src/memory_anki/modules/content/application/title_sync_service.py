"""Facade for palace chapter binding, projections, and review rollups."""

from __future__ import annotations

from .palace_chapter_binding import (
    _chapter_depth as _chapter_depth,
)
from .palace_chapter_binding import (
    _chapter_outline_path as _chapter_outline_path,
)
from .palace_chapter_binding import (
    auto_assign_group as auto_assign_group,
)
from .palace_chapter_binding import (
    get_explicit_chapter_ids_by_palace as get_explicit_chapter_ids_by_palace,
)
from .palace_chapter_binding import (
    get_palace_explicit_chapter_ids as get_palace_explicit_chapter_ids,
)
from .palace_chapter_binding import (
    infer_primary_chapter as infer_primary_chapter,
)
from .palace_chapter_binding import (
    reconcile_palace_chapter_binding as reconcile_palace_chapter_binding,
)
from .palace_chapter_binding import (
    set_palace_chapter_links as set_palace_chapter_links,
)
from .palace_chapter_binding import (
    set_primary_chapter as set_primary_chapter,
)
from .palace_review_rollups import (
    _review_datetime_is_later_today as _review_datetime_is_later_today,
)
from .palace_view_resolvers import (
    _palace_outline_sort_key as _palace_outline_sort_key,
)
from .palace_view_resolvers import (
    _subject_sort_key as _subject_sort_key,
)
from .palace_view_resolvers import (
    build_chapter_grouped_palace_list as build_chapter_grouped_palace_list,
)
from .palace_view_resolvers import (
    build_grouped_palace_list as build_grouped_palace_list,
)
from .palace_view_resolvers import (
    build_subject_shelf_summary as build_subject_shelf_summary,
)
from .palace_view_resolvers import (
    chapter_summary as chapter_summary,
)
from .palace_view_resolvers import (
    resolve_palace_binding_status as resolve_palace_binding_status,
)
from .palace_view_resolvers import (
    resolve_palace_subject as resolve_palace_subject,
)
from .palace_view_resolvers import (
    resolve_palace_title as resolve_palace_title,
)
from .palace_view_resolvers import (
    subject_summary as subject_summary,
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
