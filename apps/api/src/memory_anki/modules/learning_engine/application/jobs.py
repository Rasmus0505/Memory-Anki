"""引擎后台 AI 任务：排队、在服务器上续跑（关页面不中断）、记用量、守每日上限。

任务链（白皮书 3.1 “AI 自动建 + 自动体检”）：
划知识点 → 挖关系（自动体检后入库）→ 给题标考点 / 层级 / 错因；出题 → 质检（不过关直接进回收站）。
"""

from __future__ import annotations

import json
import logging
import threading
import uuid
from collections import deque
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.adaptive import AdaptiveJob, AdaptiveUsage
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR

from . import prompts
from . import settings as engine_settings

logger = logging.getLogger(__name__)

KINDS = {
    # kind: (档位, 标题, 系统指令)
    "points": ("strong", "划知识点", prompts.ANALYST),
    "edges": ("strong", "挖关系", prompts.ANALYST),
    "tag": ("cheap", "标考点与错因", prompts.ANALYST),
    "generate": ("strong", "出题", None),  # None = 沿用出题专家指令
    "check": ("cheap", "质检", prompts.CHECKER),
}
NEXT = {"points": "edges", "edges": "tag", "generate": "check"}
CHARS_PER_TOKEN = 1.3

_lock = threading.Lock()
_queue: deque[str] = deque()
_worker: threading.Thread | None = None


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _session_factory() -> Session:
    from memory_anki.infrastructure.db._tables._base import engine

    return Session(engine)


def job_payload(job: AdaptiveJob) -> dict[str, Any]:
    try:
        scope = json.loads(job.scope_json or "{}")
        result = json.loads(job.result_json or "{}")
    except (TypeError, ValueError):
        scope, result = {}, {}
    return {
        "job_id": job.job_id,
        "kind": job.kind,
        "kind_label": KINDS.get(job.kind, ("", job.kind, None))[1],
        "status": job.status,
        "tier": job.tier,
        "title": job.title,
        "scope": scope,
        "result": result,
        "error": job.error,
        "attempts": job.attempts,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
    }


def create_job(session: Session, *, kind: str, palace_id: int, title: str = "", extra: dict | None = None) -> dict:
    if kind not in KINDS:
        raise ValueError(f"未知任务：{kind}")
    tier, label, _ = KINDS[kind]
    job = AdaptiveJob(
        job_id=f"aj_{uuid.uuid4().hex[:16]}",
        kind=kind,
        tier=tier,
        title=title or label,
        scope_json=json.dumps({"palace_id": int(palace_id), **(extra or {})}, ensure_ascii=False),
        created_at=_now(),
    )
    session.add(job)
    session.commit()
    _enqueue([job.job_id])
    return job_payload(job)


def list_jobs(session: Session, *, limit: int = 40) -> list[dict[str, Any]]:
    recover_interrupted(session)
    rows = session.query(AdaptiveJob).order_by(AdaptiveJob.created_at.desc()).limit(limit).all()
    return [job_payload(r) for r in rows]


def retry_job(session: Session, job_id: str) -> dict[str, Any]:
    job = session.get(AdaptiveJob, job_id)
    if job is None:
        raise LookupError("任务不存在")
    if job.status in ("failed", "cancelled"):
        job.status, job.error, job.finished_at = "queued", None, None
        session.commit()
        _enqueue([job.job_id])
    return job_payload(job)


def cancel_job(session: Session, job_id: str) -> dict[str, Any]:
    job = session.get(AdaptiveJob, job_id)
    if job is None:
        raise LookupError("任务不存在")
    if job.status in ("queued", "running"):
        job.status, job.finished_at = "cancelled", _now()
        session.commit()
    return job_payload(job)


def recover_interrupted(session: Session) -> None:
    ids = [
        r[0]
        for r in session.execute(
            text("SELECT job_id FROM adaptive_job WHERE status IN ('queued', 'running') ORDER BY created_at")
        ).all()
    ]
    pending = [i for i in ids if i not in _queue]
    if pending and _worker is None:
        _enqueue(pending)


# —— 用量与上限 ——


def usage_today(session: Session) -> dict[str, Any]:
    day = DEFAULT_CALENDAR.study_day_of(datetime.now(UTC))
    tokens, calls = session.execute(
        text("SELECT COALESCE(SUM(est_tokens), 0), COUNT(*) FROM adaptive_usage WHERE day = :d"), {"d": day}
    ).first() or (0, 0)
    settings = engine_settings.read(session)
    price = settings.get("price_per_mtok")
    budget = settings.get("daily_budget_yuan")
    spent = round(int(tokens) / 1_000_000 * float(price), 3) if price else None
    return {"tokens": int(tokens), "calls": int(calls), "spent_yuan": spent, "budget_yuan": budget}


def _over_budget(session: Session) -> bool:
    usage = usage_today(session)
    return usage["spent_yuan"] is not None and usage["budget_yuan"] and usage["spent_yuan"] >= float(usage["budget_yuan"])


def _record_usage(session: Session, *, purpose: str, model: str, prompt: str, reply: str, ok: bool) -> None:
    session.add(
        AdaptiveUsage(
            day=DEFAULT_CALENDAR.study_day_of(datetime.now(UTC)),
            purpose=purpose,
            model=model,
            prompt_chars=len(prompt),
            reply_chars=len(reply),
            est_tokens=round((len(prompt) + len(reply)) / CHARS_PER_TOKEN),
            ok=1 if ok else 0,
            created_at=_now(),
        )
    )


def call_ai(session: Session, *, kind: str, prompt: str, label: str) -> str:
    """调用模型（按任务档位选线路）；记用量；超出今日上限直接拒绝。"""
    from memory_anki.modules.quiz.api import generate_remediation
    from memory_anki.modules.settings.api import SettingsAiRuntimeProvider

    if _over_budget(session):
        raise RuntimeError("今日 AI 额度已用完（可在引擎设置里调高每日上限）")
    tier, _title, instructions = KINDS[kind]
    settings = engine_settings.read(session)
    route = settings.get("route_strong" if tier == "strong" else "route_cheap")
    model = str((route or {}).get("model") or "default")
    reply = ""
    try:
        reply = generate_remediation(
            SettingsAiRuntimeProvider(session),
            prompt=prompt,
            reasoning_effort="medium" if tier == "strong" else "low",
            route=route,
            release_db=session.commit,
            scene="learning_engine",
            label=label,
            instructions=instructions,
        )
        return reply
    finally:
        _record_usage(session, purpose=kind, model=model, prompt=prompt, reply=reply, ok=bool(reply))
        session.commit()


# —— 执行 ——


def _run_one(job_id: str) -> None:
    from .jobs_apply import APPLIERS

    with _session_factory() as session:
        job = session.get(AdaptiveJob, job_id)
        if job is None or job.status not in ("queued", "running"):
            return
        job.status, job.started_at = "running", _now()
        job.attempts += 1
        session.commit()
        scope = json.loads(job.scope_json or "{}")
        try:
            result = APPLIERS[job.kind](session, job, scope)
            status, error = "succeeded", None
        except Exception as exc:  # noqa: BLE001 — 失败原因写进任务，页面可见、可重试
            session.rollback()
            logger.warning("learning engine job %s failed: %s", job_id, exc)
            message = str(exc) or exc.__class__.__name__
            if "api_key" in message.lower() or "sk-" in message:
                message = "AI 调用失败，请检查模型配置后重试。"
            result, status, error = {}, "failed", message[:500]
        job = session.get(AdaptiveJob, job_id)
        if job is None or job.status == "cancelled":
            return
        job.status, job.error, job.finished_at = status, error, _now()
        job.result_json = json.dumps(result, ensure_ascii=False, default=str)
        session.commit()
        follow = NEXT.get(job.kind)
        if status == "succeeded" and follow and not result.get("stop_chain"):
            extra = {k: v for k, v in result.items() if k in ("question_ids",)}
            create_job(session, kind=follow, palace_id=int(scope.get("palace_id") or 0), extra=extra)
    from .engine import invalidate

    invalidate()


def _work() -> None:
    global _worker
    while True:
        with _lock:
            if not _queue:
                _worker = None
                return
            job_id = _queue.popleft()
        try:
            _run_one(job_id)
        except Exception:  # noqa: BLE001
            logger.exception("learning engine worker crashed on %s", job_id)


def _enqueue(job_ids: list[str]) -> None:
    global _worker
    with _lock:
        for job_id in job_ids:
            if job_id not in _queue:
                _queue.append(job_id)
        if _worker is None:
            _worker = threading.Thread(target=_work, name="learning-engine-jobs", daemon=True)
            _worker.start()


__all__ = ["KINDS", "call_ai", "cancel_job", "create_job", "list_jobs", "retry_job", "usage_today"]
