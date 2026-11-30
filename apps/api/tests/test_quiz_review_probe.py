from __future__ import annotations

from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.modules.practice.application.remediation_service import (
    get_remediation_session,
    save_remediation_session,
)
from memory_anki.modules.quiz.application.learning_loop import (
    attach_probe_signals_to_serialized_questions,
    build_question_probe_signals,
    record_attempt_event,
)
from memory_anki.modules.quiz.application.question_contracts import json_dump
from memory_anki.modules.quiz.application.questions.commands import batch_create_questions
from memory_anki.modules.quiz.application.questions.serialization import serialize_question_rows
from memory_anki.modules.quiz.application.questions.source_meta import (
    REVIEW_CONDENSED_SOURCE_KIND,
    is_review_condensed_source_meta,
    normalize_source_meta,
)


def _create_palace(db_session, title: str = "中教史·先秦") -> Palace:
    palace = Palace(
        title=title,
        description="",
        editor_doc=json_dump(
            {
                "root": {
                    "data": {"uid": "root-1", "text": title},
                    "children": [
                        {"data": {"uid": "node-1", "text": "春秋战国私学"}, "children": []}
                    ],
                }
            },
            default={},
        ),
    )
    db_session.add(palace)
    db_session.commit()
    return palace


def test_review_condensed_source_meta_is_preserved(db_session):
    palace = _create_palace(db_session)
    created = batch_create_questions(
        db_session,
        palace.id,
        [
            {
                "question_type": "matching",
                "stem": "将思想家与核心主张连线",
                "options": [],
                "answer_payload": {
                    "pairs": [
                        {"left_id": "L1", "left": "孔子", "right_id": "R1", "right": "有教无类"},
                        {"left_id": "L2", "left": "孟子", "right_id": "R2", "right": "明人伦"},
                    ]
                },
                "analysis": "儒家代表人物核心主张对应。",
                "source_meta": {
                    "source_kind": REVIEW_CONDENSED_SOURCE_KIND,
                    "condensed_style": "skeleton_trap",
                    "condensed_unit_id": "unit:10",
                    "condensed_unit_title": "春秋战国私学",
                    "condensed_pack_id": "pack-1",
                    "covered_nodes": ["孔子", "孟子"],
                    "trap_note": "区分有教无类与明人伦",
                },
            }
        ],
    )
    assert len(created) == 1
    meta = created[0]["source_meta"]
    assert is_review_condensed_source_meta(meta) is True
    assert meta["condensed_style"] == "skeleton_trap"
    assert meta["condensed_unit_id"] == "unit:10"
    assert meta["condensed_unit_title"] == "春秋战国私学"
    assert meta["condensed_pack_id"] == "pack-1"
    assert meta["covered_nodes"] == ["孔子", "孟子"]
    assert meta["trap_note"] == "区分有教无类与明人伦"
    assert normalize_source_meta({"source_kind": "manual"})["condensed_style"] is None


def test_attempt_event_updates_question_stats_and_probe_signals(db_session):
    palace = _create_palace(db_session)
    question = PalaceQuizQuestion(
        palace_id=palace.id,
        question_type="true_false",
        stem="《学记》是世界上最早专门论述教育问题的著作。",
        answer_payload_json=json_dump({"correct_answer": True, "false_explanation": ""}, default={}),
        analysis="《学记》出自《礼记》。",
    )
    db_session.add(question)
    db_session.commit()

    # 1) Wrong attempt first
    record_attempt_event(
        db_session,
        {
            "question_id": question.id,
            "scene": "palace_quiz",
            "is_correct": False,
            "duration_ms": 18500,
            "update_question_stats": True,
        },
    )
    # 2) Slow correct attempt (> 12s)
    record_attempt_event(
        db_session,
        {
            "question_id": question.id,
            "scene": "palace_quiz",
            "is_correct": True,
            "duration_ms": 19000,
            "update_question_stats": True,
        },
    )
    # 3) Fast correct attempt (<= 12s)
    record_attempt_event(
        db_session,
        {
            "question_id": question.id,
            "scene": "palace_quiz",
            "is_correct": True,
            "duration_ms": 4200,
            "update_question_stats": True,
        },
    )
    db_session.refresh(question)
    assert question.attempt_count == 3
    assert question.correct_count == 2
    assert question.incorrect_count == 1

    signals = build_question_probe_signals(db_session, [question.id])
    sig = signals[question.id]
    assert sig["consecutive_correct"] == 2
    assert sig["consecutive_fast_correct"] == 1
    assert sig["last_duration_ms"] == 4200
    assert sig["last_is_correct"] is True

    # 4) Another fast correct -> fast streak reaches 2
    record_attempt_event(
        db_session,
        {
            "question_id": question.id,
            "scene": "palace_quiz",
            "is_correct": True,
            "duration_ms": 3800,
            "update_question_stats": True,
        },
    )
    rows = serialize_question_rows([question])
    attach_probe_signals_to_serialized_questions(db_session, rows)
    assert rows[0]["probe_signal"]["consecutive_correct"] == 3
    assert rows[0]["probe_signal"]["consecutive_fast_correct"] == 2
    assert rows[0]["probe_signal"]["last_duration_ms"] == 3800


def test_remediation_session_persists_probe_review_state(db_session):
    save_remediation_session(
        db_session,
        round_id="round-probe-1",
        payload={
            "rounds": [],
            "activeRoundNumber": 1,
            "activeIndex": 0,
            "probeReview": {
                "mode": "probe",
                "expandedUnitIds": ["unit:1"],
                "ratedUnits": {"unit:2": 3},
            },
        },
    )
    loaded = get_remediation_session(db_session, "round-probe-1")
    assert loaded["exists"] is True
    assert loaded["payload"]["probeReview"] == {
        "mode": "probe",
        "expandedUnitIds": ["unit:1"],
        "ratedUnits": {"unit:2": 3},
    }
