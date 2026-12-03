"""章节地图：学科 → 章节 → 宫殿 → 单元，带题数、已做、错题和本轮评分。

服务器一次算好，前端只渲染；分批勾选、补漏待补、自动评分都读这一份。
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from memory_anki.modules.study_engine.quiz_units import rate_unit, unit_question_ids

from .quiz_flow_inputs import FlowInputs


def _results(states: Mapping[int, Mapping[str, Any]]) -> dict[int, bool]:
    return {
        qid: bool(state.get("correct"))
        for qid, state in states.items()
        if state.get("resolved") is True and isinstance(state.get("correct"), bool)
    }


def build_map(
    inputs: FlowInputs,
    *,
    pool_question_ids: list[int],
    states: Mapping[int, Mapping[str, Any]],
    strict: bool,
    remediated_unit_ids: set[str],
    synced_ratings: Mapping[str, int],
) -> dict[str, Any]:
    pool_refs = [inputs.question_refs[q] for q in pool_question_ids if q in inputs.question_refs]
    per_unit = unit_question_ids(inputs.units, pool_refs, inputs.roots)
    results = _results(states)
    unit_rows: dict[int, list[dict[str, Any]]] = {}
    unit_results: list[dict[str, Any]] = []
    for unit in inputs.units:
        qids = per_unit.get(unit.unit_id, [])
        outcome = rate_unit(
            unit.unit_id,
            qids,
            results,
            strict=strict,
            remediated=unit.unit_id in remediated_unit_ids,
        )
        row = {
            "unit_id": unit.unit_id,
            "palace_id": unit.region.palace_id,
            "anchor_uid": unit.region.anchor_uid,
            "node_uids": list(unit.region.node_uids),
            "title": inputs.unit_titles.get(unit.unit_id, ""),
            "question_ids": qids,
            "answered": outcome.answered if outcome else 0,
            "wrong": outcome.wrong if outcome else 0,
            "rating": outcome.rating if outcome else None,
            "ready": bool(outcome and outcome.ready),
            "synced_rating": synced_ratings.get(unit.unit_id),
        }
        unit_rows.setdefault(unit.region.palace_id, []).append(row)
        unit_results.append(row)

    palace_questions: dict[int, list[int]] = {}
    for qid in pool_question_ids:
        ref = inputs.question_refs.get(qid)
        if ref is not None:
            palace_questions.setdefault(ref.palace_id, []).append(qid)

    subjects: dict[Any, dict[str, Any]] = {}
    order = inputs.request.palace_ids
    for index, palace_id in enumerate(order):
        info = inputs.palaces.get(palace_id)
        if info is None:
            continue
        qids = palace_questions.get(palace_id, [])
        subject = subjects.setdefault(
            info.subject_id or 0,
            {
                "subject_id": info.subject_id,
                "name": info.subject_name,
                "color": info.subject_color,
                "order": info.subject_order,
                "chapters": {},
            },
        )
        chapter = subject["chapters"].setdefault(
            info.chapter_id or 0,
            {
                "chapter_id": info.chapter_id,
                "name": info.chapter_name or info.title,
                "order": info.chapter_order,
                "palaces": [],
            },
        )
        chapter["palaces"].append(
            {
                "palace_id": palace_id,
                "title": info.title,
                "order": index,
                "question_ids": qids,
                "answered": sum(1 for q in qids if q in results),
                "wrong": sum(1 for q in qids if results.get(q) is False),
                # 单元只在 map.units 里发一份；这里只给 id，前端按 id 挂回去（原来整份发两遍，占了一半体积）。
                "unit_ids": [u["unit_id"] for u in unit_rows.get(palace_id, [])],
                "sprint": palace_id in inputs.request.whole_palace_ids,
                "skipped": palace_id in inputs.request.skipped_palace_ids,
            }
        )
    tree = []
    for subject in sorted(subjects.values(), key=lambda s: (s["order"], str(s["name"]))):
        chapters = sorted(
            subject.pop("chapters").values(), key=lambda c: (c["order"], str(c["name"]))
        )
        tree.append({**subject, "chapters": chapters})
    question_nodes = {str(ref.id): sorted(ref.own_nodes) for ref in pool_refs if ref.own_nodes}
    return {
        "subjects": tree,
        "units": unit_results,
        "roots": {str(pid): uid for pid, uid in inputs.roots.items()},
        "question_nodes": question_nodes,
    }
