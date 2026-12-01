"""只保留一个 AI 模型（gpt-6.1-sol）：删除模型目录、多厂商配置、提示词库、AI 调用日志等旧 AI 设计。

- 把补漏所用的中转站（地址、密钥、接口格式、模型名）搬到新的 ``ai.*`` 配置键。
- 删除其余全部 AI 配置行（各场景模型、厂商密钥、自定义厂商、拆图配置…）。
- 删除旧 AI 功能的表：模型目录、提示词块/场景版本、AI 调用日志、复习 AI 学习记录、
  随心 AI 讲解、英语课程生成任务。

不可逆：downgrade 不会恢复这些数据（升级前的启动备份里还有）。

Revision ID: 0094_single_ai_model
Revises: 0093_quiz_ai_chat
"""

from __future__ import annotations

import json
from datetime import datetime

import sqlalchemy as sa
from alembic import op

revision = "0094_single_ai_model"
down_revision = "0093_quiz_ai_chat"
branch_labels = None
depends_on = None

DROPPED_TABLES = (
    "ai_prompt_block_versions",
    "ai_prompt_blocks",
    "ai_prompt_scene_versions",
    "ai_prompt_scene_defaults",
    "ai_model_catalog",
    "external_ai_call_logs",
    "ai_learning_runs",
    "freestyle_ai_explanations",
    "english_generation_tasks",
)

OLD_KEY_PREFIXES = (
    "scene_model_",
    "category_model_",
    "ai_model_",
    "mindmap_ai_split_",
    "ai_provider_private.",
    "ai_model_private.",
)
OLD_VENDORS = ("dashscope", "qwen", "zhipu", "siliconflow", "deepseek", "openai", "gemini")
DEFAULT_MODEL = "gpt-6.1-sol"


def _is_old_ai_key(key: str) -> bool:
    if key.startswith(OLD_KEY_PREFIXES):
        return True
    return any(key in (f"{v}_api_key", f"{v}_base_url") for v in OLD_VENDORS)


def _carry_over(values: dict[str, str]) -> dict[str, str]:
    """The relay the learner set up for 补漏 becomes the one AI setting."""
    selected = values.get("scene_model_quiz_remediation", "")
    provider, _, model_key = selected.partition(":")
    if not provider.startswith("custom_") or not model_key:
        return {}
    api_model = values.get(f"ai_model_private.{selected}.api_model") or model_key
    try:
        metadata = json.loads(values.get(f"ai_provider_private.{provider}.metadata") or "{}")
    except ValueError:
        metadata = {}
    protocol = str(metadata.get("protocol") or "gemini")
    return {
        "ai.base_url": values.get(f"ai_provider_private.{provider}.base_url", ""),
        "ai.api_key": values.get(f"ai_provider_private.{provider}.api_key", ""),
        "ai.model": api_model or DEFAULT_MODEL,
        "ai.protocol": protocol if protocol in ("gemini", "openai") else "gemini",
        "ai.thinking_enabled": values.get("scene_model_quiz_remediation_thinking_enabled", "false"),
    }


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("config"):
        config = sa.table(
            "config",
            sa.column("key", sa.String),
            sa.column("value", sa.Text),
            sa.column("updated_at", sa.DateTime),
        )
        rows = bind.execute(sa.select(config.c.key, config.c.value)).all()
        values = {str(k): str(v or "") for k, v in rows}
        if not any(key.startswith("ai.") for key in values):
            now = datetime.utcnow()
            for key, value in _carry_over(values).items():
                bind.execute(config.insert().values(key=key, value=value, updated_at=now))
        old_keys = [key for key in values if _is_old_ai_key(key)]
        for start in range(0, len(old_keys), 500):
            bind.execute(config.delete().where(config.c.key.in_(old_keys[start:start + 500])))
    for table in DROPPED_TABLES:
        if inspector.has_table(table):
            op.drop_table(table)


def downgrade() -> None:
    # Irreversible by design: the removed AI design is not coming back as-is.
    pass
