"""Persist freestyle AI remediation sessions across devices.

Revision ID: 0089_freestyle_remediation_sessions
Revises: 0088_remove_quiz_question_variants
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0089_freestyle_remediation_sessions"
down_revision = "0088_remove_quiz_question_variants"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("freestyle_remediation_sessions"):
        op.create_table(
            "freestyle_remediation_sessions",
            sa.Column("round_id", sa.String(length=256), primary_key=True),
            sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("payload_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("created_at", sa.DateTime(), nullable=True),
            sa.Column("updated_at", sa.DateTime(), nullable=True),
        )
        op.create_index(
            "ix_freestyle_remediation_sessions_updated",
            "freestyle_remediation_sessions",
            ["updated_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("freestyle_remediation_sessions"):
        op.drop_index(
            "ix_freestyle_remediation_sessions_updated",
            table_name="freestyle_remediation_sessions",
        )
        op.drop_table("freestyle_remediation_sessions")
