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
    build_openai_reasoning_payload,
    extract_usage_tokens,
    is_unsupported_param_error,
    stream_chat_completion_text,
    stream_gemini_text,
    strip_reasoning_params,
    supports_temperature_for_model,
)
from memory_anki.platform.application import (
    AiAllRelaysFailed,
    AiRuntimeProvider,
    ResolvedAiRuntime,
    record_call,
    relay_label,
    runtime_chain,
)

from .ai_chat_context import resolve_extra_attachments
from .question_contracts import PalaceQuizNotFoundError, PalaceQuizValidationError

MAX_QUESTION_CHARS = 4_000
MAX_ATTACHMENT_CHARS = {
    "question": 20_000,
    "mindmap": 80_000,
    "extra_mindmap": 16_000,
    "extra_question": 8_000,
    "note": 8_000,
    "auto_recall": 8_000,
}
ATTACHMENT_LABELS = {
    "question": "题目+选项",
    "mindmap": "本宫殿导图",
    "extra_mindmap": "其他宫殿导图",
    "extra_question": "参考题",
    "note": "补充笔记",
    "auto_recall": "智能关联",
}
MAX_HISTORY_MESSAGES = 40
MAX_APPEND_CHARS = 20_000
# Socket read timeout: how long the model may stay completely silent before we give up.
REPLY_TIMEOUT_SECONDS = 180

STYLES = ("concise", "balanced", "detailed")
DEFAULT_STYLE = "balanced"

_BASE_RULES = (
    "回答原则：\n"
    "1. 用通俗、精准、有洞察力的中文回答，像一位经验丰富的考研一对一名师在书桌旁给你讲题；先直给结论或点破核心困惑，不说客套话，不机械复述题干；\n"
    "2. 打破单一宫殿视野：除了当前题和本宫殿导图，你还可能收到学习者勾选或系统智能关联的【其他宫殿导图】【库内相关题】【学科知识目录】。"
    "当学习者提到「之前有道题」「另一个时期/概念怎么区分」时，优先对照这些真实素材点名对比，把跨章节的知识脉络打通；\n"
    "3. 附有导图时，用「」引用导图节点原名，把新理解挂回他自己的知识体系；导图里没有但考试高频的点，自然顺手补上并标注（导图外补充）；\n"
    "4. 学习者答错时，直接说清他为什么容易被误选项吸引、误选项和正解的精准分界线在哪里、下次看到什么关键词一眼锁定；\n"
    "5. 自然流畅地使用标准 Markdown 排版——该用一段话直说就用一段话，需要多维度对照时用简洁 Markdown 表格（最多 4~5 列、短语精炼），"
    "讲历史演变用时间脉络列表，需要强调记忆口诀或一句话抓手时用 `>` 引用块；绝不机械套固定模板，也不硬塞与当前问题无关的栏目；\n"
    "6. 如果题目、参考答案或解析本身有误或表述有争议，直接指出并给出依据；拿不准的史实、年份或出处坦诚说明，绝不编造；\n"
    "7. 追问时紧接上文推进，简短问题简短答，不要从头再背一遍。"
)

_STYLE_RULES = {
    "concise": (
        "当前风格：简洁。\n"
        "- 直击要害、少废话：先一句给结论，再用 2~4 条短句讲清最核心的区分点或错因；"
        "简单追问 2~3 句话即可答完，不展开铺陈。"
    ),
    "balanced": (
        "当前风格：自然（推荐）。\n"
        "- 篇幅随问题复杂度自适应：问一个词或一个年份就 3~5 句话讲透；问错因、多概念对比或跨时期脉络就自然展开，"
        "用表格/列表把易混边界讲清楚，顺手给一句好记的记忆抓手；不凑字数，也不强行截断。"
    ),
    "detailed": (
        "当前风格：讲透。\n"
        "- 像专题答疑一样彻底打通：先结论，再逐项拆解选项或错因，主动把相关概念/跨章节脉络用对比表或时间线串起来，"
        "挂回导图节点，点破考研常见设问陷阱，并给一个能长期记住的记忆抓手。"
    ),
}


def build_system_prompt(*, style: str = DEFAULT_STYLE, location: dict[str, str] | None = None) -> str:
    location = location or {}
    subject = location.get("subject", "").strip()
    persona = f"{subject}考研辅导老师" if subject else "考研辅导老师"
    lines = [
        f"你是用户刷题备考时身边的{persona}。你会收到当前题目（题干、选项、答案解析与作答记录）、"
        "本宫殿思维导图，以及学习者额外勾选或系统自动关联的其他宫殿导图与相关题库真题。",
    ]
    where = " › ".join(
        part for part in (subject, location.get("chapter", "").strip(), location.get("palace", "").strip()) if part
    )
    if where:
        lines.append(
            f"当前所在位置：{where}。以此为锚点回答，但需要跨宫殿、跨章节串联或对比其他真题时，主动打通说明，不必画地为牢。"
        )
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
    seen_keys: set[tuple[str, str]] = set()
    multi_allowed = {"extra_mindmap", "extra_question"}
    for item in raw:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "")
        if kind not in MAX_ATTACHMENT_CHARS:
            continue
        text = str(item.get("text") or "").strip()
        if not text:
            continue
        if len(text) > MAX_ATTACHMENT_CHARS[kind]:
            text = text[: MAX_ATTACHMENT_CHARS[kind]] + "\n…（内容过长，后面已截断）"
        label = _clip(str(item.get("label") or ATTACHMENT_LABELS[kind]), 120)
        dedup_key = (kind, label if kind in multi_allowed else "")
        if dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)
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
        if edit_id is not None and edit_id != "":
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
        incoming_attachments: list[Any] = list(raw_attachments) if isinstance(raw_attachments, list) else []
        extra_ctx = data.get("extra_context")
        if isinstance(extra_ctx, dict):
            extra_resolved = resolve_extra_attachments(
                session,
                current_palace_id=thread.palace_id,
                current_question_id=thread.question_id,
                user_message=content,
                question_stem=thread.question_stem or str(data.get("question_stem") or ""),
                palace_ids=extra_ctx.get("palace_ids") if isinstance(extra_ctx.get("palace_ids"), list) else None,
                question_ids=extra_ctx.get("question_ids") if isinstance(extra_ctx.get("question_ids"), list) else None,
                custom_note=str(extra_ctx.get("custom_note") or ""),
                auto_recall=bool(extra_ctx.get("auto_recall")),
            )
            incoming_attachments.extend(extra_resolved)
        for item in _normalize_attachments(incoming_attachments):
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


def _effective_effort(runtime: ResolvedAiRuntime) -> str:
    raw = str(getattr(runtime, "effort", "") or "").strip()
    if raw in ("off", "low", "medium", "high"):
        return raw
    return "medium" if runtime.thinking_enabled else "off"


def _stream_one(
    plan: AskPlan,
    runtime: ResolvedAiRuntime,
    *,
    instructions: str,
    on_thinking: Callable[[str], None] | None,
    on_status: Callable[[str], None] | None,
    stream_meta: dict[str, Any] | None = None,
) -> Iterator[str]:
    level = _effective_effort(runtime)
    if runtime.protocol == "gemini":
        transcript = "\n\n".join(
            f"{'用户' if m['role'] == 'user' else '老师'}：\n{m['content']}" for m in plan.messages
        )
        yield from stream_gemini_text(
            base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
            instruction=instructions, prompt=transcript, thinking=level != "off",
            effort=level if level != "off" else None, response_mime_type=None,
            on_thought=on_thinking, on_status=on_status,
        )
        return
    payload = build_openai_reasoning_payload(
        model=runtime.model,
        effort=level,
        base_extra=runtime.extra_payload,
    )
    payload["stream_options"] = {"include_usage": True}
    metadata: dict[str, Any] = stream_meta if stream_meta is not None else {}
    if on_thinking is not None:
        metadata["on_reasoning"] = on_thinking
    use_temp = supports_temperature_for_model(runtime.model, default=runtime.supports_temperature)
    config = OpenAICompatibleChatConfig(
        api_key=runtime.api_key, base_url=runtime.base_url, model=runtime.model,
        temperature=0.4 if use_temp else None,
        timeout_seconds=REPLY_TIMEOUT_SECONDS, max_retries=0,
    )
    messages = [{"role": "system", "content": instructions}, *plan.messages]
    produced_any = False
    try:
        for chunk in stream_chat_completion_text(
            config=config,
            messages=messages,
            extra_payload=payload or None,
            stream_metadata=metadata,
        ):
            produced_any = True
            yield chunk
    except Exception as exc:
        if not produced_any and payload and is_unsupported_param_error(exc):
            fallback_payload = strip_reasoning_params(payload)
            yield from stream_chat_completion_text(
                config=config,
                messages=messages,
                extra_payload=fallback_payload,
                stream_metadata=metadata,
            )
            return
        raise


def _log_attempt(
    plan: AskPlan, info: dict[str, Any], produced: int, *, ok: bool, error: str = "", stopped: bool = False
) -> None:
    runtime = info["runtime"]
    tokens = extract_usage_tokens(info.get("stream_meta", {}).get("usage"))
    record_call(
        plan.recorder, scene="ask", label=str(plan.thread.get("title") or ""),
        relay=relay_label(runtime), model=runtime.model, effort=_effective_effort(runtime), ok=ok,
        latency_ms=int((time.monotonic() - info["started"]) * 1000), error=error,
        prompt_chars=info["prompt_chars"], reply_chars=produced,
        reasoning_tokens=tokens.get("reasoning_tokens", 0),
        attempt=info["attempt"], stopped=stopped,
    )


def iter_reply(
    plan: AskPlan,
    *,
    on_thinking: Callable[[str], None] | None = None,
    on_status: Callable[[str], None] | None = None,
    on_switch: Callable[[str], None] | None = None,
    on_usage: Callable[[dict[str, Any]], None] | None = None,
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
        stream_meta: dict[str, Any] = {}
        attempt_info = {
            "runtime": runtime, "attempt": attempt, "started": started,
            "prompt_chars": prompt_chars, "stream_meta": stream_meta,
        }

        try:
            for delta in _stream_one(
                plan, runtime, instructions=instructions, on_thinking=on_thinking,
                on_status=on_status, stream_meta=stream_meta,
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
        if on_usage is not None:
            tokens = extract_usage_tokens(stream_meta.get("usage"))
            on_usage({"effort": _effective_effort(runtime), **tokens})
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
