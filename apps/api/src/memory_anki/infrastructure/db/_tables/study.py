"""新核心的数据表（第 3 阶段）：一条只追加的记录流 + 由它算出的缓存。

- ``review_log``：每次评分一行，只追加、不修改。迁移时每个单元写一条
  ``baseline``（旧库当时存的排期），之后的评分接在后面；撤销也是追加一行。
- ``unit_schedule``：由 ``review_log`` 折叠出的当前排期，随时可整表重算。
- ``study_round`` + ``study_round_event``：一轮的范围/设置 + 按顺序的事件流。
  一轮的进度只存在这里一份；事件编号全局唯一，重发只算一次。
- ``question_attempt``：每次作答一行，统一旧的三张做题记录表。
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from ._base import Base


class ReviewLog(Base):
    __tablename__ = "review_log"
    __table_args__ = (Index("ix_review_log_unit_time", "unit_id", "occurred_at", "seq"),)

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    unit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    # baseline | rating | undo | history（迁移来的旧评分，只供分析，不参与折叠）
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    rating: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # card | quiz_auto | batch | manual | migration
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    round_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    target_event_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    # 这一行之后的排期（baseline 就是起点）；撤销时直接取上一行，免得重算。
    schedule_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")


class UnitScheduleRow(Base):
    __tablename__ = "unit_schedule"
    __table_args__ = (Index("ix_unit_schedule_due", "due_date"),)

    unit_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    has_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    stage_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    fsrs_stability: Mapped[float | None] = mapped_column(Float, nullable=True)
    fsrs_difficulty: Mapped[float | None] = mapped_column(Float, nullable=True)
    fsrs_state: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    fsrs_step: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fsrs_due_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    fsrs_last_review: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    intraday_day: Mapped[date | None] = mapped_column(Date, nullable=True)
    intraday_due_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    intraday_retries: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    intraday_step_pending: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    early_step: Mapped[int | None] = mapped_column(Integer, nullable=True)
    lapse_original_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    lapse_started_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    last_passed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_log_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class StudyRound(Base):
    __tablename__ = "study_round"
    __table_args__ = (
        # 每个工作区同一时刻只有一轮进行中。
        Index(
            "ux_study_round_active_workspace",
            "workspace",
            unique=True,
            sqlite_where=text("status = 'active'"),
        ),
    )

    round_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    workspace: Mapped[str] = mapped_column(String(32), nullable=False, default="primary")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    # 本轮范围：复习单元、宫殿、冲刺宫殿……（开轮时冻结）
    scope_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    settings_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    # AI 补漏/攻坚包的状态，第 4 阶段按新设计拆开前先整体保存
    remediation_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    legacy_round_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    settled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class StudyRoundEvent(Base):
    __tablename__ = "study_round_event"
    __table_args__ = (Index("ix_study_round_event_round_seq", "round_id", "seq"),)

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    round_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("study_round.round_id", ondelete="CASCADE"), nullable=False
    )
    # quiz | card
    stream: Mapped[str] = mapped_column(String(8), nullable=False)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    device: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class QuestionAttempt(Base):
    __tablename__ = "question_attempt"
    __table_args__ = (Index("ix_question_attempt_question_time", "question_id", "answered_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    # 题目被彻底删除过的旧记录没有题号，仍保留对错与宫殿供统计。
    question_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    palace_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    round_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    # quiz_flow | palace_quiz | remediation | migration_palace | migration_freestyle
    source: Mapped[str] = mapped_column(String(24), nullable=False)
    correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    answer_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    answered_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class RemediationJob(Base):
    """一个 AI 补漏出题任务。在服务器后台跑：关页面、锁屏都不中断，两台设备看到同一个进度。"""

    __tablename__ = "remediation_job"
    __table_args__ = (Index("ix_remediation_job_round", "round_id", "created_at"),)

    job_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    round_id: Mapped[str] = mapped_column(String(128), nullable=False)
    # queued | running | succeeded | failed | cancelled
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued")
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    palace_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    unit_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    source_question_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    prompt: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ai_options_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    effort: Mapped[str | None] = mapped_column(String(16), nullable=True)
    raw_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    imported_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    imported_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    imported_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


__all__ = [
    "QuestionAttempt",
    "RemediationJob",
    "ReviewLog",
    "StudyRound",
    "StudyRoundEvent",
    "UnitScheduleRow",
]
