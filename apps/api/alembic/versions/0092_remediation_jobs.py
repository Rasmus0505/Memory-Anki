"""Background AI remediation jobs for the quiz flow.

Revision ID: 0092_remediation_jobs
Revises: 0091_study_core_tables
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0092_remediation_jobs"
down_revision = "0091_study_core_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("remediation_job"):
        return
    op.create_table(
        "remediation_job",
        sa.Column("job_id", sa.String(64), primary_key=True),
        sa.Column("round_id", sa.String(128), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="queued"),
        sa.Column("level", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("title", sa.String(200), nullable=False, server_default=""),
        sa.Column("palace_id", sa.Integer(), nullable=True),
        sa.Column("unit_ids_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("source_question_ids_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("prompt", sa.Text(), nullable=False, server_default=""),
        sa.Column("ai_options_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("effort", sa.String(16), nullable=True),
        sa.Column("raw_text", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("imported_count", sa.Integer(), nullable=True),
        sa.Column("imported_note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.Column("imported_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_remediation_job_round", "remediation_job", ["round_id", "created_at"])


def downgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("remediation_job"):
        op.drop_table("remediation_job")
