"""自适应刷题引擎（doc/刷题流引擎设计白皮书.md）的持久化表。

原则：知识点状态、涟漪、错因基因都不存“结果”，而是从只追加的做题记录（question_attempt）
推导；这里只存“结构”（知识点、关系、题-点覆盖、题目元数据）、后台任务、花费与可随时清空的缓存。
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ._base import Base


class KnowledgePoint(Base):
    """导图之上的一层“知识点”：一件能单独出题考你的事，挂回原导图节点（导图本身不改）。"""

    __tablename__ = "knowledge_point"
    __table_args__ = (Index("ix_knowledge_point_palace", "palace_id", "status"),)

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    palace_id: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    # fact | concept | process | causal（北极星“四原色”）
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="concept")
    behaviors_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    node_uids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    # bootstrap（由已有题-节点绑定推出）| ai | user
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="bootstrap")
    # active | retired
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class PointEdge(Base):
    """知识点之间的关系。每条都带理由；用户删掉的边保留为 user_deleted，免得下次建网又长回来。"""

    __tablename__ = "point_edge"
    __table_args__ = (
        UniqueConstraint("src", "dst", "kind", name="ux_point_edge_triple"),
        Index("ix_point_edge_dst", "dst"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    src: Mapped[str] = mapped_column(String(48), nullable=False)
    dst: Mapped[str] = mapped_column(String(48), nullable=False)
    # prereq_hard | prereq_soft | contains | confusable | contrast | causal
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="ai")
    # active | user_deleted
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class QuestionPoint(Base):
    """一道题考了哪些知识点、各占多少（涟漪主通道的原料）。"""

    __tablename__ = "question_point"
    __table_args__ = (Index("ix_question_point_point", "point_id"),)

    question_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    point_id: Mapped[str] = mapped_column(String(48), primary_key=True)
    weight: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    # primary | secondary
    role: Mapped[str] = mapped_column(String(12), nullable=False, default="primary")
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="bootstrap")


class QuestionMeta(Base):
    """题目的引擎元数据：题型层级、出处、错误选项各代表哪类错、质检与标错状态。"""

    __tablename__ = "question_meta"

    question_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # 1 基础记忆 | 2 对比关联 | 3 综合应用 | 4 落地实践
    ladder: Mapped[int | None] = mapped_column(Integer, nullable=True)
    evidence_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    # {"B": "confusion", "C": "misattribution", ...}
    distractor_errors_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    # unchecked | passed | failed | flagged
    check_status: Mapped[str] = mapped_column(String(16), nullable=False, default="unchecked")
    check_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # bank | ai_variant | ai_composite | ai_gene | ai_preview | ai_scaffold
    origin: Mapped[str] = mapped_column(String(16), nullable=False, default="bank")
    job_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    flagged_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    flag_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class AdaptiveJob(Base):
    """引擎的后台 AI 任务（划知识点、挖关系、标考点/错因、出题、质检）。服务器续跑，关页面不中断。"""

    __tablename__ = "adaptive_job"
    __table_args__ = (Index("ix_adaptive_job_status", "status", "created_at"),)

    job_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    # points | edges | tag | generate | check
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    # queued | running | succeeded | failed | cancelled
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued")
    # cheap | strong
    tier: Mapped[str] = mapped_column(String(8), nullable=False, default="cheap")
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    scope_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    prompt: Mapped[str] = mapped_column(Text, nullable=False, default="")
    raw_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    result_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AdaptiveUsage(Base):
    """每次 AI 调用的用量（按字符估算 token），用于“今日/本月花费”和每日上限。"""

    __tablename__ = "adaptive_usage"
    __table_args__ = (Index("ix_adaptive_usage_day", "day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    purpose: Mapped[str] = mapped_column(String(24), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    prompt_chars: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reply_chars: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    est_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ok: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class AdaptiveCache(Base):
    """可随时清空重建的派生数据（知识点状态快照、周报快照、回放结果）。"""

    __tablename__ = "adaptive_cache"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
