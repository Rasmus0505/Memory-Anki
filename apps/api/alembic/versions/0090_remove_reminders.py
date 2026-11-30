"""Remove the retired Bark reminder feature: delivery log table and settings row.

memory-anki: allow-destructive-migration

The settings row may hold the user's Bark device key, so it is deleted rather
than left behind as an orphaned secret.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0090_remove_reminders"
down_revision = "0089_freestyle_remediation_sessions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if sa.inspect(bind).has_table("reminder_deliveries"):
        op.drop_table("reminder_deliveries")
    if sa.inspect(bind).has_table("config"):
        bind.execute(sa.text("DELETE FROM config WHERE key = 'reminders.settings'"))


def downgrade() -> None:
    # 回退到旧版代码时旧版还会查这张表：按原结构建回一张空表（投递记录本来就只是日志）。
    # Bark 设备密钥那一行不恢复——它是被有意删掉的孤儿密钥，需要的话在旧版设置里重新填。
    if sa.inspect(op.get_bind()).has_table("reminder_deliveries"):
        return
    op.create_table(
        "reminder_deliveries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("study_day", sa.Date(), nullable=False),
        sa.Column("slot", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("title", sa.String(200), nullable=False, server_default=""),
        sa.Column("body", sa.String(400), nullable=False, server_default=""),
        sa.Column("channel", sa.String(20), nullable=False, server_default="bark"),
        sa.Column("http_status", sa.Integer(), nullable=True),
        sa.Column("error", sa.Text(), nullable=False, server_default=""),
        sa.Column("last_attempt_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("study_day", "slot", name="uq_reminder_deliveries_day_slot"),
    )
    op.create_index("ix_reminder_deliveries_created_at", "reminder_deliveries", ["created_at"])
