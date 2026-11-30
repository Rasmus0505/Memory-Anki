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
    # The feature is gone; nothing to restore.
    pass
