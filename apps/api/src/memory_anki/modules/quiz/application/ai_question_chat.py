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
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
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
from memory_anki.platform.application import AiRuntimeProvider, ResolvedAiRuntime

from .question_contracts import PalaceQuizNotFoundError, PalaceQuizValidationError

MAX_QUESTION_CHARS = 4_000
MAX_ATTACHMENT_CHARS = {"question": 20_000, "mindmap": 80_000}
ATTACHMENT_LABELS = {"question": "题目+选项", "mindmap": "宫殿导图"}
MAX_HISTORY_MESSAGES = 40
MAX_APPEND_CHARS = 20_000
# Socket read timeout: how long the model may stay completely silent before we give up.
REPLY_TIMEOUT_SECONDS = 180

SYSTEM_PROMPT = (
    "你是用户刷题时身边的学习助教。用户会给你一道题（题干、选项、正确答案、解析、他自己的作答），"
    "有时还会附上这道题所属记忆宫殿的思维导图（那是用户自己的知识笔记）。\n"
    "回答要求：\n"
    "1. 用中文，先给结论再讲理由，简洁、分点，不说客套话；\n"
    "2. 可以用 Markdown 的加粗、列表、短代码块，不要用宽表格；\n"
    "3. 有导图时，尽量把讲解对应到导图里的具体节点，帮用户把这道题挂回自己的知识结构；\n"
    "4. 用户答错时，指出他错在哪一步、为什么会这样想，以及怎样区分正确选项；\n"
    "5. 如果你认为题目、答案或解析本身有错误，直接指出并说明依据；\n"
    "6. 不确定的内容要明说不确定，不要编造。"
)


@dataclass(frozen=True)
class AskPlan:
    thread_id: str
    assistant_message_id: int
    runtime: ResolvedAiRuntime
    messages: list[dict[str, str]]
    thread: dict[str, Any]
    user_message: dict[str, Any] | None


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

    runtime = provider.resolve()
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
        sent_before = {
            (str(item.get("kind")), str(item.get("text") or ""))
            for row in rows
            if row.role == "user"
            for item in _load_attachments(row.attachments_json)
            if item.get("text")
        }
        attachments: list[dict[str, Any]] = []
        for item in _normalize_attachments(data.get("attachments")):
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
    )


def iter_reply(
    plan: AskPlan,
    *,
    on_thinking: Callable[[str], None] | None = None,
    on_status: Callable[[str], None] | None = None,
) -> Iterator[str]:
    """Yield answer text. ``on_thinking`` receives the model's reasoning text when the
    provider streams it, so a long think shows progress instead of a silent wait."""
    runtime = plan.runtime
    instructions = SYSTEM_PROMPT
    if runtime.prompt_override:
        instructions += "\n" + runtime.prompt_override
    if runtime.protocol == "gemini":
        transcript = "\n\n".join(
            f"{'用户' if m['role'] == 'user' else '助教'}：\n{m['content']}" for m in plan.messages
        )
        yield from stream_gemini_text(
            base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
            instruction=instructions, prompt=transcript, thinking=runtime.thinking_enabled,
            effort=None, response_mime_type=None,
            on_thought=on_thinking, on_status=on_status,
        )
        return
    payload = dict(runtime.extra_payload or {})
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
