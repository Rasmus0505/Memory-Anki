"""从数据库读出刷题流需要的一切输入，交给 ``study_engine`` 计算。

只读。一次会话打开只做这几次批量查询：单元、宫殿导图树、题目轻量信息、绑定、
宫殿层级。不再像旧版那样每座宫殿各拉一次完整导图、绑定和单元状态。
"""

from __future__ import annotations

import json
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import date, datetime
from types import MappingProxyType
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.modules.content.public.queries import build_tree_from_editor_doc
from memory_anki.modules.mindmap_document.document import plain_editor_text
from memory_anki.modules.study_engine import DEFAULT_CALENDAR
from memory_anki.modules.study_engine.quiz_freshness import SeenRecord
from memory_anki.modules.study_engine.quiz_pool import (
    KINDS,
    PalaceTree,
    PoolRequest,
    PoolSettings,
    QuestionRef,
    UnitRegion,
    question_kind,
)
from memory_anki.modules.study_engine.quiz_units import UnitMember

AI_SOURCE_KIND = "external_ai_remediation"


@dataclass(frozen=True)
class PalaceInfo:
    palace_id: int
    title: str
    subject_id: int | None
    subject_name: str
    subject_color: str
    subject_order: int
    chapter_id: int | None
    chapter_name: str
    chapter_order: int


@dataclass
class FlowInputs:
    request: PoolRequest
    units: list[UnitMember]
    roots: dict[int, str]
    palaces: dict[int, PalaceInfo]
    unit_titles: dict[str, str]
    node_texts: dict[int, dict[str, str]] = field(default_factory=dict)
    question_refs: dict[int, QuestionRef] = field(default_factory=dict)


def _json_list(raw: Any) -> list[Any]:
    try:
        value = json.loads(raw or "[]")
    except (TypeError, ValueError):
        return []
    return value if isinstance(value, list) else []


def _source_kind(raw: Any) -> str:
    try:
        meta = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return ""
    return str(meta.get("source_kind") or "").strip() if isinstance(meta, dict) else ""


def _in_clause(ids: list[Any]) -> str:
    return ",".join(str(int(i)) for i in ids) or "NULL"


def load_palace_infos(session: Session, palace_ids: list[int]) -> dict[int, PalaceInfo]:
    if not palace_ids:
        return {}
    rows = session.execute(
        text(
            f"""
            SELECT p.id, COALESCE(NULLIF(TRIM(p.manual_title), ''), p.title) AS title,
                   c.id AS chapter_id, c.name AS chapter_name, COALESCE(c.sort_order, 0) AS c_order,
                   s.id AS subject_id, s.name AS subject_name, s.color AS subject_color,
                   COALESCE(s.sort_order, 0) AS s_order
            FROM palaces p
            LEFT JOIN chapters c ON c.id = p.primary_chapter_id
            LEFT JOIN subjects s ON s.id = c.subject_id
            WHERE p.id IN ({_in_clause(palace_ids)})
            """
        )
    ).all()
    return {
        int(r.id): PalaceInfo(
            palace_id=int(r.id),
            title=str(r.title or f"宫殿 {r.id}"),
            subject_id=r.subject_id,
            subject_name=str(r.subject_name or "未分学科"),
            subject_color=str(r.subject_color or "#6366f1"),
            subject_order=int(r.s_order or 0),
            chapter_id=r.chapter_id,
            chapter_name=str(r.chapter_name or ""),
            chapter_order=int(r.c_order or 0),
        )
        for r in rows
    }


def load_trees(
    session: Session, palace_ids: list[int]
) -> tuple[dict[int, PalaceTree], dict[int, dict[str, str]]]:
    if not palace_ids:
        return {}, {}
    rows = session.execute(
        text(f"SELECT id, editor_doc FROM palaces WHERE id IN ({_in_clause(palace_ids)})")
    ).all()
    trees: dict[int, PalaceTree] = {}
    texts: dict[int, dict[str, str]] = {}
    for pid, doc in rows:
        trees[int(pid)], texts[int(pid)] = _parsed_tree(int(pid), doc)
    return trees, texts


# 解析导图树是打开刷题流最贵的一步（每座宫殿上百个节点）。导图内容没变就直接复用上次的结果：
# 以导图原文本身做键，任何编辑（不管走哪条接口）都会让原文变，所以不会读到旧树。
_TREE_CACHE: OrderedDict[int, tuple[Any, PalaceTree, dict[str, str]]] = OrderedDict()
_TREE_CACHE_LIMIT = 1024


def _parsed_tree(pid: int, doc: Any) -> tuple[PalaceTree, dict[str, str]]:
    cached = _TREE_CACHE.get(pid)
    if cached is not None and cached[0] == doc:
        _TREE_CACHE.move_to_end(pid)
        return cached[1], cached[2]
    root, nodes = build_tree_from_editor_doc(doc)
    parents = {
        str(uid): str(node.get("parent_uid") or "")
        for uid, node in nodes.items()
        if node.get("parent_uid")
    }
    tree = PalaceTree(root_uid=str(root or ""), parents=MappingProxyType(parents))
    text_map = {str(uid): str(node.get("text") or "") for uid, node in nodes.items()}
    _TREE_CACHE[pid] = (doc, tree, text_map)
    if len(_TREE_CACHE) > _TREE_CACHE_LIMIT:
        _TREE_CACHE.popitem(last=False)
    return tree, text_map


def load_units(session: Session, unit_ids: list[str]) -> list[UnitMember]:
    if not unit_ids:
        return []
    placeholders = ",".join(f":u{i}" for i in range(len(unit_ids)))
    params = {f"u{i}": uid for i, uid in enumerate(unit_ids)}
    rows = session.execute(
        text(
            f"""
            SELECT u.id, u.palace_id, u.anchor_uid, u.node_uids_json
            FROM review_unit_states u JOIN palaces p ON p.id = u.palace_id
            WHERE u.id IN ({placeholders}) AND p.deleted_at IS NULL AND p.archived = 0
            """
        ),
        params,
    ).all()
    by_id = {
        str(r.id): UnitMember(
            unit_id=str(r.id),
            region=UnitRegion(
                palace_id=int(r.palace_id),
                anchor_uid=str(r.anchor_uid or ""),
                node_uids=tuple(str(n) for n in _json_list(r.node_uids_json) if n),
            ),
        )
        for r in rows
    }
    return [by_id[uid] for uid in unit_ids if uid in by_id]


def load_question_refs(session: Session, palace_ids: list[int]) -> list[QuestionRef]:
    if not palace_ids:
        return []
    ids = _in_clause(palace_ids)
    bindings: dict[int, set[str]] = {}
    for qid, _pid, node in session.execute(
        text(
            f"""
            SELECT b.question_id, b.palace_id, b.node_uid
            FROM palace_quiz_question_node_bindings b
            JOIN palace_quiz_questions q ON q.id = b.question_id
            WHERE q.palace_id IN ({ids}) AND q.deleted_at IS NULL AND b.palace_id = q.palace_id
            """
        )
    ).all():
        if node:
            bindings.setdefault(int(qid), set()).add(str(node))
    rows = session.execute(
        text(
            f"""
            SELECT id, palace_id, question_type, source_meta_json FROM palace_quiz_questions
            WHERE palace_id IN ({ids}) AND deleted_at IS NULL ORDER BY palace_id, id
            """
        )
    ).all()
    return [
        QuestionRef(
            id=int(r.id),
            palace_id=int(r.palace_id),
            kind=question_kind(r.question_type),
            is_ai=_source_kind(r.source_meta_json) == AI_SOURCE_KIND,
            own_nodes=frozenset(bindings.get(int(r.id), ())),
        )
        for r in rows
    ]


def load_question_history(
    session: Session, palace_ids: list[int], *, round_id: str, today: date
) -> dict[int, SeenRecord]:
    """每道题在其他轮次里的最近一次作答：距今第几个学习日、是否答对。

    本轮自己的作答不算（那是这一轮的进度，不能让刚答对的题从题池里消失）。
    """
    if not palace_ids:
        return {}
    rows = session.execute(
        text(
            f"""
            SELECT a.question_id, a.correct, a.answered_at
            FROM question_attempt a JOIN palace_quiz_questions q ON q.id = a.question_id
            WHERE q.palace_id IN ({_in_clause(palace_ids)}) AND q.deleted_at IS NULL
              AND a.correct IS NOT NULL AND (a.round_id IS NULL OR a.round_id != :rid)
            ORDER BY a.answered_at, a.id
            """
        ),
        {"rid": round_id},
    ).all()
    history: dict[int, SeenRecord] = {}
    for qid, correct, answered_at in rows:
        moment = answered_at if isinstance(answered_at, datetime) else _parse_time(answered_at)
        if moment is None:
            continue
        age = (today - DEFAULT_CALENDAR.study_day_of(moment)).days
        history[int(qid)] = SeenRecord(age_days=max(0, age), correct=bool(correct))
    return history


def _parse_time(raw: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(str(raw))
    except (TypeError, ValueError):
        return None


def plain_title(raw: str) -> str:
    """导图节点存的是富文本（``<p>…&nbsp;</p>``），标题要纯文字、一行。"""
    if "<" not in raw and "&" not in raw:
        return " ".join(raw.split())
    return " ".join(plain_editor_text(raw, fallback="").split())


def unit_title(unit: UnitMember, texts: dict[str, str], palace_title: str) -> str:
    anchor = plain_title(texts.get(unit.region.anchor_uid, ""))
    return anchor or palace_title


def live_palace_ids(session: Session, palace_ids: list[int]) -> list[int]:
    """只留没删、没归档的宫殿（保持原顺序）。轮次开好后才删的宫殿也要立刻从刷题流消失。"""
    if not palace_ids:
        return []
    alive = {
        int(r[0])
        for r in session.execute(
            text(
                f"SELECT id FROM palaces WHERE id IN ({_in_clause(palace_ids)})"
                " AND deleted_at IS NULL AND archived = 0"
            )
        ).all()
    }
    return [p for p in palace_ids if p in alive]


def load_flow_inputs(
    session: Session,
    *,
    scope: dict[str, Any],
    settings: PoolSettings,
    sprint_ids: list[int],
    skipped_palace_ids: tuple[int, ...],
    round_id: str = "",
    today: date | None = None,
    pinned_ids: frozenset[int] = frozenset(),
) -> FlowInputs:
    round_palaces = [int(p) for p in scope.get("palace_ids") or []]
    extra = [p for p in sprint_ids if p not in set(round_palaces)]
    palace_ids = live_palace_ids(session, round_palaces + extra)
    sprint_ids = [p for p in sprint_ids if p in set(palace_ids)]
    units = load_units(session, [str(u) for u in scope.get("review_unit_ids") or []])
    trees, texts = load_trees(session, palace_ids)
    questions = load_question_refs(session, palace_ids)
    palaces = load_palace_infos(session, palace_ids)
    roots = {pid: tree.root_uid for pid, tree in trees.items() if tree.root_uid}
    history = (
        load_question_history(session, palace_ids, round_id=round_id, today=today)
        if today is not None and settings.skip_recent_days > 0
        else {}
    )
    request = PoolRequest(
        palace_ids=palace_ids,
        questions=questions,
        units=[u.region for u in units],
        trees=trees,
        removed_palace_ids=frozenset(int(p) for p in scope.get("removed_palace_ids") or []),
        skipped_palace_ids=frozenset(skipped_palace_ids),
        whole_palace_ids=frozenset(sprint_ids),
        settings=settings,
        history=history,
        pinned_ids=pinned_ids,
    )
    return FlowInputs(
        request=request,
        units=units,
        roots=roots,
        palaces=palaces,
        unit_titles={
            u.unit_id: unit_title(
                u,
                texts.get(u.region.palace_id, {}),
                palaces.get(u.region.palace_id).title if u.region.palace_id in palaces else "",
            )
            for u in units
        },
        node_texts=texts,
        question_refs={q.id: q for q in questions},
    )


__all__ = ["FlowInputs", "KINDS", "PalaceInfo", "load_flow_inputs", "load_palace_infos"]
