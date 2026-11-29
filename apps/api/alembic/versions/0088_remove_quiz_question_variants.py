"""Remove AI question variant history and muscle-memory mutation marking.

Revision ID: 0088_remove_quiz_question_variants
Revises: 0087_marked_root_outline
"""
# memory-anki: allow-destructive-migration

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0088_remove_quiz_question_variants"
down_revision = "0087_marked_root_outline"
branch_labels = None
depends_on = None

_MUTATION_SETTING_KEYS = (
    "quiz_mutation_min_attempts",
    "quiz_mutation_min_consecutive_correct",
    "quiz_mutation_max_duration_ms",
)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    attempt_columns = {col["name"] for col in inspector.get_columns("quiz_attempt_events")}
    if "question_version_id" in attempt_columns:
        with op.batch_alter_table("quiz_attempt_events") as batch:
            batch.drop_column("question_version_id")

    question_columns = {col["name"] for col in inspector.get_columns("palace_quiz_questions")}
    cols_to_drop = [
        name
        for name in (
            "mutation_marked_at",
            "variant_activated_at",
            "last_answer_duration_ms",
            "consecutive_correct_count",
            "mutation_attempt_count",
            "variant_history_json",
            "active_variant_id",
            "needs_mutation",
        )
        if name in question_columns
    ]
    if cols_to_drop:
        with op.batch_alter_table("palace_quiz_questions") as batch:
            for name in cols_to_drop:
                batch.drop_column(name)

    if inspector.has_table("app_settings"):
        app_settings = sa.table("app_settings", sa.column("key", sa.String))
        op.execute(app_settings.delete().where(app_settings.c.key.in_(_MUTATION_SETTING_KEYS)))


def downgrade() -> None:
    op.add_column(
        "palace_quiz_questions",
        sa.Column("needs_mutation", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column(
            "active_variant_id",
            sa.String(length=32),
            nullable=False,
            server_default="original",
        ),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column("variant_history_json", sa.Text(), nullable=False, server_default="[]"),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column(
            "mutation_attempt_count", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column(
            "consecutive_correct_count", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column("last_answer_duration_ms", sa.Integer(), nullable=True),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column("variant_activated_at", sa.DateTime(), nullable=True),
    )
    op.add_column(
        "palace_quiz_questions",
        sa.Column("mutation_marked_at", sa.DateTime(), nullable=True),
    )
    op.add_column(
        "quiz_attempt_events",
        sa.Column("question_version_id", sa.String(length=32), nullable=True),
    )
