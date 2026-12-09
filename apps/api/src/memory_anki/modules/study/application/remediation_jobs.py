"""AI 补漏出题任务：在服务器后台排队执行。

- 建任务后立即返回；后台线程逐个调用 AI，结果原文存进任务行。
- 页面关闭、手机锁屏都不影响；两台设备轮询同一张表，看到同一个进度。
- 服务重启时还没跑完的任务自动重新排队，不会卡在「生成中」。
- 题目解析与导入仍在前端做（复用已验证的解析器），导入后回写「插入了几题」。
"""

from __future__ import annotations

import json
import logging
import threading
import uuid
from collections import deque
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import RemediationJob

logger = logging.getLogger(__name__)

MAX_JOBS_PER_REQUEST = 20
MAX_ATTEMPTS = 3

_queue: deque[str] = deque()
_lock = threading.Lock()
_worker: threading.Thread | None = None
_recovered = False


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _iso(value: datetime | None) -> str | None:
    return value.replace(tzinfo=UTC).isoformat() if value else None


def _clean_count_limit(raw: object) -> dict[str, int | None] | None:
    if not isinstance(raw, dict):
        return None
    per_source_raw = raw.get("per_source")
    total_raw = raw.get("total")
    per_source: int | None = None
    total: int | None = None
    if isinstance(per_source_raw, (int, float)) and not isinstance(per_source_raw, bool) and per_source_raw >= 1:
        per_source = max(1, min(5, int(round(per_source_raw))))
    if isinstance(total_raw, (int, float)) and not isinstance(total_raw, bool) and total_raw >= 1:
        total = max(1, min(30, int(round(total_raw))))
    if per_source is None and total is None:
        return None
    return {"per_source": per_source, "total": total}


def _job_count_limit(job: RemediationJob) -> dict[str, int | None] | None:
    try:
        options = json.loads(job.ai_options_json or "{}")
    except (ValueError, TypeError):
        return None
    return _clean_count_limit(options.get("count_limit")) if isinstance(options, dict) else None


def job_payload(job: RemediationJob) -> dict[str, Any]:
    return {
        "job_id": job.job_id,
        "round_id": job.round_id,
        "status": job.status,
        "level": job.level,
        "title": job.title,
        "palace_id": job.palace_id,
        "unit_ids": json.loads(job.unit_ids_json or "[]"),
        "source_question_ids": json.loads(job.source_question_ids_json or "[]"),
        "count_limit": _job_count_limit(job),
        "raw_text": job.raw_text if job.status == "succeeded" else None,
        "error": job.error,
        "attempts": job.attempts,
        "imported_count": job.imported_count,
        "imported_note": job.imported_note,
        "created_at": _iso(job.created_at),
        "started_at": _iso(job.started_at),
        "finished_at": _iso(job.finished_at),
        "imported_at": _iso(job.imported_at),
    }


def _session_factory():
    from memory_anki.infrastructure.db._tables._base import engine

    return Session(engine)


def _run_one(job_id: str, session_factory=_session_factory) -> None:
    from memory_anki.modules.quiz.api import generate_remediation
    from memory_anki.modules.settings.api import SettingsAiRuntimeProvider

    with session_factory() as session:
        job = session.get(RemediationJob, job_id)
        if job is None or job.status not in ("queued", "running"):
            return
        job.status = "running"
        job.started_at = _now()
        job.attempts += 1
        session.commit()
        prompt, effort = job.prompt, job.effort
        try:
            route = json.loads(job.ai_options_json or "{}").get("route")
        except (ValueError, AttributeError):
            route = None
        scene = "preview" if int(job.level or 0) == 0 else "remediation"
        label = job.title or ""

        def release() -> None:
            # AI 调用可能要一两分钟：先把数据库连接还回去，别占着写锁。
            session.commit()

        try:
            text = generate_remediation(
                SettingsAiRuntimeProvider(session),
                prompt=prompt,
                reasoning_effort=effort,
                route=route,
                release_db=release,
                scene=scene,
                label=label,
            )
            outcome: dict[str, Any] = {"status": "succeeded", "raw_text": text, "error": None}
        except Exception as exc:  # noqa: BLE001 失败原因写进任务，前端可见、可重试
            logger.warning("remediation job %s failed: %s", job_id, exc)
            message = str(exc) or exc.__class__.__name__
            if "api_key" in message.lower() or "sk-" in message:
                message = "AI 调用失败，请检查模型配置后重试。"
            outcome = {"status": "failed", "error": message[:500]}
    with session_factory() as session:
        job = session.get(RemediationJob, job_id)
        if job is None or job.status == "cancelled":
            return
        job.status = outcome["status"]
        job.raw_text = outcome.get("raw_text")
        job.error = outcome.get("error")
        job.finished_at = _now()
        session.commit()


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
        except Exception:  # noqa: BLE001 单个任务出错不能拖死整条队列
            logger.exception("remediation worker crashed on %s", job_id)


def _enqueue(job_ids: list[str]) -> None:
    global _worker
    with _lock:
        for job_id in job_ids:
            if job_id not in _queue:
                _queue.append(job_id)
        if _worker is None:
            _worker = threading.Thread(target=_work, name="remediation-jobs", daemon=True)
            _worker.start()


def recover_interrupted(session: Session) -> None:
    """服务重启后：之前没跑完的任务重新排队。"""
    global _recovered
    if _recovered:
        return
    _recovered = True
    stuck = (
        session.query(RemediationJob)
        .filter(RemediationJob.status.in_(("queued", "running")))
        .order_by(RemediationJob.created_at)
        .all()
    )
    for job in stuck:
        job.status = "queued"
    session.commit()
    _enqueue([job.job_id for job in stuck])


def create_jobs(
    session: Session,
    *,
    round_id: str,
    jobs: list[dict[str, Any]],
    effort: str | None,
    route: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    from memory_anki.modules.quiz.api import clean_route

    base_options: dict[str, Any] = {"route": clean_route(route)} if clean_route(route) else {}
    if not jobs or len(jobs) > MAX_JOBS_PER_REQUEST:
        raise ValueError(f"一次最多 {MAX_JOBS_PER_REQUEST} 个出题任务")
    # 同一道错题的同一级已经有任务在排队 / 在出 / 出好了还没导入：不再重复出题，直接把那个任务还回去。
    # 两台设备同时打开、或者来回切出题方式时，前端各自的「已请求」记录对不上，这里是最后一道闸。
    active = _active_jobs(session, round_id)
    created: list[RemediationJob] = []
    reused: list[RemediationJob] = []
    for raw in jobs:
        prompt = str(raw.get("prompt") or "")
        if not prompt.strip():
            raise ValueError("出题素材为空")
        level = _level(raw)
        sources = {int(q) for q in raw.get("source_question_ids") or []}
        twin = next(
            (
                job
                for job in active
                if job.level == level and sources & set(json.loads(job.source_question_ids_json or "[]"))
            ),
            None,
        )
        if twin is not None:
            if twin not in reused:
                reused.append(twin)
            continue
        job_options = dict(base_options)
        count_limit = _clean_count_limit(raw.get("count_limit"))
        if count_limit is not None:
            job_options["count_limit"] = count_limit
        job = RemediationJob(
            job_id=f"rj-{uuid.uuid4().hex}",
            round_id=round_id,
            status="queued",
            level=level,  # 0 = 预习
            title=str(raw.get("title") or "")[:200],
            palace_id=int(raw["palace_id"]) if raw.get("palace_id") else None,
            unit_ids_json=json.dumps([str(u) for u in raw.get("unit_ids") or []]),
            source_question_ids_json=json.dumps(
                [int(q) for q in raw.get("source_question_ids") or []]
            ),
            prompt=prompt,
            ai_options_json=json.dumps(job_options),
            effort=effort if effort in ("off", "low", "medium", "high") else None,
            created_at=_now(),
        )
        session.add(job)
        created.append(job)
        active.append(job)
    session.commit()
    _enqueue([job.job_id for job in created])
    return [job_payload(job) for job in [*created, *reused]]


def _level(raw: dict[str, Any]) -> int:
    value = raw.get("level")
    return max(0, min(int(value if value is not None else 1), 9))


def _active_jobs(session: Session, round_id: str) -> list[RemediationJob]:
    rows = (
        session.query(RemediationJob)
        .filter(RemediationJob.round_id == round_id)
        .filter(RemediationJob.status.in_(("queued", "running", "succeeded")))
        .all()
    )
    return [job for job in rows if job.status != "succeeded" or job.imported_at is None]


def list_jobs(session: Session, *, round_id: str) -> list[dict[str, Any]]:
    recover_interrupted(session)
    rows = (
        session.query(RemediationJob)
        .filter(RemediationJob.round_id == round_id)
        .order_by(RemediationJob.created_at.asc())
        .all()
    )
    return [job_payload(job) for job in rows]


def _job(session: Session, job_id: str) -> RemediationJob:
    job = session.get(RemediationJob, job_id)
    if job is None:
        raise ValueError("任务不存在")
    return job


def retry_job(session: Session, *, job_id: str) -> dict[str, Any]:
    job = _job(session, job_id)
    if job.status not in ("failed", "cancelled"):
        return job_payload(job)
    job.status, job.error, job.raw_text, job.finished_at = "queued", None, None, None
    session.commit()
    _enqueue([job.job_id])
    return job_payload(job)


def cancel_job(session: Session, *, job_id: str) -> dict[str, Any]:
    job = _job(session, job_id)
    if job.status in ("queued", "running"):
        job.status, job.finished_at = "cancelled", _now()
        session.commit()
    return job_payload(job)


def mark_imported(session: Session, *, job_id: str, count: int, note: str) -> dict[str, Any]:
    job = _job(session, job_id)
    if job.imported_at is None:
        job.imported_at = _now()
        job.imported_count = max(0, int(count))
        job.imported_note = note[:500]
        session.commit()
    return job_payload(job)
