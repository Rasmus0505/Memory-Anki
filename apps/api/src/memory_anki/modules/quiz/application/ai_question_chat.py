"""刷题流「AI 问」：针对一道题向 AI 提问、追问，并把对话存在服务器。

- 一段对话（thread）挂在一道题上；电脑和手机共用同一个后端，所以两边看到同一份历史。
- 每条用户消息可以附带「题目+选项」「宫殿导图」两类背景，正文由前端拼好发来。
  同一段对话里内容完全相同的背景只发给 AI 一次（后面标记为「已在对话中」），
  避免每次追问都重复塞一整张导图。
- 回答先占一行「生成中」，在后台任务里生成（见 ai_chat_jobs），边生成边写回正文；
  关掉面板、断线都不会停，只有用户点停止才以「已停止」保存已生成的部分，
  所以消息顺序永远正确，换设备打开也能看到进度。
"""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.palaces import PalaceQuizQuestion
from memory_anki.infrastructure.db._tables.quiz_ai_chat import QuizAiChatMessage, QuizAiChatThread
from memory_anki.infrastructure.llm import (
    OpenAICompatibleChatConfig,
    stream_chat_completion_text,
    stream_gemini_text,
)
from memory_anki.platform.application import (
    AiAllRelaysFailed,
    AiRuntimeProvider,
    ResolvedAiRuntime,
    record_call,
    relay_label,
    runtime_chain,
)

from .question_contracts import PalaceQuizNotFoundError, PalaceQuizValidationError

MAX_QUESTION_CHARS = 4_000
MAX_ATTACHMENT_CHARS = {"question": 20_000, "mindmap": 80_000}
ATTACHMENT_LABELS = {"question": "题目+选项", "mindmap": "宫殿导图"}
MAX_HISTORY_MESSAGES = 40
MAX_APPEND_CHARS = 20_000
# Socket read timeout: how long the model may stay completely silent before we give up.
REPLY_TIMEOUT_SECONDS = 180

STYLES = ("concise", "detailed")
DEFAULT_STYLE = "concise"

_BASE_RULES = (
    "通用要求：\n"
    "1. 用中文；先给结论再讲理由；不说客套话，不复述题目，不重复用户的话；\n"
    "2. 块里可以用 Markdown 的加粗、列表、短代码块；不要用表格（手机上会挤成一团）；\n"
    "3. 附了导图时，用「」引用导图里的节点原名，把讲解挂回用户自己的知识结构；"
    "导图里没有、但考试需要的点，标注「导图外补充」；\n"
    "4. 用户答错时：指出错在哪一步、他为什么会这样想、以后怎样一眼区分正确选项；\n"
    "5. 如果题目、答案或解析本身有错误，直接指出并说明依据；\n"
    "6. 不确定的内容明说不确定，不编造人物、年份、出处或页码；\n"
    "7. 追问时紧接上文回答，不要从头重讲。"
)

_BLOCK_PROTOCOL = (
    "输出格式（很重要，界面会按它渲染成卡片）：把回答分成若干「块」，每块格式如下，块之间空一行，块外不要写别的文字：\n"
    "::: 块名\n"
    "块内容（可用 Markdown 加粗、列表）\n"
    ":::\n"
    "可用的块名只有这些：\n"
    "- 结论：一两句话的直接答案，必须有，放第一个；\n"
    "- 选项：选择题逐项解析，每个选项一行，写成「- A｜✓｜理由」或「- B｜✗｜错在哪」（✓ 表示这一项正确/应选，✗ 表示错误/不选）；\n"
    "- 要点：分点讲理由或依据，每条一行，以「- 」开头，每条不要超过 50 字；\n"
    "- 错因：用户答错时，指出错在哪一步、为什么会这样想；\n"
    "- 对比：几个易混概念并排比较，每条一行，用「｜」隔开 2~3 个概念，写成「- **甲**：特点 ｜ **乙**：特点」；\n"
    "- 表格：多个对象在多个维度上的对照（如各学制的时间、地位、特征），用标准 Markdown 表格，"
    "首列是对象名，最多 5 列、8 行，单元格里只放短语；\n"
    "- 时间线：按时间或阶段先后的脉络，每条一行，写成「- 1902｜壬寅学制｜一句话说明」；\n"
    "- 导图：把这题挂回导图，写出相关节点原名，用「」括起来；\n"
    "- 口诀：一个记忆抓手（口诀、联想或画面），一两句；\n"
    "- 考法：这个考点常见的设问角度和陷阱；\n"
    "- 提醒：题目/答案/解析本身可能有误，或你不确定的地方。\n"
    "怎么选块：问「各个 X 的特征/区别」→ 先结论，再用表格（多维度）或对比（两三个）；"
    "问先后演变 → 时间线；选择题问「为什么选 B/其他选项错在哪」→ 选项。"
    "只写对这道题有用的块，没内容就不要写；换行必须用真正的换行，不要把多条内容挤在同一行。"
)

_STYLE_RULES = {
    "concise": (
        "回答风格：简洁（像老师在错题旁写的批注）。\n"
        "- 用到的块：结论 + 要点（最多 4 条，每条不超过 40 字），有用时再加口诀；答错时用错因代替要点；\n"
        "- 全文尽量不超过 250 字。用户说「详细点」时再展开。"
    ),
    "detailed": (
        "回答风格：讲透（像一对一答疑）。按这个顺序用块：结论 → 选项（选择题时）→ 要点（原理、依据、关键原文）→ 错因（答错时）"
        " → 表格/对比/时间线（按内容选最合适的）→ 导图（有导图时）→ 口诀 → 考法 → 提醒（如需要）。\n"
        "全文一般 500~900 字；某一块对这道题没有意义就跳过，不灌水。"
    ),
}

def build_system_prompt(*, style: str = DEFAULT_STYLE, location: dict[str, str] | None = None) -> str:
    location = location or {}
    subject = location.get("subject", "").strip()
    persona = f"{subject}考研辅导老师" if subject else "考研辅导老师"
    lines = [
        f"你是用户刷题备考时身边的{persona}。用户会给你一道题（题干、选项、正确答案、解析、他自己的作答），"
        "有时还会附上这道题所属记忆宫殿的思维导图（那是用户自己的知识笔记）。",
    ]
    where = " › ".join(
        part for part in (subject, location.get("chapter", "").strip(), location.get("palace", "").strip()) if part
    )
    if where:
        lines.append(f"用户当前学习位置：{where}。讲解时贴合这门课这一章的考查重点，不要扯到无关章节。")
    lines.append(_BLOCK_PROTOCOL)
    lines.append(_STYLE_RULES.get(style, _STYLE_RULES[DEFAULT_STYLE]))
    lines.append(_BASE_RULES)
    return "\n\n".join(lines)


# 默认（简洁）风格的完整系统提示词。
SYSTEM_PROMPT = build_system_prompt()


def _lookup_location(session: Session, palace_id: Any) -> dict[str, str]:
    """学科 › 章节 of a palace, so the teacher knows which course the question belongs to."""
    from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
    from memory_anki.infrastructure.db._tables.palaces import Palace

    try:
        palace = session.get(Palace, int(palace_id))
    except (TypeError, ValueError):
        return {}
    if palace is None:
        return {}
    chapter = session.get(Chapter, palace.primary_chapter_id) if palace.primary_chapter_id else None
    subject = session.get(Subject, chapter.subject_id) if chapter is not None else None
    found = {"subject": subject.name if subject else "", "chapter": chapter.name if chapter else ""}
    return {key: value for key, value in found.items() if value}


def _normalize_location(raw: Any) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    return {
        key: _clip(str(raw.get(key) or "").replace("\n", " "), 120)
        for key in ("subject", "chapter", "palace")
        if str(raw.get(key) or "").strip()
    }


@dataclass(frozen=True)
class AskPlan:
    thread_id: str
    assistant_message_id: int
    runtime: ResolvedAiRuntime
    messages: list[dict[str, str]]
    thread: dict[str, Any]
    user_message: dict[str, Any] | None
    # Ordered fallback chain (first = ``runtime``); empty means just ``runtime``.
    runtimes: tuple[ResolvedAiRuntime, ...] = ()
    style: str = DEFAULT_STYLE
    location: dict[str, str] = field(default_factory=dict)
    recorder: Any = None

    @property
    def chain(self) -> tuple[ResolvedAiRuntime, ...]:
        return self.runtimes or (self.runtime,)


def _iso(value: Any) -> str | None:
    return value.isoformat() if value else None


def _clip(text: str, limit: int) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _load_attachments(raw: str) -> list[dict[str, Any]]:
    try:
        value = json.loads(raw or "[]")
    except ValueError:
        return []
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def message_payload(row: QuizAiChatMessage) -> dict[str, Any]:
    return {
        "id": row.id,
        "thread_id": row.thread_id,
        "role": row.role,
        "content": row.content,
        "attachments": [
            {
                "kind": item.get("kind"),
                "label": item.get("label") or ATTACHMENT_LABELS.get(str(item.get("kind")), ""),
                "repeated": bool(item.get("repeated")),
                "chars": len(str(item.get("text") or "")) or int(item.get("chars") or 0),
            }
            for item in _load_attachments(row.attachments_json)
        ],
        "status": row.status,
        "model": row.model,
        "error": row.error,
        "created_at": _iso(row.created_at),
    }


def thread_payload(session: Session, row: QuizAiChatThread) -> dict[str, Any]:
    count = (
        session.query(func.count(QuizAiChatMessage.id))
        .filter(QuizAiChatMessage.thread_id == row.id)
        .scalar()
    )
    last = (
        session.query(QuizAiChatMessage)
        .filter(QuizAiChatMessage.thread_id == row.id, QuizAiChatMessage.role == "assistant")
        .order_by(QuizAiChatMessage.id.desc())
        .first()
    )
    return {
        "id": row.id,
        "question_id": row.question_id,
        "palace_id": row.palace_id,
        "palace_title": row.palace_title,
        "title": row.title,
        "question_stem": _clip(row.question_stem, 160),
        "message_count": int(count or 0),
        "last_reply_preview": _clip(last.content, 120) if last and last.content else "",
        "created_at": _iso(row.created_at),
        "updated_at": _iso(row.updated_at),
    }


def _get_thread_or_raise(session: Session, thread_id: str) -> QuizAiChatThread:
    row = session.get(QuizAiChatThread, str(thread_id or ""))
    if row is None:
        raise PalaceQuizNotFoundError("这段对话不存在或已被删除。")
    return row


def list_threads(
    session: Session,
    *,
    question_id: int | None = None,
    query: str = "",
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    q = session.query(QuizAiChatThread)
    if question_id is not None:
        q = q.filter(QuizAiChatThread.question_id == question_id)
    keyword = query.strip()
    if keyword:
        like = f"%{keyword}%"
        matching = session.query(QuizAiChatMessage.thread_id).filter(
            QuizAiChatMessage.content.like(like)
        )
        q = q.filter(
            or_(
                QuizAiChatThread.title.like(like),
                QuizAiChatThread.question_stem.like(like),
                QuizAiChatThread.palace_title.like(like),
                QuizAiChatThread.id.in_(matching),
            )
        )
    total = q.count()
    rows = (
        q.order_by(QuizAiChatThread.updated_at.desc())
        .offset(max(0, offset))
        .limit(max(1, min(limit, 200)))
        .all()
    )
    return {"items": [thread_payload(session, row) for row in rows], "total": total}


def get_thread(session: Session, thread_id: str) -> dict[str, Any]:
    row = _get_thread_or_raise(session, thread_id)
    messages = (
        session.query(QuizAiChatMessage)
        .filter(QuizAiChatMessage.thread_id == row.id)
        .order_by(QuizAiChatMessage.id.asc())
        .all()
    )
    return {**thread_payload(session, row), "messages": [message_payload(m) for m in messages]}


def delete_threads(
    session: Session,
    *,
    thread_ids: list[str] | None = None,
    question_id: int | None = None,
    delete_all: bool = False,
) -> int:
    q = session.query(QuizAiChatThread)
    if thread_ids:
        q = q.filter(QuizAiChatThread.id.in_([str(item) for item in thread_ids]))
    elif question_id is not None:
        q = q.filter(QuizAiChatThread.question_id == question_id)
    elif not delete_all:
        raise PalaceQuizValidationError("请指定要删除的对话。")
    ids = [row.id for row in q.all()]
    if not ids:
        return 0
    session.query(QuizAiChatMessage).filter(QuizAiChatMessage.thread_id.in_(ids)).delete(
        synchronize_session=False
    )
    session.query(QuizAiChatThread).filter(QuizAiChatThread.id.in_(ids)).delete(
        synchronize_session=False
    )
    session.commit()
    return len(ids)


def rewind_from_message(session: Session, message_id: int) -> dict[str, Any]:
    """撤回：删掉这条消息和它之后的所有消息（像 Claude 那样回到这一步之前）。
    一条消息都不剩时，整段对话也一起删掉。"""
    row = session.get(QuizAiChatMessage, int(message_id))
    if row is None:
        raise PalaceQuizNotFoundError("这条消息不存在或已被撤回。")
    thread_id = row.thread_id
    deleted = (
        session.query(QuizAiChatMessage)
        .filter(QuizAiChatMessage.thread_id == thread_id, QuizAiChatMessage.id >= row.id)
        .delete(synchronize_session=False)
    )
    left = (
        session.query(func.count(QuizAiChatMessage.id))
        .filter(QuizAiChatMessage.thread_id == thread_id)
        .scalar()
    )
    thread = session.get(QuizAiChatThread, thread_id)
    thread_deleted = not left
    if thread is not None:
        if thread_deleted:
            session.delete(thread)
        else:
            thread.updated_at = utc_now_naive()
    session.commit()
    return {"thread_id": thread_id, "deleted": int(deleted), "thread_deleted": thread_deleted}


def append_to_analysis(session: Session, *, question_id: int, text: str) -> dict[str, Any]:
    row = session.get(PalaceQuizQuestion, question_id)
    if row is None or row.deleted_at is not None:
        raise PalaceQuizNotFoundError("题目不存在或已删除。")
    body = str(text or "").strip()
    if not body:
        raise PalaceQuizValidationError("没有可追加的内容。")
    if len(body) > MAX_APPEND_CHARS:
        raise PalaceQuizValidationError("内容太长，请先删减再追加。")
    block = f"【AI 问答补充】\n{body}"
    current = (row.analysis or "").rstrip()
    row.analysis = f"{current}\n\n{block}" if current else block
    row.updated_at = utc_now_naive()
    session.commit()
    return {"question_id": row.id, "analysis": row.analysis}


def _normalize_attachments(raw: Any) -> list[dict[str, str]]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise PalaceQuizValidationError("attachments 必须是列表。")
    result: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "")
        if kind not in MAX_ATTACHMENT_CHARS or kind in seen:
            continue
        text = str(item.get("text") or "").strip()
        if not text:
            continue
        if len(text) > MAX_ATTACHMENT_CHARS[kind]:
            text = text[: MAX_ATTACHMENT_CHARS[kind]] + "\n…（内容过长，后面已截断）"
        seen.add(kind)
        label = _clip(str(item.get("label") or ATTACHMENT_LABELS[kind]), 120)
        result.append({"kind": kind, "label": label, "text": text})
    return result


def _user_turn_text(content: str, attachments: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for item in attachments:
        text = str(item.get("text") or "")
        if item.get("repeated") or not text:
            continue
        parts.append(f"【{item.get('label') or ATTACHMENT_LABELS.get(str(item.get('kind')), '背景')}】\n{text}")
    parts.append(f"【我的问题】\n{content}" if parts else content)
    return "\n\n".join(parts)


def _history_messages(rows: list[QuizAiChatMessage]) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = []
    for row in rows[-MAX_HISTORY_MESSAGES:]:
        if row.role == "user":
            messages.append(
                {"role": "user", "content": _user_turn_text(row.content, _load_attachments(row.attachments_json))}
            )
        elif row.content.strip():
            messages.append({"role": "assistant", "content": row.content})
    # Keep strict user/assistant alternation for providers that require it.
    merged: list[dict[str, str]] = []
    for message in messages:
        if merged and merged[-1]["role"] == message["role"]:
            merged[-1]["content"] += "\n\n" + message["content"]
        else:
            merged.append(dict(message))
    while merged and merged[0]["role"] != "user":
        merged.pop(0)
    return merged


def prepare_ask(session: Session, provider: AiRuntimeProvider, data: dict[str, Any]) -> AskPlan:
    """Validate, persist the user turn plus a placeholder reply, and build the model input."""
    retry = bool(data.get("retry"))
    content = str(data.get("message") or "").strip()
    if not retry and not content:
        raise PalaceQuizValidationError("请先输入想问的问题。")
    if len(content) > MAX_QUESTION_CHARS:
        raise PalaceQuizValidationError(f"问题太长了，请控制在 {MAX_QUESTION_CHARS} 字以内。")

    style = str(data.get("style") or DEFAULT_STYLE)
    if style not in STYLES:
        style = DEFAULT_STYLE
    location = _normalize_location(data.get("location"))
    palace_hint = data.get("palace_id")
    if palace_hint not in (None, ""):
        location = {**_lookup_location(session, palace_hint), **location}
    if str(data.get("palace_title") or "").strip() and "palace" not in location:
        location["palace"] = _clip(str(data["palace_title"]).replace("\n", " "), 120)
    route = data.get("route") if isinstance(data.get("route"), dict) else None
    effort = str(data.get("effort") or "") or None
    chain = tuple(runtime_chain(provider, route=route, effort=effort))
    runtime = chain[0]
    now = utc_now_naive()
    thread_id = str(data.get("thread_id") or "").strip()
    rows: list[QuizAiChatMessage] = []
    if thread_id:
        thread = _get_thread_or_raise(session, thread_id)
        rows = (
            session.query(QuizAiChatMessage)
            .filter(QuizAiChatMessage.thread_id == thread.id)
            .order_by(QuizAiChatMessage.id.asc())
            .all()
        )
    else:
        if retry:
            raise PalaceQuizValidationError("重试需要指定对话。")
        raw_question_id: Any = data.get("question_id")
        raw_palace_id: Any = data.get("palace_id")
        thread = QuizAiChatThread(
            id=str(uuid.uuid4()),
            question_id=int(raw_question_id) if raw_question_id not in (None, "") else None,
            palace_id=int(raw_palace_id) if raw_palace_id not in (None, "") else None,
            palace_title=_clip(str(data.get("palace_title") or ""), 200),
            title=_clip(content.replace("\n", " "), 60),
            question_stem=_clip(str(data.get("question_stem") or ""), 2_000),
            created_at=now,
            updated_at=now,
        )
        session.add(thread)
        # Messages reference the thread (FK enforced in production): insert it first.
        session.flush()

    for row in rows:
        if row.status == "streaming":
            row.status = "stopped"

    user_row: QuizAiChatMessage | None = None
    if retry:
        while rows and rows[-1].role == "assistant":
            session.delete(rows.pop())
        if not rows:
            raise PalaceQuizValidationError("这段对话里没有可以重试的问题。")
    else:
        raw_attachments = data.get("attachments")
        kept_repeated: list[dict[str, Any]] = []
        edit_id = data.get("edit_message_id")
        if edit_id not in (None, ""):
            # 编辑重发：这条消息和它之后的所有消息都撤掉，用新内容重新问；没传新背景就沿用原来的。
            target = next((row for row in rows if row.id == int(edit_id)), None)
            if target is None or target.role != "user":
                raise PalaceQuizValidationError("要编辑的消息不存在，或不是你发的消息。")
            old = _load_attachments(target.attachments_json)
            for row in rows[rows.index(target):]:
                session.delete(row)
            rows = rows[: rows.index(target)]
            if raw_attachments is None:
                raw_attachments = [item for item in old if item.get("text")]
                kept_repeated = [item for item in old if item.get("repeated")]
        sent_before = {
            (str(item.get("kind")), str(item.get("text") or ""))
            for row in rows
            if row.role == "user"
            for item in _load_attachments(row.attachments_json)
            if item.get("text")
        }
        attachments: list[dict[str, Any]] = list(kept_repeated)
        for item in _normalize_attachments(raw_attachments):
            if (item["kind"], item["text"]) in sent_before:
                attachments.append(
                    {"kind": item["kind"], "label": item["label"], "repeated": True, "chars": len(item["text"])}
                )
            else:
                attachments.append(item)
        user_row = QuizAiChatMessage(
            thread_id=thread.id,
            role="user",
            content=content,
            attachments_json=json.dumps(attachments, ensure_ascii=False),
            status="done",
            created_at=now,
        )
        session.add(user_row)
        rows.append(user_row)

    model_messages = _history_messages(rows)
    assistant_row = QuizAiChatMessage(
        thread_id=thread.id,
        role="assistant",
        content="",
        status="streaming",
        model=_clip(runtime.model, 120),
        created_at=utc_now_naive(),
    )
    session.add(assistant_row)
    thread.updated_at = utc_now_naive()
    session.commit()
    return AskPlan(
        thread_id=thread.id,
        assistant_message_id=assistant_row.id,
        runtime=runtime,
        messages=model_messages,
        thread=thread_payload(session, thread),
        user_message=message_payload(user_row) if user_row is not None else None,
        runtimes=chain,
        style=style,
        location=location,
        recorder=provider,
    )


def _stream_one(
    plan: AskPlan,
    runtime: ResolvedAiRuntime,
    *,
    instructions: str,
    on_thinking: Callable[[str], None] | None,
    on_status: Callable[[str], None] | None,
) -> Iterator[str]:
    level = getattr(runtime, "effort", None)
    level = level if level in ("low", "medium", "high") else "medium"
    if runtime.protocol == "gemini":
        transcript = "\n\n".join(
            f"{'用户' if m['role'] == 'user' else '老师'}：\n{m['content']}" for m in plan.messages
        )
        yield from stream_gemini_text(
            base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
            instruction=instructions, prompt=transcript, thinking=runtime.thinking_enabled,
            effort=level if runtime.thinking_enabled else None, response_mime_type=None,
            on_thought=on_thinking, on_status=on_status,
        )
        return
    payload = dict(runtime.extra_payload or {})
    if runtime.thinking_enabled:
        payload["reasoning_effort"] = level
    metadata: dict[str, Any] = {}
    if on_thinking is not None:
        metadata["on_reasoning"] = on_thinking
    yield from stream_chat_completion_text(
        config=OpenAICompatibleChatConfig(
            api_key=runtime.api_key, base_url=runtime.base_url, model=runtime.model,
            temperature=0.4 if runtime.supports_temperature else None,
            timeout_seconds=REPLY_TIMEOUT_SECONDS, max_retries=0,
        ),
        messages=[{"role": "system", "content": instructions}, *plan.messages],
        extra_payload=payload or None,
        stream_metadata=metadata,
    )


def _log_attempt(
    plan: AskPlan, info: dict[str, Any], produced: int, *, ok: bool, error: str = "", stopped: bool = False
) -> None:
    runtime = info["runtime"]
    record_call(
        plan.recorder, scene="ask", label=str(plan.thread.get("title") or ""),
        relay=relay_label(runtime), model=runtime.model, ok=ok,
        latency_ms=int((time.monotonic() - info["started"]) * 1000), error=error,
        prompt_chars=info["prompt_chars"], reply_chars=produced, attempt=info["attempt"], stopped=stopped,
    )


def iter_reply(
    plan: AskPlan,
    *,
    on_thinking: Callable[[str], None] | None = None,
    on_status: Callable[[str], None] | None = None,
    on_switch: Callable[[str], None] | None = None,
) -> Iterator[str]:
    """Yield answer text. ``on_thinking`` receives the model's reasoning text when the
    provider streams it, so a long think shows progress instead of a silent wait.

    If a relay fails before writing any answer text, the next relay takes over
    (``on_switch`` gets its name); once text has been shown, a failure is final.
    """
    base_instructions = build_system_prompt(style=plan.style, location=plan.location)
    prompt_chars = sum(len(m["content"]) for m in plan.messages)
    chain = plan.chain
    errors: list[tuple[str, BaseException]] = []
    for attempt, runtime in enumerate(chain, start=1):
        instructions = base_instructions
        if runtime.prompt_override:
            instructions += "\n" + runtime.prompt_override
        started = time.monotonic()
        produced = 0
        attempt_info = {"runtime": runtime, "attempt": attempt, "started": started, "prompt_chars": prompt_chars}

        try:
            for delta in _stream_one(
                plan, runtime, instructions=instructions, on_thinking=on_thinking, on_status=on_status
            ):
                if delta:
                    produced += len(delta)
                yield delta
        except GeneratorExit:
            _log_attempt(plan, attempt_info, produced, ok=True, stopped=True)
            raise
        except Exception as exc:  # noqa: BLE001 - maybe the next relay can answer
            _log_attempt(plan, attempt_info, produced, ok=False, error=str(exc))
            if produced:
                raise
            errors.append((relay_label(runtime), exc))
            if attempt < len(chain) and on_switch is not None:
                on_switch(relay_label(chain[attempt]))
            continue
        if not produced and attempt < len(chain):
            _log_attempt(plan, attempt_info, produced, ok=False, error="模型没有返回任何内容")
            errors.append((relay_label(runtime), ValueError("模型没有返回任何内容")))
            if on_switch is not None:
                on_switch(relay_label(chain[attempt]))
            continue
        _log_attempt(plan, attempt_info, produced, ok=bool(produced), error="" if produced else "模型没有返回任何内容")
        return
    if len(errors) == 1:
        raise errors[0][1]
    if errors:
        raise AiAllRelaysFailed(errors)


def save_partial(session_factory: Callable[[], Session], plan: AskPlan, *, content: str) -> None:
    """Progress snapshot while still generating; never touches a row that already finished."""
    session = session_factory()
    try:
        row = session.get(QuizAiChatMessage, plan.assistant_message_id)
        if row is not None and row.status == "streaming":
            row.content = content
            session.commit()
    finally:
        session.close()


def finish_reply(
    session_factory: Callable[[], Session],
    plan: AskPlan,
    *,
    content: str,
    status: str,
    error: str = "",
) -> dict[str, Any] | None:
    session = session_factory()
    try:
        row = session.get(QuizAiChatMessage, plan.assistant_message_id)
        if row is None:  # thread deleted while streaming
            return None
        row.content = content
        row.status = status
        row.error = error
        thread = session.get(QuizAiChatThread, plan.thread_id)
        if thread is not None:
            thread.updated_at = utc_now_naive()
        session.commit()
        return message_payload(row)
    finally:
        session.close()
