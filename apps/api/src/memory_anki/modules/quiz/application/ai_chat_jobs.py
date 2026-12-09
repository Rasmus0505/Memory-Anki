"""刷题流「AI 问」的后台生成任务。

回答在服务器的后台线程里生成，和浏览器的连接脱钩：
- 收起面板、切到下一题、手机切后台、网络抖一下，都不会让回答停下；
- 浏览器随时可以重新接上（回放已生成的部分再继续实时推送）；
- 只有用户点「停止」（POST .../stop）才会真正停止，并保存停止前的部分。

生成过程中每隔一小段时间把已生成的正文写回数据库，换设备打开也能看到进度。
任务表只在本进程内存里（桌面版是单进程），服务重启后残留的「生成中」消息按中断处理。
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from . import ai_question_chat as chat

logger = logging.getLogger(__name__)

PERSIST_INTERVAL_SECONDS = 1.5
HEARTBEAT_SECONDS = 10.0
KEEP_FINISHED_SECONDS = 300.0

ErrorMapper = Callable[[Exception], str]


@dataclass
class ReplyJob:
    plan: chat.AskPlan
    started_at: float = field(default_factory=time.time)
    events: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    finished: bool = False
    finished_at: float = 0.0
    content: str = ""
    usage: dict[str, Any] = field(default_factory=dict)
    stop_requested: threading.Event = field(default_factory=threading.Event)
    cond: threading.Condition = field(default_factory=threading.Condition)
    finalize_lock: threading.Lock = field(default_factory=threading.Lock)
    finalized: bool = False

    def finalize(self, new_session: Callable[[], Session], event: str, *, status: str, error: str = "") -> dict[str, Any] | None:
        """Write the final row and emit the last event — exactly once, whoever gets here first."""
        with self.finalize_lock:
            if self.finalized:
                return None
            self.finalized = True
            content = self.content if status == "error" else self.content.strip()
            message = chat.finish_reply(new_session, self.plan, content=content, status=status, error=error)
            payload: dict[str, Any] = {"message": message}
            if self.usage:
                payload["usage"] = dict(self.usage)
            if event == "error":
                payload["detail"] = error
            self.publish(event, payload, final=True)
            return message

    @property
    def message_id(self) -> int:
        return self.plan.assistant_message_id

    @property
    def thread_id(self) -> str:
        return self.plan.thread_id

    def publish(self, event: str, payload: dict[str, Any], *, final: bool = False) -> bool:
        """Append an event for every listener. Returns False if the job had already finished."""
        with self.cond:
            if self.finished:
                return False
            self.events.append((event, payload))
            if final:
                self.finished = True
                self.finished_at = time.time()
            self.cond.notify_all()
            return True

    def iter_events(self, heartbeat: float = HEARTBEAT_SECONDS) -> Iterator[tuple[str, dict[str, Any]]]:
        """Replay everything so far, then follow live until the job finishes."""
        index = 0
        while True:
            with self.cond:
                if index >= len(self.events) and not self.finished:
                    self.cond.wait(timeout=heartbeat)
                batch = self.events[index:]
                index += len(batch)
                done = self.finished and index >= len(self.events)
            if not batch and not done:
                yield "ping", {"elapsed": round(time.time() - self.started_at, 1)}
            yield from batch
            if done:
                return


_jobs: dict[int, ReplyJob] = {}
_lock = threading.Lock()


def _prune() -> None:
    now = time.time()
    for key, job in list(_jobs.items()):
        if job.finished and now - job.finished_at > KEEP_FINISHED_SECONDS:
            _jobs.pop(key, None)


def get_job(message_id: int) -> ReplyJob | None:
    with _lock:
        return _jobs.get(int(message_id))


def is_live(message_id: int) -> bool:
    job = get_job(message_id)
    return job is not None and not job.finished


def live_job_for_thread(thread_id: str) -> ReplyJob | None:
    with _lock:
        for job in _jobs.values():
            if job.thread_id == thread_id and not job.finished:
                return job
    return None


def start(
    plan: chat.AskPlan,
    new_session: Callable[[], Session],
    *,
    friendly_error: ErrorMapper,
    run_inline: bool = False,
) -> ReplyJob:
    job = ReplyJob(plan=plan)
    job.publish(
        "meta",
        {
            "thread": plan.thread,
            "user_message": plan.user_message,
            "assistant_message_id": plan.assistant_message_id,
            "started_at": job.started_at,
        },
    )
    with _lock:
        _prune()
        _jobs[job.message_id] = job
    if run_inline:
        _run(job, new_session, friendly_error)
    else:
        threading.Thread(
            target=_run, args=(job, new_session, friendly_error), name=f"quiz-ai-{job.message_id}", daemon=True
        ).start()
    return job


def stop(message_id: int, new_session: Callable[[], Session]) -> dict[str, Any] | None:
    """User pressed 停止: save what we have right away, even if the model is mid-wait."""
    job = get_job(message_id)
    if job is None or job.finished:
        return None
    job.stop_requested.set()
    return job.finalize(new_session, "done", status="stopped")


def _run(job: ReplyJob, new_session: Callable[[], Session], friendly_error: ErrorMapper) -> None:
    parts: list[str] = []
    last_persist = time.time()
    stage = ""

    def set_stage(name: str, **extra: Any) -> None:
        nonlocal stage
        if name == stage and not extra:
            return
        stage = name
        job.publish("status", {"stage": name, "elapsed": round(time.time() - job.started_at, 1), **extra})

    def on_thinking(text: str) -> None:
        if job.stop_requested.is_set() or not text:
            return
        set_stage("thinking")
        job.publish("thinking", {"text": text})

    set_stage("connecting")
    try:
        def on_switch(relay: str) -> None:
            if not job.stop_requested.is_set():
                set_stage("switching", relay=relay)

        def on_usage(info: dict[str, Any]) -> None:
            job.usage = dict(info)

        for delta in chat.iter_reply(
            job.plan, on_thinking=on_thinking, on_status=set_stage, on_switch=on_switch, on_usage=on_usage
        ):
            if job.stop_requested.is_set():
                return
            if not delta:
                continue
            set_stage("writing")
            parts.append(delta)
            job.content = "".join(parts)
            job.publish("delta", {"text": delta})
            now = time.time()
            if now - last_persist >= PERSIST_INTERVAL_SECONDS:
                last_persist = now
                try:
                    chat.save_partial(new_session, job.plan, content=job.content)
                except Exception:  # noqa: BLE001 - progress snapshots are best-effort
                    logger.debug("quiz ai partial save failed", exc_info=True)
    except Exception as exc:  # noqa: BLE001 - mapped to a readable reason below
        if job.stop_requested.is_set():
            return
        logger.warning("quiz ai chat failed: %s", exc.__class__.__name__)
        job.finalize(new_session, "error", status="error", error=friendly_error(exc))
        return
    if job.stop_requested.is_set():
        return
    if not job.content.strip():
        job.finalize(
            new_session, "error", status="error",
            error="模型没有返回任何内容，可能触发了安全拦截或中转站异常，请重试或换个问法。",
        )
        return
    job.finalize(new_session, "done", status="done")
