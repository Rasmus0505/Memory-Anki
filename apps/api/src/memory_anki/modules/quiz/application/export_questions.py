from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from memory_anki.infrastructure.db._tables.palaces import (
    FreestyleQuizAttempt,
    PalaceQuizQuestion,
    PalaceQuizQuestionNodeBinding,
    QuizAttemptEvent,
)

from .learning_progress_evidence import _submitted_answer
from .practice_progress import read_practice_progress
from .question_contracts import json_load
from .questions.serialization import serialize_question


def read_export_questions(session: Session, palace_ids: list[int]) -> list[dict]:
    if not palace_ids:
        return []
    with session.no_autoflush:
        bindings = session.query(PalaceQuizQuestionNodeBinding).filter(
            PalaceQuizQuestionNodeBinding.palace_id.in_(palace_ids),
        ).all()
        bound_ids = {b.question_id for b in bindings}
        questions = session.query(PalaceQuizQuestion).options(
            selectinload(PalaceQuizQuestion.segments),
            selectinload(PalaceQuizQuestion.source_chapter),
            selectinload(PalaceQuizQuestion.classified_chapter),
        ).filter(
            PalaceQuizQuestion.deleted_at.is_(None),
            or_(PalaceQuizQuestion.palace_id.in_(palace_ids), PalaceQuizQuestion.id.in_(bound_ids)),
        ).order_by(PalaceQuizQuestion.sort_order, PalaceQuizQuestion.id).all()
        qids = [q.id for q in questions]
        answered = {q.id for q in questions if q.attempt_count > 0}
        practice_progress = read_practice_progress(session)
        answered.update(
            item["question_id"] for item in practice_progress["items"]
            if item["question_id"] in qids and _submitted_answer(item["state"])
        )
        latest: dict[int, dict[str, Any]] = {}
        last_wrong: dict = {}
        event_rows = session.query(QuizAttemptEvent).filter(QuizAttemptEvent.question_id.in_(qids)).order_by(QuizAttemptEvent.created_at.desc(), QuizAttemptEvent.id.desc()).all()
        freestyle_rows = session.query(FreestyleQuizAttempt).filter(FreestyleQuizAttempt.question_id.in_(qids)).order_by(FreestyleQuizAttempt.created_at.desc(), FreestyleQuizAttempt.id.desc()).all()
        answered.update(row.question_id for row in event_rows + freestyle_rows if row.question_id is not None)
        for rows in (event_rows, freestyle_rows):
            for row in rows:
                if row.question_id is None:
                    continue
                item: dict[str, Any] = {
                    "correct": row.is_correct,
                    "answer": json_load(row.answer_payload_json, {}),
                    "created_at": row.created_at.isoformat() if row.created_at else "",
                }
                previous = latest.get(row.question_id)
                if previous is None or item["created_at"] > previous["created_at"]:
                    latest[row.question_id] = item
                previous_wrong = last_wrong.get(row.question_id)
                if row.is_correct is False and (previous_wrong is None or item["created_at"] > previous_wrong["created_at"]):
                    last_wrong[row.question_id] = item
        result = []
        for question in questions:
            item = serialize_question(question)
            item["bindings"] = [
                {"palace_id": b.palace_id, "node_uid": b.node_uid}
                for b in bindings if b.question_id == question.id
            ]
            item["answered"] = question.id in answered
            item["latest_attempt"] = latest.get(question.id)
            item["last_wrong_attempt"] = last_wrong.get(question.id)
            item["export_type"] = question.question_type
            if question.question_type == "multiple_choice":
                answer = item["answer_payload"]
                item["export_type"] = "multiple_choice" if isinstance(answer, dict) and len(answer.get("correct_option_ids") or []) > 1 else "single_choice"
            meta = item["source_meta"]
            kind = str(meta.get("source_kind") or "").lower() if isinstance(meta, dict) else ""
            is_ai = item["active_version_id"] != "original" or kind in {"ai", "ai_generated", "ai_generation", "ai_chapter_generated", "mindmap_review", "image_batch", "image_single", "text_files", "generated", "llm"}
            manual = meta.get("manual_import") if isinstance(meta, dict) else None
            is_exam = kind in {"exam", "real_exam", "past_exam", "past_paper"} or (isinstance(meta, dict) and meta.get("is_real_exam") is True) or (isinstance(manual, dict) and manual.get("source_group") == "真题典例")
            item["export_source"] = "ai" if is_ai else "exam" if is_exam else "unknown"
            result.append(item)
        return result


def list_export_palace_ids_with_wrong_questions(session: Session) -> set[int]:
    with session.no_autoflush:
        wrong_questions = session.query(PalaceQuizQuestion.id, PalaceQuizQuestion.palace_id).filter(
            PalaceQuizQuestion.deleted_at.is_(None), PalaceQuizQuestion.incorrect_count > 0,
        ).all()
        question_ids = [question_id for question_id, _ in wrong_questions]
        palace_ids = {palace_id for _, palace_id in wrong_questions if palace_id is not None}
        if question_ids:
            palace_ids.update(
                palace_id for (palace_id,) in session.query(PalaceQuizQuestionNodeBinding.palace_id).filter(
                    PalaceQuizQuestionNodeBinding.question_id.in_(question_ids),
                    PalaceQuizQuestionNodeBinding.palace_id.is_not(None),
                ).distinct().all()
            )
    return palace_ids
