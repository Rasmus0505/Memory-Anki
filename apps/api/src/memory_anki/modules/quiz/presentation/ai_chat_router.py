"""刷题流「AI 问」接口：流式提问、对话历史的查看与删除、把回答追加到题目解析。"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable, Iterator
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.infrastructure.llm import GeminiUpstreamError, OpenAICompatibleError
from memory_anki.modules.quiz.application import ai_question_chat as chat
from memory_anki.modules.quiz.application.question_contracts import (
    PalaceQuizNotFoundError,
    PalaceQuizValidationError,
)
from memory_anki.modules.settings.api import SettingsAiRuntimeProvider

router = APIRouter(tags=["quiz_ai_chat"])
logger = logging.getLogger(__name__)


def _http_error(error: Exception) -> HTTPException:
    if isinstance(error, PalaceQuizNotFoundError):
        return HTTPException(status_code=404, detail=str(error))
    if isinstance(error, ValueError):
        return HTTPException(status_code=400, detail=str(error) or "请求参数不正确。")
    raise error


def _sse(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _friendly_error(exc: Exception) -> str:
    if isinstance(exc, GeminiUpstreamError):
        return f"AI 服务返回错误：{exc}"
    if isinstance(exc, OpenAICompatibleError):
        # Never surface provider response bodies or credentials to the browser.
        return "AI 回答失败，请检查「设置 → AI」里的中转站地址、密钥和模型名后重试。"
    return "AI 回答失败，请稍后重试。"


def _stream(plan: chat.AskPlan, new_session: Callable[[], Session]) -> Iterator[str]:
    parts: list[str] = []
    try:
        yield _sse(
            "meta",
            {
                "thread": plan.thread,
                "user_message": plan.user_message,
                "assistant_message_id": plan.assistant_message_id,
            },
        )
        try:
            for delta in chat.iter_reply(plan):
                if delta:
                    parts.append(delta)
                    yield _sse("delta", {"text": delta})
        except GeneratorExit:
            raise
        except Exception as exc:  # noqa: BLE001 - mapped to a friendly message below
            logger.warning("quiz ai chat failed: %s", exc.__class__.__name__)
            detail = _friendly_error(exc)
            message = chat.finish_reply(
                new_session, plan, content="".join(parts), status="error", error=detail
            )
            yield _sse("error", {"detail": detail, "message": message})
            return
        message = chat.finish_reply(new_session, plan, content="".join(parts).strip(), status="done")
        yield _sse("done", {"message": message})
    except GeneratorExit:
        # Client pressed 停止 or the connection dropped: keep what we have.
        chat.finish_reply(new_session, plan, content="".join(parts).strip(), status="stopped")
        raise


@router.post("/quiz-ai-chat/ask")
def api_quiz_ai_chat_ask(data: dict = Body(...), s: Session = Depends(session_dep)):
    bind = s.get_bind()
    try:
        plan = chat.prepare_ask(s, SettingsAiRuntimeProvider(s), data)
    except (PalaceQuizNotFoundError, ValueError) as exc:
        s.rollback()
        raise _http_error(exc) from exc
    finally:
        s.close()
    return StreamingResponse(
        _stream(plan, lambda: Session(bind)),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "X-Accel-Buffering": "no",
        },
    )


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
        return chat.get_thread(s, thread_id)
    except PalaceQuizNotFoundError as exc:
        raise _http_error(exc) from exc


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


@router.post("/quiz-ai-chat/append-analysis")
def api_quiz_ai_chat_append_analysis(data: dict = Body(...), s: Session = Depends(session_dep)):
    try:
        return chat.append_to_analysis(
            s, question_id=int(data.get("question_id") or 0), text=str(data.get("text") or "")
        )
    except (PalaceQuizNotFoundError, ValueError) as exc:
        raise _http_error(exc) from exc
