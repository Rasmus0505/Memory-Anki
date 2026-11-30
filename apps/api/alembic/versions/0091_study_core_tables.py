"""New study core tables: append-only review log, derived schedule, round events, attempts.

Revision ID: 0091_study_core_tables
Revises: 0090_remove_reminders

Only creates tables; the one-time import from the legacy tables is
``memory_anki.modules.study.application.legacy_import`` (run explicitly).
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0091_study_core_tables"
down_revision = "0090_remove_reminders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("review_log"):
        op.create_table(
            "review_log",
            sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("event_id", sa.String(128), nullable=False, unique=True),
            sa.Column("unit_id", sa.String(64), nullable=False),
            sa.Column("kind", sa.String(16), nullable=False),
            sa.Column("rating", sa.Integer(), nullable=True),
            sa.Column("source", sa.String(16), nullable=False),
            sa.Column("round_id", sa.String(128), nullable=True),
            sa.Column("target_event_id", sa.String(128), nullable=True),
            sa.Column("occurred_at", sa.DateTime(), nullable=False),
            sa.Column("schedule_json", sa.Text(), nullable=False, server_default="{}"),
        )
        op.create_index("ix_review_log_unit_time", "review_log", ["unit_id", "occurred_at", "seq"])
    if not inspector.has_table("unit_schedule"):
        op.create_table(
            "unit_schedule",
            sa.Column("unit_id", sa.String(64), primary_key=True),
            sa.Column("due_date", sa.Date(), nullable=False),
            sa.Column("has_passed", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("stage_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("fsrs_stability", sa.Float(), nullable=True),
            sa.Column("fsrs_difficulty", sa.Float(), nullable=True),
            sa.Column("fsrs_state", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("fsrs_step", sa.Integer(), nullable=True),
            sa.Column("fsrs_due_at", sa.DateTime(), nullable=True),
            sa.Column("fsrs_last_review", sa.DateTime(), nullable=True),
            sa.Column("intraday_day", sa.Date(), nullable=True),
            sa.Column("intraday_due_at", sa.DateTime(), nullable=True),
            sa.Column("intraday_retries", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "intraday_step_pending", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
            sa.Column("early_step", sa.Integer(), nullable=True),
            sa.Column("lapse_original_days", sa.Integer(), nullable=True),
            sa.Column("lapse_started_on", sa.Date(), nullable=True),
            sa.Column("last_passed_at", sa.DateTime(), nullable=True),
            sa.Column("last_log_seq", sa.Integer(), nullable=False, server_default="0"),
        )
        op.create_index("ix_unit_schedule_due", "unit_schedule", ["due_date"])
    if not inspector.has_table("study_round"):
        op.create_table(
            "study_round",
            sa.Column("round_id", sa.String(128), primary_key=True),
            sa.Column("workspace", sa.String(32), nullable=False, server_default="primary"),
            sa.Column("status", sa.String(16), nullable=False, server_default="active"),
            sa.Column("scope_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("settings_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("remediation_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("legacy_round_id", sa.String(128), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("settled_at", sa.DateTime(), nullable=True),
        )
        op.create_index(
            "ux_study_round_active_workspace",
            "study_round",
            ["workspace"],
            unique=True,
            sqlite_where=sa.text("status = 'active'"),
        )
    if not inspector.has_table("study_round_event"):
        op.create_table(
            "study_round_event",
            sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("event_id", sa.String(128), nullable=False, unique=True),
            sa.Column(
                "round_id",
                sa.String(128),
                sa.ForeignKey("study_round.round_id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("stream", sa.String(8), nullable=False),
            sa.Column("kind", sa.String(32), nullable=False),
            sa.Column("payload_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("device", sa.String(64), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_study_round_event_round_seq", "study_round_event", ["round_id", "seq"])
    if not inspector.has_table("question_attempt"):
        op.create_table(
            "question_attempt",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("event_id", sa.String(128), nullable=False, unique=True),
            sa.Column("question_id", sa.Integer(), nullable=True),
            sa.Column("palace_id", sa.Integer(), nullable=True),
            sa.Column("round_id", sa.String(128), nullable=True),
            sa.Column("source", sa.String(24), nullable=False),
            sa.Column("correct", sa.Boolean(), nullable=True),
            sa.Column("answer_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("duration_ms", sa.Integer(), nullable=True),
            sa.Column("answered_at", sa.DateTime(), nullable=False),
        )
        op.create_index(
            "ix_question_attempt_question_time", "question_attempt", ["question_id", "answered_at"]
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    for table in (
        "question_attempt",
        "study_round_event",
        "study_round",
        "unit_schedule",
        "review_log",
    ):
        if inspector.has_table(table):
            op.drop_table(table)
