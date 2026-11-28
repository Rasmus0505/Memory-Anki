import html
import json
import re
from html.parser import HTMLParser

from memory_anki.modules.produce.domain.export_schemas import ExportBundleRequest


class _TextParser(HTMLParser):
    def __init__(self, highlights: bool):
        super().__init__()
        self.parts: list[str] = []
        self.highlights = highlights
        self.marked: list[bool] = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1
        if self.hidden:
            return
        if tag in ("br", "div", "p", "li"):
            self.parts.append("\n")
        attributes = dict(attrs)
        marked = tag == "mark" or attributes.get("data-emphasis") == "highlight"
        if tag not in ("br", "img", "hr", "input"):
            self.marked.append(marked)
        if marked and self.highlights:
            self.parts.append("【重点：")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = max(0, self.hidden - 1)
            return
        if self.hidden:
            return
        if self.marked and self.marked.pop() and self.highlights:
            self.parts.append("】")
        if tag in ("div", "p", "li"):
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def plain_text(value, *, highlights: bool = False) -> str:
    text = str(value or "")
    if not re.search(r"</?[a-zA-Z][^>]*>", text):
        return html.unescape(text).strip()
    parser = _TextParser(highlights)
    parser.feed(text)
    return "\n".join(line.strip() for line in "".join(parser.parts).splitlines() if line.strip())


def map_nodes(document: dict, options, units: list[dict], notices: list[str]) -> list[dict]:
    root = document.get("root")
    if not isinstance(root, dict):
        notices.append("部分宫殿缺少完整导图，未生成导图内容。")
        return []
    states = {uid: unit for unit in units for uid in unit["node_uids"]}
    allowed = set(states) if options.mode == "matched_units" else None

    def walk(raw):
        data = raw.get("data") or {}
        uid = str(data.get("uid") or data.get("memoryAnkiId") or "").strip()
        children = [node for child in raw.get("children") or [] if isinstance(child, dict) for node in walk(child)]
        if allowed is not None and uid not in allowed and not children:
            return []
        if options.include_node_ids and not uid:
            raise ValueError("导图存在缺少真实节点 ID 的节点，请修复后再导出节点 ID。")
        node: dict = {"text": plain_text(data.get("text"), highlights=options.include_highlights), "children": children}
        note = plain_text(data.get("note"), highlights=options.include_highlights)
        if note:
            node["note"] = note
        if options.include_node_ids:
            node["node_id"] = uid
        if options.include_marks:
            node["permanent_mark"] = bool(data.get("permanentSplitMark") or data.get("permanent_split_mark"))
        if options.include_memory_state and uid in states:
            unit = states[uid]
            node["memory"] = {key: unit[key] for key in ("learned", "due", "weak", "rating", "due_date", "state_current")}
        return [node]

    return walk(root)


def question_payload(question: dict, options, node_names: dict) -> dict:
    result = {"id": question["id"], "type": question["export_type"], "stem": plain_text(question["stem"])}
    if options.include_options:
        result["options"] = question["options"]
    if options.include_answers:
        result["answer"] = question["answer_payload"]
    if options.include_analysis:
        result["analysis"] = plain_text(question["analysis"])
    if options.include_source:
        result["source"] = {"kind": question["export_source"], "metadata": question["source_meta"], "active_version": question["active_version_id"]}
    if options.include_attempt_stats:
        result["attempts"] = {key: question[key] for key in ("correct_count", "incorrect_count", "attempt_count", "latest_attempt", "last_wrong_attempt")}
    if options.include_bound_nodes:
        result["bound_nodes"] = [{**binding, "name": node_names.get((binding["palace_id"], binding["node_uid"]), "节点已不可用")} for binding in question["bindings"]]
    return result


def _value_text(value) -> str:
    if isinstance(value, str):
        return plain_text(value)
    if isinstance(value, list):
        return "；".join(_value_text(item) for item in value)
    if isinstance(value, dict):
        return "；".join(f"{key}: {_value_text(item)}" for key, item in value.items())
    if value is None:
        return "未记录"
    if isinstance(value, bool):
        return "是" if value else "否"
    return str(value)


def render_bundle(groups: list[dict], request: ExportBundleRequest) -> str:
    if request.format == "json":
        return json.dumps({"schema_version": 1, "prompt": request.prompt, "layout": request.layout, "palaces": groups}, ensure_ascii=False, indent=2)
    markdown = request.format == "markdown"
    lines = [request.prompt.strip(), ""] if request.prompt.strip() else []

    def heading(text: str, level: int):
        lines.extend([f"{'#' * level} {text}" if markdown else f"{'  ' * (level - 1)}{text}", ""])

    def nodes(items, depth=0):
        for node in items:
            suffix = f" [node_id: {node['node_id']}]" if "node_id" in node else ""
            if node.get("permanent_mark"):
                suffix += " [永久标记]"
            if "memory" in node:
                memory = node["memory"]
                status = "薄弱" if memory["weak"] else "已学习" if memory["learned"] else "尚未学习"
                suffix += f" [{status}{' · 待复习' if memory['due'] else ''}{' · 到期 ' + memory['due_date'] if memory['due_date'] else ''}]"
            lines.append(f"{'  ' * depth}- {node['text']}{suffix}")
            for note in node.get("note", "").splitlines():
                lines.append(f"{'  ' * (depth + 1)}备注：{note}")
            nodes(node["children"], depth + 1)

    def questions(items):
        for index, question in enumerate(items, 1):
            lines.append(f"{index}. {question['stem']}")
            for option in question.get("options") or []:
                lines.append(f"   {_value_text(option)}")
            for key, label in (("answer", "答案"), ("analysis", "解析"), ("source", "来源"), ("attempts", "作答统计"), ("bound_nodes", "绑定节点")):
                if key in question:
                    lines.append(f"   {label}：{_value_text(question[key])}")
            lines.append("")

    sections = ("mindmap", "questions") if request.layout == "maps_first" else ("both",)
    for section in sections:
        if section != "both":
            heading("思维导图" if section == "mindmap" else "配套题目", 1)
        previous = None
        for group in groups:
            has_map = "mindmap" in group
            has_questions = "questions" in group
            if section == "mindmap" and not has_map or section == "questions" and not has_questions:
                continue
            path = (group["subject"], group["chapter_path"])
            if path != previous:
                heading(group["subject"], 2 if section != "both" else 1)
                heading(group["chapter_path"], 3 if section != "both" else 2)
                previous = path
            heading(group["title"], 4 if section != "both" else 3)
            if has_map and section != "questions":
                nodes(group["mindmap"])
                lines.append("")
            if has_questions and section != "mindmap":
                if section == "both":
                    heading("配套题目", 4)
                questions(group["questions"])
    return "\n".join(lines).strip()
