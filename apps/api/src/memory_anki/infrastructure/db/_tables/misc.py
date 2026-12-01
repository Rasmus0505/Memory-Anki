"""Cross-cutting ORM tables: study sessions, jobs, logs, config."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from memory_anki.core.time import utc_now_naive

from ._base import Base


class StudySession(Base):
    __tablename__ = "study_sessions"
    __table_args__ = (
        Index("ix_study_sessions_status_updated", "status", "updated_at"),
        Index("ix_study_sessions_freestyle_active", "scene", "status", "updated_at"),
        Index("ix_study_sessions_scene_started", "scene", "started_at"),
        Index(
            "ix_study_sessions_target_status",
            "target_type",
            "target_id",
            "status",
        ),
        Index("ix_study_sessions_palace_started", "palace_id", "started_at"),
        Index("ix_study_sessions_deleted_started", "deleted_at", "started_at"),
        Index("ix_study_sessions_session_key", "session_key", "status", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    # Stable client-side target identity.  Older rows are backfilled from id.
    session_key: Mapped[str | None] = mapped_column(String(160), nullable=True)
    # Monotonic client revision used to reject late autosaves/checkpoints.
    client_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Last mutation operation accepted for this row; repeated operations are idempotent.
    last_operation_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="active")
    scene: Mapped[str] = mapped_column(String(40), nullable=False)
    target_type: Mapped[str] = mapped_column(String(40), nullable=False, default="none")
    target_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    palace_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("palaces.id", ondelete="SET NULL"),
        nullable=True,
    )
    palace_segment_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("palace_segments.id", ondelete="SET NULL"),
        nullable=True,
    )
    mini_palace_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("palace_mini_palaces.id", ondelete="SET NULL"),
        nullable=True,
    )
    english_course_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    english_reading_material_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    started_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    effective_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    idle_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    pause_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completion_method: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    progress_json: Mapped[str] = mapped_column(Text, default="{}")
    events_json: Mapped[str] = mapped_column(Text, default="[]")
    summary_json: Mapped[str] = mapped_column(Text, default="{}")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deleted_reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        default=utc_now_naive,
        onupdate=utc_now_naive,
    )


class FreestyleRoundState(Base):
    """Authoritative resumable plan for one freestyle round.

    The plan is intentionally JSON: queue cards are projections owned by Practice,
    while Reviews remains the owner of scheduling and encounter state.
    """

    __tablename__ = "freestyle_round_states"
    __table_args__ = (
        Index("ix_freestyle_round_states_scope_status", "scope_key", "status", "updated_at"),
        Index(
            "ix_freestyle_round_states_workspace_scope_status",
            "workspace",
            "scope_key",
            "status",
            "updated_at",
        ),
        Index("ix_freestyle_round_states_updated", "updated_at"),
    )

    round_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    workspace: Mapped[str] = mapped_column(String(20), nullable=False, default="primary")
    scope_key: Mapped[str] = mapped_column(String(256), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    # Keep SQLAlchemy's version counter as the last line of defence against a
    # lost update (a stale session must not clobber a newer plan). It used to
    # escape as an unhandled ``StaleDataError`` → HTTP 500; the round service now
    # converts that into its own retryable conflict at the commit choke point.
    # See docs/incidents/0003-round-stale-data-500.md.
    __mapper_args__ = {"version_id_col": version, "version_id_generator": False}

    config_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    plan_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    current_card_id: Mapped[str | None] = mapped_column(String(256), nullable=True)
    last_operation_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        default=utc_now_naive,
        onupdate=utc_now_naive,
    )


class FreestyleRemediationSession(Base):
    """Persisted AI remediation rounds, answers, and attack-batch state per round."""

    __tablename__ = "freestyle_remediation_sessions"
    __table_args__ = (
        Index("ix_freestyle_remediation_sessions_updated", "updated_at"),
    )

    round_id: Mapped[str] = mapped_column(String(256), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        default=utc_now_naive,
        onupdate=utc_now_naive,
    )


class FreestyleRoundOperationReceipt(Base):
    """Durable operation identity for a round write.

    ``last_operation_id`` only remembers the latest write, so a retried rating
    or learning batch could apply again after another operation landed. The
    receipt keeps every accepted operation id.
    """

    __tablename__ = "freestyle_round_operation_receipts"
    __table_args__ = (
        Index("ix_freestyle_round_operation_receipts_round", "round_id"),
    )

    operation_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    round_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)


class MindMapImportJob(Base):
    __tablename__ = "mindmap_import_jobs"
    __table_args__ = (
        Index(
            "ix_mindmap_import_jobs_entity_fingerprint",
            "entity_key",
            "fingerprint",
        ),
        Index(
            "ix_mindmap_import_jobs_entity_created",
            "entity_key",
            "created_at",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    entity_key: Mapped[str] = mapped_column(String(200), nullable=False)
    source_kind: Mapped[str] = mapped_column(String(40), nullable=False)
    mode: Mapped[str] = mapped_column(String(20), nullable=False, default="mindmap")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    stage: Mapped[str] = mapped_column(String(20), nullable=False, default="prepared")
    fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)
    source_meta_json: Mapped[str] = mapped_column(Text, default="{}")
    result_json: Mapped[str] = mapped_column(Text, default="{}")
    error_json: Mapped[str] = mapped_column(Text, default="{}")
    usage_json: Mapped[str] = mapped_column(Text, default="{}")
    progress_json: Mapped[str] = mapped_column(Text, default="{}")
    pause_requested: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        default=utc_now_naive,
        onupdate=utc_now_naive,
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class PdfDocument(Base):
    __tablename__ = "pdf_documents"
    __table_args__ = (Index("ix_pdf_documents_created", "created_at", "id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    filename: Mapped[str] = mapped_column(String(300), nullable=False, unique=True)
    original_name: Mapped[str] = mapped_column(String(300), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False, default="application/pdf")
    file_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    page_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)


class Config(Base):
    __tablename__ = "config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    value: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)


class FreestyleRatingIntent(Base):
    """A rating the learner chose that the server has not acknowledged (未保存).

    Written when a save fails and cleared when the same operation finally lands.
    It lives on the server, not in one browser, so every device that opens the
    round sees the same 未保存 grade and can retry it. Keyed by round + card: a
    newer tap replaces the older intent.
    """

    __tablename__ = "freestyle_rating_intents"
    __table_args__ = (
        Index("ix_freestyle_rating_intents_round", "round_id"),
    )

    round_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    card_id: Mapped[str] = mapped_column(String(256), primary_key=True)
    operation_id: Mapped[str] = mapped_column(String(128), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    failure: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    # The full rating request, so any device can resend it with the same operation id.
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, default=utc_now_naive)
