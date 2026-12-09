from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.modules.quiz.application.learning_loop import (
    build_question_probe_signals,
    record_attempt_event,
)
from memory_anki.modules.quiz.application.question_contracts import json_dump


def test_attempt_events_update_stats_and_probe_signals(db_session):
    palace = Palace(title="生物", description="")
    db_session.add(palace)
    db_session.flush()
    question = PalaceQuizQuestion(
        palace_id=palace.id,
        question_type="short_answer",
        stem="请解释有丝分裂为何能够保持遗传信息稳定。",
        answer_payload_json=json_dump({"reference_answer": "复制后平均分配染色体。"}, default={}),
        analysis="考查因果解释与概念重建。",
        lifecycle_status="published",
        evidence_json="[]",
        difficulty=3,
    )
    db_session.add(question)
    db_session.commit()
    record_attempt_event(
        db_session,
        {
            "question_id": question.id,
            "scene": "freestyle_today",
            "is_correct": True,
            "duration_ms": 4000,
            "update_question_stats": True,
            "answer_payload": {"user_answer": "回答"},
        },
    )
    signals = build_question_probe_signals(db_session, [question.id])
    assert signals[question.id]["consecutive_correct"] == 1
    assert signals[question.id]["consecutive_fast_correct"] == 1
    assert question.attempt_count == 1
    assert question.correct_count == 1
