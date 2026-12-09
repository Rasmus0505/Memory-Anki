from __future__ import annotations

from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

UNIT_KIND_PALACE = "palace"
UNIT_KIND_MARK = "mark"
UNIT_KIND_RESIDUAL = "residual"


@dataclass(frozen=True)
class SplitUnit:
    """A scheduling-grade split unit (one palace, or one permanent-mark region)."""

    unit_root_uid: str
    kind: str
    title: str
    node_uids: tuple[str, ...]  # 文档 DFS 先序
    folded_ancestor_uids: tuple[str, ...] = ()


def subtree_uids(
    nodes: Mapping[str, Mapping[str, Any]],
    branch_uid: str,
    *,
    include_self: bool = True,
) -> list[str]:
    """DFS preorder uids under ``branch_uid``."""
    if branch_uid not in nodes:
        return []
    result: list[str] = [branch_uid] if include_self else []
    stack = list(nodes[branch_uid].get("children") or [])
    while stack:
        current = stack.pop(0)
        if current not in nodes:
            continue
        result.append(current)
        stack[0:0] = list(nodes[current].get("children") or [])
    return result


def ancestor_path(
    nodes: Mapping[str, Mapping[str, Any]],
    uid: str,
    *,
    include_root: bool = True,
) -> list[dict[str, str]]:
    path: list[dict[str, str]] = []
    current = nodes.get(uid, {}).get("parent_uid")
    while current and current in nodes:
        path.append({"uid": str(current), "text": str(nodes[current].get("text") or "")})
        parent = nodes[current].get("parent_uid")
        if parent is None and not include_root:
            path.pop()
            break
        current = parent
    path.reverse()
    return path


def is_descendant(
    nodes: Mapping[str, Mapping[str, Any]],
    uid: str,
    ancestor: str,
) -> bool:
    """True when ``uid`` is a proper descendant of ``ancestor``."""
    if uid == ancestor or uid not in nodes or ancestor not in nodes:
        return False
    current = nodes[uid].get("parent_uid")
    while current and current in nodes:
        if current == ancestor:
            return True
        current = nodes[current].get("parent_uid")
    return False


def node_depth(
    nodes: Mapping[str, Mapping[str, Any]],
    uid: str,
    *,
    root_uid: str | None,
) -> int:
    depth = 0
    current = uid
    seen: set[str] = set()
    while current and current in nodes and current != root_uid:
        if current in seen:
            break
        seen.add(current)
        parent = nodes[current].get("parent_uid")
        if parent is None:
            break
        depth += 1
        current = parent
    return depth


def mark_region_uids(
    nodes: Mapping[str, Mapping[str, Any]],
    mark_uid: str,
    mark_anchors: set[str],
) -> list[str]:
    full = subtree_uids(nodes, mark_uid, include_self=True)
    if not full:
        return []
    exclude: set[str] = set()
    full_set = set(full)
    for other in mark_anchors:
        if other == mark_uid or other not in full_set:
            continue
        if not is_descendant(nodes, other, mark_uid):
            continue
        exclude.update(subtree_uids(nodes, other, include_self=True))
    return [uid for uid in full if uid not in exclude]


def path_ancestors(
    nodes: Mapping[str, Mapping[str, Any]],
    uid: str,
    *,
    root_uid: str | None,
) -> list[str]:
    """Rootward → leafward ancestors excluding the palace root and ``uid``."""
    path: list[str] = []
    current = nodes.get(uid, {}).get("parent_uid")
    while current and current in nodes:
        path.append(str(current))
        if current == root_uid:
            break
        current = nodes[current].get("parent_uid")
    path.reverse()
    return [p for p in path if p != root_uid]


def iter_mark_regions(
    nodes: Mapping[str, Mapping[str, Any]],
    *,
    root_uid: str,
    mark_uids: set[str],
    claimed: set[str] | None = None,
) -> Iterator[tuple[str, list[str], tuple[str, ...]]]:
    owned = claimed if claimed is not None else set()
    marks_ordered = sorted(
        mark_uids,
        key=lambda uid: (node_depth(nodes, uid, root_uid=root_uid), uid),
    )
    for mark_uid in marks_ordered:
        region = [uid for uid in mark_region_uids(nodes, mark_uid, mark_uids) if uid not in owned and uid in nodes]
        if not region:
            continue
        folded = tuple(
            uid for uid in path_ancestors(nodes, mark_uid, root_uid=root_uid) if uid not in owned and uid in nodes
        )
        region_set = set(region)
        ordered_region = [uid for uid in subtree_uids(nodes, mark_uid, include_self=True) if uid in region_set]
        ordered_region.extend(uid for uid in region if uid not in set(ordered_region))
        yield mark_uid, ordered_region, folded
        owned.update(folded)
        owned.update(ordered_region)


def permanent_mark_uids_from_nodes(
    nodes: Mapping[str, Mapping[str, Any]],
    *,
    root_uid: str | None = None,
) -> set[str]:
    """Collect ``permanent_split_mark`` anchors from a projected tree."""
    marks = {str(uid) for uid, node in nodes.items() if node.get("permanent_split_mark") is True}
    return marks


def split_scheduling_units(
    *,
    nodes: Mapping[str, Mapping[str, Any]],
    root_uid: str | None,
    permanent_mark_uids: Sequence[str] | set[str] | None = None,
) -> list[SplitUnit]:
    if not root_uid or root_uid not in nodes:
        return []
    root = str(root_uid)

    def _title(uid: str) -> str:
        return str(nodes.get(uid, {}).get("text") or "")

    marks = {str(uid) for uid in (permanent_mark_uids or []) if str(uid) in nodes}
    all_non_root = [uid for uid in subtree_uids(nodes, root, include_self=True) if uid != root]
    if not marks:
        return []

    preorder = subtree_uids(nodes, root, include_self=True)
    preorder_index = {uid: index for index, uid in enumerate(preorder)}
    ordered_marks = sorted(
        marks,
        key=lambda uid: (
            node_depth(nodes, uid, root_uid=root),
            preorder_index.get(uid, 10**9),
        ),
    )
    claimed: set[str] = set()
    isolation: dict[str, SplitUnit] = {}
    for mark_uid in ordered_marks:
        members = tuple(uid for uid in mark_region_uids(nodes, mark_uid, marks) if uid != root)
        if not members:
            continue
        isolation[mark_uid] = SplitUnit(
            unit_root_uid=mark_uid,
            kind=UNIT_KIND_PALACE if mark_uid == root else UNIT_KIND_MARK,
            title=_title(mark_uid),
            node_uids=members,
        )
        claimed.update(members)

    def _children(uid: str) -> list[str]:
        return [str(child) for child in (nodes.get(uid, {}).get("children") or []) if str(child) in nodes]

    units: list[SplitUnit] = []
    emitted_marks: set[str] = set()

    def _emit_isolation(mark_uid: str) -> None:
        unit = isolation.get(mark_uid)
        if unit is None or mark_uid in emitted_marks:
            return
        units.append(unit)
        emitted_marks.add(mark_uid)

    def _walk(parent: str) -> None:
        for child in _children(parent):
            if child in isolation:
                _emit_isolation(child)
            _walk(child)

    _emit_isolation(root)
    _walk(root)
    for mark_uid in ordered_marks:
        _emit_isolation(mark_uid)

    residual = tuple(uid for uid in all_non_root if uid not in claimed)
    if residual:
        units.append(
            SplitUnit(
                unit_root_uid=root,
                kind=UNIT_KIND_RESIDUAL,
                title=_title(root),
                node_uids=residual,
            )
        )
    return units
