"""刷题流「AI 问」对话记录。

Revision ID: 0093_quiz_ai_chat
Revises: 0092_remediation_jobs
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0093_quiz_ai_chat"
down_revision = "0092_remediation_jobs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("quiz_ai_chat_thread"):
        op.create_table(
            "quiz_ai_chat_thread",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("question_id", sa.Integer(), nullable=True),
            sa.Column("palace_id", sa.Integer(), nullable=True),
            sa.Column("palace_title", sa.String(200), nullable=False, server_default=""),
            sa.Column("title", sa.String(200), nullable=False, server_default=""),
            sa.Column("question_stem", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_quiz_ai_chat_thread_updated", "quiz_ai_chat_thread", ["updated_at"])
        op.create_index(
            "ix_quiz_ai_chat_thread_question", "quiz_ai_chat_thread", ["question_id", "updated_at"]
        )
    if not inspector.has_table("quiz_ai_chat_message"):
        op.create_table(
            "quiz_ai_chat_message",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "thread_id",
                sa.String(36),
                sa.ForeignKey("quiz_ai_chat_thread.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("role", sa.String(16), nullable=False),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
            sa.Column("attachments_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("status", sa.String(16), nullable=False, server_default="done"),
            sa.Column("model", sa.String(120), nullable=False, server_default=""),
            sa.Column("error", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index(
            "ix_quiz_ai_chat_message_thread", "quiz_ai_chat_message", ["thread_id", "id"]
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("quiz_ai_chat_message"):
        op.drop_table("quiz_ai_chat_message")
    if inspector.has_table("quiz_ai_chat_thread"):
        op.drop_table("quiz_ai_chat_thread")
