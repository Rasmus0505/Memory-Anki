"""一次性把旧库导入新核心的表（旧表只读，可重复运行）。

- 每个复习单元：旧的有效评分 → ``history`` 行（只供分析）；旧库**当前存的排期**
  → ``baseline`` 行 + ``unit_schedule``。不从历史重算：旧库有 79/137 个单元的排期
  被批量脚本、冲刺压缩、手动改期直接改过，重算会改掉你看到的复习日。
- 做题记录：``quiz_attempt_events`` + ``freestyle_quiz_attempts`` → ``question_attempt``。
- 进行中的轮次：范围 + 设置 + 刷题进度（一条 ``seeded`` 事件）+ AI 补漏状态。

所有行的事件编号带 ``migration:`` 前缀且唯一，重复运行不会重复写入。
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import (
    QuestionAttempt,
    ReviewLog,
    StudyRound,
    StudyRoundEvent,
)
from memory_anki.modules.memory.public.queries import list_round_unit_ratings
from memory_anki.modules.study_engine import FsrsCard, Intraday, UnitSchedule, as_utc
from memory_anki.modules.study_engine.quiz_codec import encode_event, encode_settings
from memory_anki.modules.study_engine.quiz_round import RoundEvent
from memory_anki.modules.study_engine.schedule_codec import encode

from .legacy_round import legacy_round_parts
from .schedule_rows import write_schedule_row


@dataclass
class ImportReport:
    units: int = 0
    history_rows: int = 0
    attempts: int = 0
    rounds: int = 0
    skipped_existing: int = 0
    notes: list[str] = field(default_factory=list)


def _dt(value: Any) -> datetime | None:
    if not value:
        return None
    return value if isinstance(value, datetime) else datetime.fromisoformat(str(value))


def _d(value: Any) -> date | None:
    if not value:
        return None
    return value if isinstance(value, date) else date.fromisoformat(str(value)[:10])


def _required_day(value: Any, unit_id: Any) -> date:
    parsed = _d(value)
    if parsed is None:
        raise ValueError(f"unit {unit_id} has no due_date")
    return parsed


def legacy_unit_schedule(row: Any) -> UnitSchedule:
    """旧 ``review_unit_states`` 一行 → 引擎排期（无时区的时间按 UTC）。"""

    def aware(value: Any) -> datetime | None:
        parsed = _dt(value)
        return as_utc(parsed) if parsed else None

    return UnitSchedule(
        unit_id=str(row.id),
        due_date=_required_day(row.due_date, row.id),
        has_passed=bool(row.has_passed),
        stage_index=int(row.stage_index or 0),
        card=FsrsCard(
            stability=row.fsrs_stability,
            difficulty=row.fsrs_difficulty,
            state=int(row.fsrs_state) if row.fsrs_state is not None else 1,
            step=row.fsrs_step,
            due_at=aware(row.fsrs_due_at),
            last_review=aware(row.fsrs_last_review),
        ),
        intraday=Intraday(
            day=_d(row.intraday_day),
            due_at=aware(row.intraday_due_at),
            retries=int(row.intraday_retries or 0),
            step_pending=bool(row.intraday_step_pending),
        ),
        early_step=row.early_step,
        lapse_original_days=row.lapse_original_interval_days,
        lapse_started_on=_d(row.lapse_started_on),
        last_passed_at=aware(row.last_passed_at),
    )


def _existing_event_ids(session: Session, model: Any, prefix: str) -> set[str]:
    rows = session.query(model.event_id).filter(model.event_id.like(f"{prefix}%")).all()
    return {row[0] for row in rows}


def _import_units(session: Session, *, migrated_at: datetime, report: ImportReport) -> None:
    existing = _existing_event_ids(session, ReviewLog, "migration:")
    units = session.execute(text("SELECT * FROM review_unit_states ORDER BY id")).all()
    history = session.execute(
        text(
            "SELECT id, unit_id, rating, created_at, encounter_id FROM review_unit_rating_operations "
            "WHERE undone_at IS NULL AND replaced_at IS NULL ORDER BY created_at, id"
        )
    ).all()
    for op in history:
        event_id = f"migration:history:{op.id}"
        if event_id in existing:
            continue
        session.add(
            ReviewLog(
                event_id=event_id,
                unit_id=str(op.unit_id),
                kind="history",
                rating=int(op.rating),
                source="migration",
                occurred_at=_dt(op.created_at) or migrated_at,
                schedule_json="{}",
            )
        )
        report.history_rows += 1
    for row in units:
        event_id = f"migration:baseline:{row.id}"
        if event_id in existing:
            report.skipped_existing += 1
            continue
        schedule = legacy_unit_schedule(row)
        log = ReviewLog(
            event_id=event_id,
            unit_id=schedule.unit_id,
            kind="baseline",
            source="migration",
            occurred_at=migrated_at,
            schedule_json=json.dumps(encode(schedule), ensure_ascii=False, sort_keys=True),
        )
        session.add(log)
        session.flush()
        write_schedule_row(session, schedule, log_seq=log.seq)
        report.units += 1


def _import_attempts(session: Session, report: ImportReport) -> None:
    existing = _existing_event_ids(session, QuestionAttempt, "migration:")
    palace_rows = session.execute(
        text(
            "SELECT id, question_id, palace_id, scene, answer_payload_json, is_correct, "
            "duration_ms, created_at FROM quiz_attempt_events ORDER BY id"
        )
    ).all()
    for r in palace_rows:
        event_id = f"migration:qae:{r.id}"
        if event_id in existing:
            continue
        session.add(
            QuestionAttempt(
                event_id=event_id,
                question_id=int(r.question_id) if r.question_id is not None else None,
                palace_id=r.palace_id,
                source="migration_palace",
                correct=None if r.is_correct is None else bool(r.is_correct),
                answer_json=json.dumps(
                    {"scene": r.scene, "answer": json.loads(r.answer_payload_json or "{}")},
                    ensure_ascii=False,
                ),
                duration_ms=r.duration_ms,
                answered_at=_dt(r.created_at),
            )
        )
        report.attempts += 1
    free_rows = session.execute(
        text(
            "SELECT id, question_id, palace_id, mode, answer_payload_json, is_correct, created_at "
            "FROM freestyle_quiz_attempts ORDER BY id"
        )
    ).all()
    for r in free_rows:
        event_id = f"migration:fqa:{r.id}"
        if event_id in existing:
            continue
        session.add(
            QuestionAttempt(
                event_id=event_id,
                question_id=int(r.question_id) if r.question_id is not None else None,
                palace_id=r.palace_id,
                source="migration_freestyle",
                correct=None if r.is_correct is None else bool(r.is_correct),
                answer_json=json.dumps(
                    {"mode": r.mode, "answer": json.loads(r.answer_payload_json or "{}")},
                    ensure_ascii=False,
                ),
                answered_at=_dt(r.created_at),
            )
        )
        report.attempts += 1


def _import_rounds(session: Session, *, migrated_at: datetime, report: ImportReport) -> None:
    rows = session.execute(
        text("SELECT * FROM freestyle_round_states WHERE status = 'active' ORDER BY updated_at")
    ).all()
    remediation = {
        r.round_id: r.payload_json
        for r in session.execute(
            text("SELECT round_id, payload_json FROM freestyle_remediation_sessions")
        ).all()
    }
    seen_workspaces: set[str] = set()
    for row in sorted(rows, key=lambda r: str(r.updated_at or ""), reverse=True):
        workspace = str(row.workspace or "primary")
        if workspace in seen_workspaces:
            report.notes.append(f"workspace {workspace}: older active round {row.round_id} skipped")
            continue
        seen_workspaces.add(workspace)
        with session.no_autoflush:
            exists = session.get(StudyRound, row.round_id) is not None
        if exists:
            report.skipped_existing += 1
            continue
        parts = legacy_round_parts(row.plan_json, row.config_json)
        session.add(
            StudyRound(
                round_id=row.round_id,
                workspace=workspace,
                status="active",
                scope_json=json.dumps(parts.scope, ensure_ascii=False, sort_keys=True),
                settings_json=json.dumps(
                    {
                        "quiz": encode_settings(parts.settings),
                        "legacy_config": parts.config,
                        # 旧版本轮已经写进排期的单元评分：新版不再重复写入。
                        "legacy_synced_ratings": list_round_unit_ratings(session, row.round_id),
                    },
                    ensure_ascii=False,
                    sort_keys=True,
                ),
                remediation_json=remediation.get(row.round_id) or "{}",
                legacy_round_id=row.round_id,
                created_at=_dt(row.created_at) or migrated_at,
            )
        )
        session.flush()
        seed = RoundEvent(
            event_id=f"migration:seed:{row.round_id}", kind="seeded", progress=parts.progress
        )
        session.add(
            StudyRoundEvent(
                event_id=seed.event_id,
                round_id=row.round_id,
                stream="quiz",
                kind="seeded",
                payload_json=json.dumps(encode_event(seed), ensure_ascii=False, sort_keys=True),
                device="migration",
                created_at=migrated_at,
            )
        )
        report.rounds += 1


def import_legacy(session: Session, *, migrated_at: datetime) -> ImportReport:
    """在一个事务里导入全部；调用方负责 commit。"""
    report = ImportReport()
    _import_units(session, migrated_at=migrated_at, report=report)
    _import_attempts(session, report)
    _import_rounds(session, migrated_at=migrated_at, report=report)
    session.flush()
    return report
