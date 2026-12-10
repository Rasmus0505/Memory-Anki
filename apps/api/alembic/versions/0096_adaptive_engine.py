"""自适应刷题引擎：知识点、关系、题-点覆盖、题目元数据、后台 AI 任务、用量与派生缓存。

全部是新表，不改动任何现有表的含义；downgrade 直接删表（状态都能从 question_attempt 重算）。
编号跳过 0095：0095 留给尚未合并的英语跟读分支（feat/shadowing），两边合并时需补一个合并迁移。

Revision ID: 0096_adaptive_engine
Revises: 0094_single_ai_model
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0096_adaptive_engine"
down_revision = "0094_single_ai_model"
branch_labels = None
depends_on = None

TABLES = (
    "knowledge_point",
    "point_edge",
    "question_point",
    "question_meta",
    "adaptive_job",
    "adaptive_usage",
    "adaptive_cache",
)


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("knowledge_point"):
        op.create_table(
            "knowledge_point",
            sa.Column("id", sa.String(48), primary_key=True),
            sa.Column("palace_id", sa.Integer(), nullable=False),
            sa.Column("unit_id", sa.String(64), nullable=True),
            sa.Column("name", sa.String(200), nullable=False, server_default=""),
            sa.Column("kind", sa.String(16), nullable=False, server_default="concept"),
            sa.Column("behaviors_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("node_uids_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("source", sa.String(16), nullable=False, server_default="bootstrap"),
            sa.Column("status", sa.String(16), nullable=False, server_default="active"),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_knowledge_point_palace", "knowledge_point", ["palace_id", "status"])
    if not inspector.has_table("point_edge"):
        op.create_table(
            "point_edge",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("src", sa.String(48), nullable=False),
            sa.Column("dst", sa.String(48), nullable=False),
            sa.Column("kind", sa.String(24), nullable=False),
            sa.Column("reason", sa.Text(), nullable=False, server_default=""),
            sa.Column("source", sa.String(16), nullable=False, server_default="ai"),
            sa.Column("status", sa.String(16), nullable=False, server_default="active"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint("src", "dst", "kind", name="ux_point_edge_triple"),
        )
        op.create_index("ix_point_edge_dst", "point_edge", ["dst"])
    if not inspector.has_table("question_point"):
        op.create_table(
            "question_point",
            sa.Column("question_id", sa.Integer(), primary_key=True),
            sa.Column("point_id", sa.String(48), primary_key=True),
            sa.Column("weight", sa.Float(), nullable=False, server_default="1.0"),
            sa.Column("role", sa.String(12), nullable=False, server_default="primary"),
            sa.Column("source", sa.String(16), nullable=False, server_default="bootstrap"),
        )
        op.create_index("ix_question_point_point", "question_point", ["point_id"])
    if not inspector.has_table("question_meta"):
        op.create_table(
            "question_meta",
            sa.Column("question_id", sa.Integer(), primary_key=True),
            sa.Column("ladder", sa.Integer(), nullable=True),
            sa.Column("evidence_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("distractor_errors_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("check_status", sa.String(16), nullable=False, server_default="unchecked"),
            sa.Column("check_note", sa.Text(), nullable=False, server_default=""),
            sa.Column("origin", sa.String(16), nullable=False, server_default="bank"),
            sa.Column("job_id", sa.String(64), nullable=True),
            sa.Column("flagged_at", sa.DateTime(), nullable=True),
            sa.Column("flag_reason", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
    if not inspector.has_table("adaptive_job"):
        op.create_table(
            "adaptive_job",
            sa.Column("job_id", sa.String(64), primary_key=True),
            sa.Column("kind", sa.String(24), nullable=False),
            sa.Column("status", sa.String(16), nullable=False, server_default="queued"),
            sa.Column("tier", sa.String(8), nullable=False, server_default="cheap"),
            sa.Column("title", sa.String(200), nullable=False, server_default=""),
            sa.Column("scope_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("prompt", sa.Text(), nullable=False, server_default=""),
            sa.Column("raw_text", sa.Text(), nullable=True),
            sa.Column("result_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("error", sa.Text(), nullable=True),
            sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("started_at", sa.DateTime(), nullable=True),
            sa.Column("finished_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_adaptive_job_status", "adaptive_job", ["status", "created_at"])
    if not inspector.has_table("adaptive_usage"):
        op.create_table(
            "adaptive_usage",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("day", sa.Date(), nullable=False),
            sa.Column("purpose", sa.String(24), nullable=False),
            sa.Column("model", sa.String(120), nullable=False, server_default=""),
            sa.Column("prompt_chars", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("reply_chars", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("est_tokens", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("ok", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_adaptive_usage_day", "adaptive_usage", ["day"])
    if not inspector.has_table("adaptive_cache"):
        op.create_table(
            "adaptive_cache",
            sa.Column("key", sa.String(80), primary_key=True),
            sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("payload_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    for table in TABLES:
        if inspector.has_table(table):
            op.drop_table(table)
