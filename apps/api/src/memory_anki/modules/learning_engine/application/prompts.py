"""引擎 AI 任务的提示词（白皮书 3.1 / 5）。全部只依据用户自己的导图文字，不许引入外部知识。"""

from __future__ import annotations

import json
from typing import Any

from memory_anki.modules.study_engine.adaptive.model import ERROR_TYPES

ANALYST = (
    "你是严谨的学科知识工程师，负责把学习者自己的导图整理成“知识点 + 关系”的结构。\n"
    "铁律：只依据给出的导图文字，不补充导图里没有的知识；拿不准就不写。\n"
    "只返回一个合法 JSON 对象，不要任何解释、寒暄或 Markdown 代码围栏。"
)
CHECKER = (
    "你是考研命题质检员。逐题核查：答案是否唯一且正确、是否能在给出的导图原文里找到依据、"
    "选项是否同构、题干是否泄题。宁可错杀，不可放过。\n"
    "只返回一个合法 JSON 对象，不要任何解释或 Markdown 代码围栏。"
)

ERROR_HELP = {
    "memory_gap": "没记住（纯遗忘）",
    "confusion": "把相近概念搞混",
    "misattribution": "张冠李戴（把甲的主张安到乙头上）",
    "relation_flip": "因果 / 先后 / 条件关系颠倒",
    "qualifier_trap": "限定词 / 帽子错配（根本、首次、核心……）",
    "misread": "审题失误（否定题看成肯定题等）",
    "reasoning_gap": "推理链断了（情境题不会迁移）",
}
LADDER_HELP = "1 基础记忆（直接回忆）；2 对比关联（辨析相近点）；3 综合应用（多点组合 / 情境）；4 落地实践（迁移到新材料）"


def outline(nodes: list[tuple[str, int, str]]) -> tuple[str, dict[str, str]]:
    """(node_uid, 深度, 文字) → 带短编号的缩进大纲，和 短编号 → node_uid。"""
    lines, index = [], {}
    for i, (uid, depth, label) in enumerate(nodes, start=1):
        key = f"n{i}"
        index[key] = uid
        lines.append(f"{'  ' * depth}- [{key}] {label}")
    return "\n".join(lines), index


def points_prompt(palace_title: str, outline_text: str) -> str:
    return (
        f"宫殿《{palace_title}》的导图如下（方括号里是节点编号）：\n\n{outline_text}\n\n"
        "任务：把导图划分成“知识点”。一个知识点 = 考试时能被单独考查、需要单独记住或理解的一件事"
        "（一个概念 / 一条原理 / 一个人物的一项主张 / 一个事件 / 一组需要一起记的并列项）。\n"
        "要求：\n"
        "- 每个知识点列出它包含的节点编号（可以多个，通常是一个节点和它的细节子节点）；同一节点只属于一个知识点；\n"
        "- 纯结构性的标题节点（如“概述”“特点”）不单独成点，并进它下面的内容；\n"
        "- kind 取 fact（事实：人物主张 / 事件制度 / 年代出处 / 并列要点）/ concept（概念）/ process（方法程序、步骤）/ causal（原理规律、因果）；\n"
        "- behaviors 写 1–3 条“掌握了这个点，学习者能做到什么”（可检验的行为，如“能区分 X 与 Y”）。\n"
        '返回：{"points":[{"name":"…","kind":"concept","nodes":["n3","n4"],"behaviors":["…"]}]}'
    )


def edges_prompt(palace_title: str, points: list[dict[str, Any]], neighbors: list[dict[str, Any]]) -> str:
    own = "\n".join(f"[p{i}] {p['name']}" for i, p in enumerate(points, start=1))
    other = "\n".join(f"[x{i}] {p['name']}（{p['palace']}）" for i, p in enumerate(neighbors, start=1))
    return (
        f"宫殿《{palace_title}》的知识点：\n{own}\n\n"
        + (f"同一科目其他宫殿里可能相关的知识点：\n{other}\n\n" if other else "")
        + "任务：找出知识点之间真正重要的关系，平均每个点 1–2 条，宁缺毋滥。\n"
        "关系类型：\n"
        "- prereq_hard：不懂 A 就完全学不会 B（A 是 B 的硬前置）\n"
        "- prereq_soft：懂 A 会让 B 容易很多\n"
        "- confusable：A 和 B 考试时容易搞混\n"
        "- contrast：A 和 B 常被放在一起比较\n"
        "- causal：A 导致 / 推动了 B\n"
        "每条写一句不超过 20 字的理由。编号只能用上面出现过的 p 或 x 编号；至少一端是 p 编号。\n"
        '返回：{"edges":[{"src":"p1","dst":"p3","kind":"prereq_hard","reason":"…"}]}'
    )


def tag_prompt(points: list[dict[str, Any]], questions: list[dict[str, Any]]) -> str:
    plist = "\n".join(f"[p{i}] {p['name']}" for i, p in enumerate(points, start=1))
    qlist = "\n\n".join(_question_text(i, q) for i, q in enumerate(questions, start=1))
    errors = "；".join(f"{k} = {v}" for k, v in ERROR_HELP.items())
    return (
        f"知识点：\n{plist}\n\n题目：\n{qlist}\n\n"
        "任务：给每道题标注\n"
        "1. points：它考了哪些知识点，以及各自的分量（0–1，最主要的那个最大）；\n"
        f"2. ladder：题目层级（{LADDER_HELP}）；\n"
        f"3. traps：每个错误选项代表哪类错误（{errors}）。非选择题 traps 留空。\n"
        '返回：{"questions":[{"q":"q1","points":[{"p":"p2","w":0.7},{"p":"p5","w":0.3}],"ladder":2,'
        '"traps":{"B":"confusion","C":"misattribution"}}]}'
    )


def generate_prompt(palace_title: str, material: str, targets: list[dict[str, Any]], count: int) -> str:
    lines = []
    for i, t in enumerate(targets, start=1):
        extra = f"；学习者常犯：{t['error_label']}" if t.get("error_label") else ""
        lines.append(f"[p{i}] {t['name']}（目标层级 {t['ladder']}{extra}）")
    return (
        f"宫殿《{palace_title}》的导图原文：\n\n{material}\n\n"
        f"请围绕下面这些知识点出 {count} 道单选题（每个点至少 1 道，层级按标注）：\n"
        + "\n".join(lines)
        + "\n\n额外要求：\n"
        "- 每个错误选项都要标注它代表哪类错误（"
        + "、".join(ERROR_TYPES)
        + "），学习者常犯哪类错就重点设计哪类陷阱；\n"
        "- evidence 引用导图里能证明答案的原句（不超过 40 字）；\n"
        '返回：{"questions":[{"p":"p1","ladder":2,"stem":"…","options":["…","…","…","…"],"answer":"B",'
        '"traps":{"A":"confusion","C":"misattribution","D":"qualifier_trap"},"evidence":"…","trap":"…","exp":"…"}]}'
    )


def check_prompt(material: str, questions: list[dict[str, Any]]) -> str:
    qlist = "\n\n".join(_question_text(i, q, with_answer=True) for i, q in enumerate(questions, start=1))
    return (
        f"导图原文：\n\n{material}\n\n待检题目：\n{qlist}\n\n"
        "对每道题给出 pass（true / false）和一句话 note（不通过时写明原因）。\n"
        '返回：{"results":[{"q":"q1","pass":true,"note":""}]}'
    )


def _question_text(i: int, q: dict[str, Any], *, with_answer: bool = False) -> str:
    parts = [f"[q{i}] {q.get('stem', '')}"]
    for option in q.get("options") or []:
        parts.append(f"  {option.get('id')}. {option.get('text')}")
    if with_answer and q.get("answer"):
        parts.append(f"  答案：{q['answer']}")
    return "\n".join(parts)


def parse_json(raw: str) -> dict[str, Any]:
    """模型偶尔会包代码围栏或前后多话：取第一个 { 到最后一个 }。"""
    text = (raw or "").strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("模型没有返回 JSON")
    value = json.loads(text[start : end + 1])
    if not isinstance(value, dict):
        raise ValueError("模型返回的不是 JSON 对象")
    return value


__all__ = [
    "ANALYST",
    "CHECKER",
    "ERROR_HELP",
    "check_prompt",
    "edges_prompt",
    "generate_prompt",
    "outline",
    "parse_json",
    "points_prompt",
    "tag_prompt",
]
