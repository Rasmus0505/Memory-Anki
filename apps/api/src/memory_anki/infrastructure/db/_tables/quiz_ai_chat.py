"""刷题流「AI 问」的对话记录。

- ``quiz_ai_chat_thread``：一段对话，挂在一道题上（题删了对话还在，只是 question_id 置空）。
- ``quiz_ai_chat_message``：对话里的每一条消息，按 id 顺序排列。用户消息的
  ``attachments_json`` 记下这一条附带了什么（题目+选项 / 宫殿导图），连同正文快照，
  这样追问时服务器能把同一段背景原样带给 AI，换设备打开也一样。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from memory_anki.core.time import utc_now_naive

from ._base import Base


class QuizAiChatThread(Base):
    __tablename__ = "quiz_ai_chat_thread"
    __table_args__ = (
        Index("ix_quiz_ai_chat_thread_updated", "updated_at"),
        Index("ix_quiz_ai_chat_thread_question", "question_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    question_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    palace_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    palace_title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    question_stem: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utc_now_naive)


class QuizAiChatMessage(Base):
    __tablename__ = "quiz_ai_chat_message"
    __table_args__ = (Index("ix_quiz_ai_chat_message_thread", "thread_id", "id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    thread_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("quiz_ai_chat_thread.id", ondelete="CASCADE"),
        nullable=False,
    )
    # user | assistant
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    attachments_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    # done | stopped | error
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="done")
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    error: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utc_now_naive)


__all__ = ["QuizAiChatMessage", "QuizAiChatThread"]
