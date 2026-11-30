from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.palaces import PalaceQuizQuestion, QuizAttemptEvent
from memory_anki.modules.quiz.application.question_contracts import json_dump, json_load
from memory_anki.modules.quiz.application.question_schema import serialize_question

FAST_CORRECT_DURATION_MS = 12_000


def record_attempt_event(
    session: Session, payload: dict[str, Any], *, commit: bool = True
) -> dict[str, Any]:
    question_id = _positive_int(payload.get("question_id"))
    question = session.get(PalaceQuizQuestion, question_id) if question_id else None
    confidence = _bounded_int(payload.get("confidence"), 1, 5)
    is_correct = payload.get("is_correct") if isinstance(payload.get("is_correct"), bool) else None
    row = QuizAttemptEvent(
        question_id=question.id if question else question_id,
        palace_id=_positive_int(payload.get("palace_id"))
        or (question.palace_id if question else None),
        chapter_id=_positive_int(payload.get("chapter_id"))
        or ((question.classified_chapter_id or question.source_chapter_id) if question else None),
        scene=str(payload.get("scene") or "quiz")[:40],
        question_version=int(
            question.version_number if question else payload.get("question_version") or 1
        ),
        answer_payload_json=json_dump(payload.get("answer_payload"), default={}),
        is_correct=is_correct,
        duration_ms=_non_negative_int(payload.get("duration_ms")),
        hint_count=_non_negative_int(payload.get("hint_count")) or 0,
        retry_count=_non_negative_int(payload.get("retry_count")) or 0,
        confidence=confidence,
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
    """Compute per-question probe signals (streak, fast streak, last duration) in one query."""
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
        .filter(
            QuizAttemptEvent.question_id.in_(clean_ids),
            QuizAttemptEvent.is_correct.isnot(None),
        )
        .order_by(
            QuizAttemptEvent.question_id.asc(),
            QuizAttemptEvent.created_at.desc(),
            QuizAttemptEvent.id.desc(),
        )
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
    session: Session,
    items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    ids = [
        int(item["id"])
        for item in items
        if isinstance(item.get("id"), int) and int(item["id"]) > 0
    ]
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


def review_question_quality(question: PalaceQuizQuestion) -> dict[str, Any]:
    evidence = json_load(question.evidence_json, [])
    issues: list[str] = []
    if not evidence:
        issues.append("缺少可追溯来源证据")
    if len(question.stem.strip()) < 8:
        issues.append("题干过短，可能缺少有效回忆线索")
    if not question.analysis.strip():
        issues.append("缺少解析")
    answer = json_load(question.answer_payload_json, {})
    if not answer:
        issues.append("缺少结构化答案")
    if question.question_type == "multiple_choice":
        options = json_load(question.options_json, [])
        correct = str(answer.get("correct_option_id") or "")
        option_ids = {str(item.get("id") or "") for item in options if isinstance(item, dict)}
        if len(options) < 3:
            issues.append("选择题有效选项少于三个")
        if correct not in option_ids:
            issues.append("正确选项不在选项列表中")
    score = max(0.0, 1.0 - len(issues) * 0.2)
    return {
        "passed": not issues,
        "score": score,
        "issues": issues,
        "reviewed_at": utc_now_naive().isoformat(),
        "reviewer": "rule_engine_v1",
    }


def review_and_store_question_quality(session: Session, question_id: int) -> dict[str, Any]:
    question = session.get(PalaceQuizQuestion, question_id)
    if question is None or question.deleted_at is not None:
        raise ValueError("题目不存在。")
    review = review_question_quality(question)
    question.quality_score = float(review["score"])
    question.quality_review_json = json_dump(review, default={})
    session.commit()
    return {"review": review, "question": serialize_question(question)}


def list_review_queue(
    session: Session, *, palace_id: int | None = None, limit: int = 100
) -> list[dict[str, Any]]:
    del session, palace_id, limit
    return []


def transition_question(session: Session, question_id: int, status: str) -> dict[str, Any]:
    del session, question_id, status
    raise ValueError("题目不再区分发布状态。")


def build_mastery_profile(
    session: Session, *, palace_id: int | None = None, limit: int = 100
) -> list[dict[str, Any]]:
    query = session.query(PalaceQuizQuestion).filter(PalaceQuizQuestion.deleted_at.is_(None))
    if palace_id:
        query = query.filter(PalaceQuizQuestion.palace_id == palace_id)
    questions = query.limit(max(1, min(limit, 500))).all()
    result: list[dict[str, Any]] = []
    now = utc_now_naive()
    if questions:
        qids = [q.id for q in questions]
        # Window query for last 20 attempts per question
        events_query = (
            session.query(
                QuizAttemptEvent.question_id,
                QuizAttemptEvent.is_correct,
                QuizAttemptEvent.hint_count,
                QuizAttemptEvent.retry_count,
                QuizAttemptEvent.confidence,
                QuizAttemptEvent.created_at,
            )
            .filter(QuizAttemptEvent.question_id.in_(qids))
            .order_by(QuizAttemptEvent.question_id, QuizAttemptEvent.created_at.desc())
            .limit(20)
            .all()
        )
        events_by_qid: dict[int, list[Any]] = {}
        for e in events_query:
            events_by_qid.setdefault(e.question_id, []).append(e)
        for question in questions:
            qid = question.id
            events = events_by_qid.get(qid, [])
            if not events:
                score, label, reason = 0.35, "unseen", "尚无统一作答事件"
            else:
                weighted = 0.0
                weight_total = 0.0
                for index, event in enumerate(events):
                    recency_weight = 1.0 / (1.0 + index * 0.15)
                    value = 1.0 if event.is_correct else 0.0
                    if event.hint_count:
                        value -= min(0.35, event.hint_count * 0.12)
                    if event.retry_count:
                        value -= min(0.25, event.retry_count * 0.1)
                    if event.confidence is not None:
                        value += (event.confidence - 3) * 0.05
                    weighted += max(0.0, min(1.0, value)) * recency_weight
                    weight_total += recency_weight
                score = weighted / weight_total if weight_total else 0.0
                latest = events[0]
                if latest.created_at and now - latest.created_at > timedelta(days=14):
                    score *= 0.85
                label = "stable" if score >= 0.8 else "reinforce" if score >= 0.5 else "weak"
                reason = "综合正确率、提示、重试、信心和近期性计算"
            result.append(
                {
                    "question_id": qid,
                    "palace_id": question.palace_id,
                    "score": round(score, 3),
                    "label": label,
                    "reason": reason,
                    "question": serialize_question(question),
                }
            )
    return sorted(result, key=lambda item: (item["score"], item["question_id"]))


def _positive_int(value: Any) -> int | None:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _non_negative_int(value: Any) -> int | None:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return max(0, number)


def _bounded_int(value: Any, minimum: int, maximum: int) -> int | None:
    number = _non_negative_int(value)
    return None if number is None else max(minimum, min(maximum, number))


def _bounded_float(value: Any, minimum: float, maximum: float) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return max(minimum, min(maximum, number))
