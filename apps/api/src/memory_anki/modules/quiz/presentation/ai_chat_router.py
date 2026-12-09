"""刷题流「AI 问」接口：后台生成 + 流式推送（可断开重连、只有点停止才停）、对话历史的查看与删除、把回答追加到题目解析。"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.infrastructure.llm import (
    OpenAICompatibleError,
    OpenAICompatibleHttpError,
    OpenAICompatibleNetworkError,
    OpenAICompatibleProtocolError,
)
from memory_anki.modules.quiz.application import ai_chat_context as chat_context
from memory_anki.modules.quiz.application import ai_chat_jobs as jobs
from memory_anki.modules.quiz.application import ai_question_chat as chat
from memory_anki.modules.quiz.application.question_contracts import (
    PalaceQuizNotFoundError,
    PalaceQuizValidationError,
)
from memory_anki.modules.settings.api import SettingsAiRuntimeProvider
from memory_anki.platform.application import AiAllRelaysFailed

router = APIRouter(tags=["quiz_ai_chat"])
# Tests run the job on the request thread so the whole reply is in the response body.
RUN_JOBS_INLINE = False


def _http_error(error: Exception) -> HTTPException:
    if isinstance(error, PalaceQuizNotFoundError):
        return HTTPException(status_code=404, detail=str(error))
    if isinstance(error, ValueError):
        return HTTPException(status_code=400, detail=str(error) or "请求参数不正确。")
    raise error


def _sse(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


_SECRETISH = re.compile(r"(sk-[A-Za-z0-9_\-]{6,}|Bearer\s+\S+|[A-Za-z0-9_\-]{32,})")

_HTTP_HINTS = {
    400: "请求被拒绝，多半是模型名不对或这个模型不支持当前参数",
    401: "密钥无效或已过期",
    402: "账户余额不足",
    403: "没有权限使用这个模型",
    404: "地址或模型名不存在，检查中转站地址是否要带 /v1",
    408: "中转站等上游超时",
    413: "这次发送的内容太长（可以关掉「附带本宫殿导图」再试）",
    429: "请求太频繁或额度用完了",
    500: "中转站内部错误",
    502: "中转站连不上上游模型",
    503: "模型暂时不可用或过载",
    504: "中转站等上游超时",
    524: "中转站等上游超时",
}


def _redact(text: str, secret: str | tuple[str, ...] = "") -> str:
    for item in (secret,) if isinstance(secret, str) else secret:
        if item:
            text = text.replace(item, "***")
    return _SECRETISH.sub("***", text)


def _provider_message(body: str) -> str:
    """Only the provider's own short error message from a JSON body — never the raw body."""
    try:
        data = json.loads(body)
    except (TypeError, ValueError):
        return ""
    candidates: list[Any] = []
    if isinstance(data, dict):
        error = data.get("error")
        if isinstance(error, dict):
            candidates.append(error.get("message"))
        candidates += [error, data.get("message"), data.get("detail")]
    for item in candidates:
        if isinstance(item, str) and item.strip():
            return item.strip()[:200]
    return ""


def _friendly_error(exc: BaseException, *, secret: str | tuple[str, ...] = "") -> str:
    """A reason the user can act on: what failed, why if we know, and where to fix it."""
    where = "可以在「设置 → AI」检查中转站地址、密钥和模型名后重试。"
    if isinstance(exc, AiAllRelaysFailed):
        lines = [f"已依次试了 {len(exc.errors)} 个中转站，都没答上来："]
        for name, inner in exc.errors:
            reason = _friendly_error(inner, secret=secret).split("\n")[0].replace(where, "").strip()
            lines.append(f"· {name}：{reason}")
        lines.append("可以在「设置 → AI → 调用记录」看每次的详情，或稍后重试。")
        return "\n".join(lines)
    if isinstance(exc, OpenAICompatibleHttpError):
        hint = _HTTP_HINTS.get(exc.status_code) or ("中转站出错" if exc.status_code >= 500 else "请求被拒绝")
        said = _redact(_provider_message(exc.response_body), secret)
        return f"AI 服务返回 HTTP {exc.status_code}：{hint}。" + (f"\n对方说：{said}" if said else "") + f"\n{where}"
    if isinstance(exc, OpenAICompatibleNetworkError):
        reason = _redact(exc.reason, secret)
        if "timed out" in reason.lower() or "timeout" in reason.lower():
            return (
                f"等了 {chat.REPLY_TIMEOUT_SECONDS} 秒模型都没有任何输出（超时）。"
                "可能是中转站拥堵或模型思考太久，稍后点重试；一直这样就换个模型。"
            )
        return f"连不上 AI 服务：{reason[:160]}。{where}"
    if isinstance(exc, OpenAICompatibleProtocolError):
        code = f"（{exc.code}）" if exc.code else ""
        return f"AI 返回的内容有问题{code}：{_redact(str(exc), secret)[:200]}"
    if isinstance(exc, OpenAICompatibleError):  # Gemini errors carry fixed, safe Chinese messages
        return f"{_redact(str(exc), secret)[:240]}\n{where}"
    if isinstance(exc, TimeoutError):
        return f"等了 {chat.REPLY_TIMEOUT_SECONDS} 秒模型都没有任何输出（超时），请稍后重试。"
    return f"AI 回答失败（{exc.__class__.__name__}），请稍后重试。"


def _sse_stream(job: jobs.ReplyJob) -> Iterator[str]:
    # The browser leaving only ends this stream; the job keeps generating.
    for event, payload in job.iter_events():
        yield _sse(event, payload)


_SSE_HEADERS = {"Cache-Control": "no-cache, no-store, must-revalidate", "X-Accel-Buffering": "no"}


@router.post("/quiz-ai-chat/ask")
def api_quiz_ai_chat_ask(data: dict = Body(...), s: Session = Depends(session_dep)):
    bind = s.get_bind()
    thread_id = str(data.get("thread_id") or "").strip()
    if thread_id and jobs.live_job_for_thread(thread_id) is not None:
        s.close()
        raise HTTPException(status_code=409, detail="这段对话上一条回答还在生成，等它答完或先点停止。")
    try:
        plan = chat.prepare_ask(s, SettingsAiRuntimeProvider(s), data)
    except (PalaceQuizNotFoundError, ValueError) as exc:
        s.rollback()
        raise _http_error(exc) from exc
    finally:
        s.close()
    secret = tuple(str(getattr(runtime, "api_key", "") or "") for runtime in plan.chain)
    job = jobs.start(
        plan,
        lambda: Session(bind),
        friendly_error=lambda exc: _friendly_error(exc, secret=secret),
        run_inline=RUN_JOBS_INLINE,
    )
    return StreamingResponse(_sse_stream(job), media_type="text/event-stream", headers=_SSE_HEADERS)


@router.get("/quiz-ai-chat/replies/{message_id}/stream")
def api_quiz_ai_chat_reply_stream(message_id: int):
    """Reattach to a reply still generating in the background (replays what is already there)."""
    job = jobs.get_job(message_id)
    if job is None:
        raise HTTPException(status_code=404, detail="这条回答已经不在生成了。")
    return StreamingResponse(_sse_stream(job), media_type="text/event-stream", headers=_SSE_HEADERS)


@router.post("/quiz-ai-chat/replies/{message_id}/stop")
def api_quiz_ai_chat_reply_stop(message_id: int, s: Session = Depends(session_dep)):
    bind = s.get_bind()
    s.close()
    message = jobs.stop(message_id, lambda: Session(bind))
    return {"stopped": message is not None, "message": message}


@router.get("/quiz-ai-chat/threads")
def api_quiz_ai_chat_threads(
    question_id: int | None = Query(default=None),
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    s: Session = Depends(session_dep),
):
    return chat.list_threads(s, question_id=question_id, query=q, limit=limit, offset=offset)


@router.get("/quiz-ai-chat/threads/{thread_id}")
def api_quiz_ai_chat_thread(thread_id: str, s: Session = Depends(session_dep)):
    try:
        detail = chat.get_thread(s, thread_id)
    except PalaceQuizNotFoundError as exc:
        raise _http_error(exc) from exc
    for message in detail["messages"]:
        # live = still generating in the background; the browser can reattach to it.
        message["live"] = message["status"] == "streaming" and jobs.is_live(message["id"])
    return detail


@router.delete("/quiz-ai-chat/threads/{thread_id}")
def api_quiz_ai_chat_delete_thread(thread_id: str, s: Session = Depends(session_dep)):
    return {"deleted": chat.delete_threads(s, thread_ids=[thread_id])}


@router.post("/quiz-ai-chat/threads/delete")
def api_quiz_ai_chat_delete_threads(data: dict = Body(...), s: Session = Depends(session_dep)):
    raw_ids = data.get("thread_ids")
    raw_question_id: Any = data.get("question_id")
    try:
        deleted = chat.delete_threads(
            s,
            thread_ids=[str(item) for item in raw_ids] if isinstance(raw_ids, list) and raw_ids else None,
            question_id=int(raw_question_id) if raw_question_id not in (None, "") else None,
            delete_all=bool(data.get("all")),
        )
    except (PalaceQuizValidationError, ValueError) as exc:
        raise _http_error(exc) from exc
    return {"deleted": deleted}


@router.delete("/quiz-ai-chat/messages/{message_id}")
def api_quiz_ai_chat_withdraw(message_id: int, s: Session = Depends(session_dep)):
    """撤回：这条消息和它之后的消息一起删掉。这段对话还在生成时不允许，先停止。"""
    row = s.get(chat.QuizAiChatMessage, message_id)
    if row is not None and jobs.live_job_for_thread(row.thread_id) is not None:
        raise HTTPException(status_code=409, detail="这段对话还在生成，先点停止再撤回。")
    try:
        return chat.rewind_from_message(s, message_id)
    except PalaceQuizNotFoundError as exc:
        raise _http_error(exc) from exc


@router.get("/quiz-ai-chat/context-picker")
def api_quiz_ai_chat_context_picker(
    palace_id: int | None = Query(default=None),
    question_id: int | None = Query(default=None),
    q: str = Query(default="", max_length=120),
    kind: str = Query(default="all", max_length=20),
    limit: int = Query(default=12, ge=1, le=25),
    s: Session = Depends(session_dep),
):
    """为「+ 加参考」提供推荐（同章宫殿、同宫殿相关题）或全库关键词搜索。"""
    return chat_context.search_context_picker(
        s,
        palace_id=palace_id,
        question_id=question_id,
        query=q,
        kind=kind if kind in ("all", "palace", "question") else "all",
        limit=limit,
    )


@router.post("/quiz-ai-chat/append-analysis")
def api_quiz_ai_chat_append_analysis(data: dict = Body(...), s: Session = Depends(session_dep)):
    try:
        return chat.append_to_analysis(
            s, question_id=int(data.get("question_id") or 0), text=str(data.get("text") or "")
        )
    except (PalaceQuizNotFoundError, ValueError) as exc:
        raise _http_error(exc) from exc
