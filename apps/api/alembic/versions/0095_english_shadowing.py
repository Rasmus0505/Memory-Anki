"""影子跟读：练习记录（含录音）、难句本、跟读进度。

- ``english_practice_attempts``：每次跟读录音 / 每句听写完成各一行，只追加。
- ``english_hard_sentences``：难句本（手动收藏 + 自动捕获），清除后自动规则不再加回。
- ``english_course_progress`` 增加跟读进度两列，与听写进度并存。

Revision ID: 0095_english_shadowing
Revises: 0094_single_ai_model
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0095_english_shadowing"
down_revision = "0094_single_ai_model"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("english_practice_attempts"):
        op.create_table(
            "english_practice_attempts",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "course_id",
                sa.Integer(),
                sa.ForeignKey("english_courses.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("sentence_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("mode", sa.String(16), nullable=False, server_default="shadow"),
            sa.Column("rhythm", sa.String(16), nullable=False, server_default="echo"),
            sa.Column("study_day", sa.Date(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("active_ms", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("take_ms", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("errors", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("hints", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("recording_relative_path", sa.String(600), nullable=False, server_default=""),
            sa.Column("recording_mime_type", sa.String(120), nullable=False, server_default=""),
            sa.Column("recording_bytes", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("features_json", sa.Text(), nullable=False, server_default="{}"),
        )
        op.create_index(
            "ix_english_attempts_course_sentence",
            "english_practice_attempts",
            ["course_id", "sentence_index", "created_at"],
        )
        op.create_index("ix_english_attempts_study_day", "english_practice_attempts", ["study_day"])
    if not inspector.has_table("english_hard_sentences"):
        op.create_table(
            "english_hard_sentences",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "course_id",
                sa.Integer(),
                sa.ForeignKey("english_courses.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("sentence_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("source", sa.String(16), nullable=False, server_default="manual"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("cleared_at", sa.DateTime(), nullable=True),
        )
        op.create_index(
            "ux_english_hard_sentences_course_sentence",
            "english_hard_sentences",
            ["course_id", "sentence_index"],
            unique=True,
        )
        op.create_index("ix_english_hard_sentences_cleared", "english_hard_sentences", ["cleared_at"])
    columns = {column["name"] for column in inspector.get_columns("english_course_progress")}
    with op.batch_alter_table("english_course_progress") as batch:
        if "shadow_current_index" not in columns:
            batch.add_column(sa.Column("shadow_current_index", sa.Integer(), nullable=False, server_default="0"))
        if "shadow_passed_indexes_json" not in columns:
            batch.add_column(sa.Column("shadow_passed_indexes_json", sa.Text(), nullable=False, server_default="[]"))


def downgrade() -> None:
    with op.batch_alter_table("english_course_progress") as batch:
        batch.drop_column("shadow_passed_indexes_json")
        batch.drop_column("shadow_current_index")
    op.drop_table("english_hard_sentences")
    op.drop_table("english_practice_attempts")
