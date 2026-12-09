from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.palaces import PalaceQuizQuestion, QuizAttemptEvent
from memory_anki.modules.quiz.application.question_contracts import json_dump, json_load

FAST_CORRECT_DURATION_MS = 12_000


def record_attempt_event(
    session: Session, payload: dict[str, Any], *, commit: bool = True
) -> dict[str, Any]:
    question_id = _positive_int(payload.get("question_id"))
    question = session.get(PalaceQuizQuestion, question_id) if question_id else None
    is_correct = payload.get("is_correct") if isinstance(payload.get("is_correct"), bool) else None
    row = QuizAttemptEvent(
        question_id=question.id if question else question_id,
        palace_id=_positive_int(payload.get("palace_id")) or (question.palace_id if question else None),
        chapter_id=_positive_int(payload.get("chapter_id"))
        or ((question.classified_chapter_id or question.source_chapter_id) if question else None),
        scene=str(payload.get("scene") or "quiz")[:40],
        question_version=int(question.version_number if question else payload.get("question_version") or 1),
        answer_payload_json=json_dump(payload.get("answer_payload"), default={}),
        is_correct=is_correct,
        duration_ms=_non_negative_int(payload.get("duration_ms")),
        hint_count=_non_negative_int(payload.get("hint_count")) or 0,
        retry_count=_non_negative_int(payload.get("retry_count")) or 0,
        confidence=_bounded_int(payload.get("confidence"), 1, 5),
        ai_score=_bounded_float(payload.get("ai_score"), 0.0, 1.0),
    )
    session.add(row)
    if (
        bool(payload.get("update_question_stats"))
        and question is not None
        and question.deleted_at is None
        and is_correct is not None
    ):
        question.attempt_count += 1
        if is_correct:
            question.correct_count += 1
        else:
            question.incorrect_count += 1
        question.updated_at = utc_now_naive()
    session.flush()
    if commit:
        session.commit()
    return serialize_attempt_event(row)


def build_question_probe_signals(
    session: Session,
    question_ids: list[int],
    *,
    fast_threshold_ms: int = FAST_CORRECT_DURATION_MS,
) -> dict[int, dict[str, Any]]:
    clean_ids = sorted({int(qid) for qid in question_ids if int(qid) > 0})
    if not clean_ids:
        return {}
    events = (
        session.query(
            QuizAttemptEvent.question_id,
            QuizAttemptEvent.is_correct,
            QuizAttemptEvent.duration_ms,
            QuizAttemptEvent.created_at,
        )
        .filter(QuizAttemptEvent.question_id.in_(clean_ids), QuizAttemptEvent.is_correct.isnot(None))
        .order_by(QuizAttemptEvent.question_id.asc(), QuizAttemptEvent.created_at.desc(), QuizAttemptEvent.id.desc())
        .all()
    )
    grouped: dict[int, list[Any]] = {}
    for row in events:
        if row.question_id is None:
            continue
        bucket = grouped.setdefault(int(row.question_id), [])
        if len(bucket) < 10:
            bucket.append(row)

    signals: dict[int, dict[str, Any]] = {}
    for qid, rows in grouped.items():
        latest = rows[0]
        consecutive_correct = 0
        consecutive_fast_correct = 0
        fast_broken = False
        for item in rows:
            if item.is_correct is not True:
                break
            consecutive_correct += 1
            if not fast_broken:
                if item.duration_ms is None or int(item.duration_ms) <= fast_threshold_ms:
                    consecutive_fast_correct += 1
                else:
                    fast_broken = True
        signals[qid] = {
            "consecutive_correct": consecutive_correct,
            "consecutive_fast_correct": consecutive_fast_correct,
            "last_duration_ms": int(latest.duration_ms) if latest.duration_ms is not None else None,
            "last_is_correct": bool(latest.is_correct) if latest.is_correct is not None else None,
            "last_attempted_at": latest.created_at.isoformat() if latest.created_at else None,
        }
    return signals


def attach_probe_signals_to_serialized_questions(
    session: Session, items: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    ids = [int(item["id"]) for item in items if isinstance(item.get("id"), int) and int(item["id"]) > 0]
    signals = build_question_probe_signals(session, ids)
    for item in items:
        qid = int(item.get("id") or 0)
        if qid > 0 and qid in signals:
            item["probe_signal"] = signals[qid]
    return items


def serialize_attempt_event(row: QuizAttemptEvent) -> dict[str, Any]:
    return {
        "id": row.id,
        "question_id": row.question_id,
        "palace_id": row.palace_id,
        "chapter_id": row.chapter_id,
        "scene": row.scene,
        "question_version": row.question_version,
        "answer_payload": json_load(row.answer_payload_json, {}),
        "is_correct": row.is_correct,
        "duration_ms": row.duration_ms,
        "hint_count": row.hint_count,
        "retry_count": row.retry_count,
        "confidence": row.confidence,
        "ai_score": row.ai_score,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _positive_int(value: Any) -> int | None:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


def _non_negative_int(value: Any) -> int | None:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    return max(0, n)


def _bounded_int(value: Any, minimum: int, maximum: int) -> int | None:
    n = _non_negative_int(value)
    return None if n is None else max(minimum, min(maximum, n))


def _bounded_float(value: Any, minimum: float, maximum: float) -> float | None:
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return max(minimum, min(maximum, n))
