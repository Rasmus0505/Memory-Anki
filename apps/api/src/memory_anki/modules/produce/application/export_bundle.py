import math
import re
from collections import defaultdict

from sqlalchemy.orm import Session

from memory_anki.core.time import local_day
from memory_anki.modules.content.api import read_export_documents
from memory_anki.modules.knowledge.api import read_export_hierarchy
from memory_anki.modules.memory.api import read_export_units
from memory_anki.modules.produce.domain.export_schemas import (
    ExportBundleRequest,
    ExportBundleResponse,
    ExportCatalogResponse,
    ExportStats,
)
from memory_anki.modules.quiz.api import (
    list_export_palace_ids_with_wrong_questions,
    read_export_questions,
)

from .export_renderers import map_nodes, plain_text, question_payload, render_bundle


def export_catalog(session: Session) -> ExportCatalogResponse:
    hierarchy = read_export_hierarchy(session)
    palaces = read_export_documents(session, documents=False)
    ids = [p["id"] for p in palaces]
    due = {u["palace_id"] for u in read_export_units(session, ids) if u["due"]}
    wrong = list_export_palace_ids_with_wrong_questions(session)
    return ExportCatalogResponse.model_validate({**hierarchy, "palaces": [{**p, "due": p["id"] in due, "wrong": p["id"] in wrong} for p in palaces]})


def _unit_matches(unit, filters):
    if filters.learning_status == "learned" and not unit["learned"]:
        return False
    if filters.learning_status == "unlearned" and unit["learned"]:
        return False
    return not filters.review_states or any(unit[state] for state in filters.review_states)


def _question_matches(question, filters):
    wrong = question["incorrect_count"] or 0
    if filters.question_status == "wrong" and not wrong:
        return False
    if filters.question_status == "unanswered" and question["answered"]:
        return False
    if filters.question_status == "marked" and not question["marked"]:
        return False
    if filters.wrong_band == "once" and wrong != 1:
        return False
    if filters.wrong_band == "repeated" and wrong < 2:
        return False
    if filters.wrong_band == "latest_wrong" and (question["latest_attempt"] or {}).get("correct") is not False:
        return False
    if filters.question_types and question["export_type"] not in filters.question_types:
        return False
    return filters.source == "all" or question["export_source"] == filters.source


def build_export_bundle(session: Session, request: ExportBundleRequest) -> ExportBundleResponse:
    catalog = read_export_hierarchy(session)
    chapters = {c["id"]: c for c in catalog["chapters"]}
    subjects = {s["id"]: s["name"] for s in catalog["subjects"]}
    chapter_scope = set(request.scope.chapter_ids)
    while True:
        expanded = chapter_scope | {c["id"] for c in chapters.values() if c["parent_id"] in chapter_scope}
        if expanded == chapter_scope:
            break
        chapter_scope = expanded
    palaces = read_export_documents(session, documents=False)
    palaces = [p for p in palaces if p["id"] in request.scope.palace_ids
               or chapter_scope.intersection(p["chapter_ids"])
               or set(request.scope.subject_ids).intersection(p["subject_ids"])
               or any(chapters.get(cid, {}).get("subject_id") in request.scope.subject_ids for cid in p["chapter_ids"])]
    ids = [p["id"] for p in palaces]
    documents = {p["id"]: p["document"] for p in read_export_documents(session, ids)}
    units = read_export_units(session, ids)
    matched_units = [unit for unit in units if _unit_matches(unit, request.filters)]
    units_by_palace = defaultdict(list)
    for unit in matched_units:
        units_by_palace[unit["palace_id"]].append(unit)
    memory_filtered = request.filters.learning_status != "all" or bool(request.filters.review_states)
    if memory_filtered:
        palaces = [p for p in palaces if p["id"] in units_by_palace]
    remaining = {p["id"] for p in palaces}
    questions = [q for q in read_export_questions(session, ids) if _question_matches(q, request.filters)]
    question_palaces = {}
    for question in questions:
        links = {b["palace_id"] for b in question["bindings"]} | {question["palace_id"]}
        if memory_filtered:
            member_uids = {pid: {uid for unit in units_by_palace[pid] for uid in unit["node_uids"]} for pid in remaining}
            links = {binding["palace_id"] for binding in question["bindings"]
                     if binding["node_uid"] in member_uids.get(binding["palace_id"], set())}
            if not question["bindings"] and question["palace_id"] in remaining:
                root = documents.get(question["palace_id"], {}).get("root", {}).get("data", {})
                if (root.get("uid") or root.get("memoryAnkiId")) in member_uids.get(question["palace_id"], set()):
                    links.add(question["palace_id"])
        question_palaces[question["id"]] = links & remaining
    if request.filters.only_palaces_with_matching_questions:
        hits = set().union(*question_palaces.values()) if question_palaces else set()
        palaces = [p for p in palaces if p["id"] in hits]
        remaining &= hits
    notices: list[str] = []
    if any(not u["state_current"] for u in units if u["palace_id"] in remaining):
        notices.append("部分复习单元尚无与当前导图匹配的状态，不会沿用过期成绩。")
    node_names: dict = {}

    def collect_names(raw, palace_id):
        if not isinstance(raw, dict):
            return
        data = raw.get("data") or {}
        uid = data.get("uid") or data.get("memoryAnkiId")
        if uid:
            node_names[(palace_id, uid)] = plain_text(data.get("text"))
        for child in raw.get("children") or []:
            collect_names(child, palace_id)

    for palace_id, document in documents.items():
        collect_names(document.get("root"), palace_id)
    groups = []
    used_questions = set()
    used_chapters = set()
    subject_order = {s["id"]: i for i, s in enumerate(catalog["subjects"])}
    chapter_order = {c["id"]: i for i, c in enumerate(catalog["chapters"])}
    for palace in palaces:
        candidates = sorted(palace["chapter_ids"], key=lambda cid: (cid not in chapter_scope, cid != palace["primary_chapter_id"], chapter_order.get(cid, 10**9)))
        chapter = chapters.get(candidates[0]) if candidates else None
        subject_id = chapter["subject_id"] if chapter else next(iter(palace["subject_ids"]), None)
        chapter_path: list[str] = []
        seen = set()
        current = chapter
        while current and current["id"] not in seen:
            seen.add(current["id"])
            chapter_path.insert(0, current["name"])
            used_chapters.add(current["id"])
            current = chapters.get(current["parent_id"])
        group = {
            "palace_id": palace["id"], "title": palace["title"],
            "subject": subjects.get(subject_id, "未归类学科"),
            "chapter_path": " / ".join(chapter_path) or "未归类章节",
            "sort": (subject_order.get(subject_id, 10**9), chapter_order.get(chapter["id"], 10**9) if chapter else 10**9),
        }
        if request.content.mindmap.enabled:
            group["mindmap"] = map_nodes(documents.get(palace["id"], {}), request.content.mindmap, units_by_palace[palace["id"]], notices)
        groups.append(group)
    groups.sort(key=lambda group: group["sort"])
    for group in groups:
        group.pop("sort")
        if request.content.questions.enabled:
            group["questions"] = []
            for question in questions:
                if question["id"] not in used_questions and group["palace_id"] in question_palaces[question["id"]]:
                    group["questions"].append(question_payload(question, request.content.questions, node_names))
                    used_questions.add(question["id"])
    content = render_bundle(groups, request) if groups else ""
    cjk = len(re.findall(r"[\u3400-\u9fff]", content))
    stats = ExportStats(chapter_count=len(used_chapters), palace_count=len(groups),
                        unit_count=sum(len(units_by_palace[p["id"]]) for p in palaces),
                        question_count=len(used_questions), char_count=len(content),
                        estimated_tokens=math.ceil(cjk + (len(content) - cjk) / 4))
    title = (groups[0]["subject"] + "-" + groups[0]["chapter_path"]) if groups else "复制导出"
    kind = "导图与题目" if request.content.mindmap.enabled and request.content.questions.enabled else "导图" if request.content.mindmap.enabled else "题目"
    if request.filters.question_status == "wrong":
        kind = kind.replace("题目", "错题")
    title = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", title)[:80].strip(". ")
    extension = {"markdown": "md", "text": "txt", "json": "json"}[request.format]
    truncated = request.response_mode == "preview" and len(content) > 30000
    return ExportBundleResponse(content=content[:30000] if truncated else content,
                                stats=stats, suggested_filename=f"{title}-{kind}-{local_day():%Y%m%d}.{extension}",
                                truncated=truncated, notices=list(dict.fromkeys(notices)))
