"""出题上下文里的错题历史：每道题最近几次做错、当时误选了什么。"""

from __future__ import annotations

import json
from datetime import datetime, timedelta

from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.infrastructure.db._tables.study import QuestionAttempt
from memory_anki.modules.quiz.presentation import router as quiz_router


def _seed(session) -> int:
    palace = Palace(title="教育学原理", description="", editor_doc=None)
    session.add(palace)
    session.flush()
    question = PalaceQuizQuestion(
        palace_id=palace.id,
        question_type="multiple_choice",
        stem="壬寅学制与癸卯学制",
        options_json=json.dumps(
            [
                {"id": "A", "text": "壬寅学制"},
                {"id": "B", "text": "癸卯学制"},
                {"id": "C", "text": "壬子癸丑学制"},
                {"id": "D", "text": "壬戌学制"},
            ],
            ensure_ascii=False,
        ),
        answer_payload_json=json.dumps({"correct_option_id": "B"}, ensure_ascii=False),
        analysis="",
        source_meta_json=json.dumps({"source_kind": "manual"}),
    )
    session.add(question)
    session.commit()
    return question.id


def _attempt(session, qid: int, *, correct: bool, selected: str, at: datetime, tag: str) -> None:
    session.add(
        QuestionAttempt(
            event_id=f"attempt:{tag}",
            question_id=qid,
            palace_id=1,
            round_id="r-1",
            source="quiz_flow",
            correct=correct,
            answer_json=json.dumps({"selectedOptionId": selected, "resolved": True}, ensure_ascii=False),
            answered_at=at,
        )
    )


def test_wrong_history_returns_recent_wrong_choices_newest_first(make_client, session_factory) -> None:
    session = session_factory()
    try:
        qid = _seed(session)
        base = datetime(2026, 12, 1, 10, 0, 0)
        # 最早错选 A，中间错选 C，最近错选 D；答对的记录不该出现在历史里。
        _attempt(session, qid, correct=False, selected="A", at=base, tag="w1")
        _attempt(session, qid, correct=True, selected="B", at=base + timedelta(days=1), tag="r1")
        _attempt(session, qid, correct=False, selected="C", at=base + timedelta(days=2), tag="w2")
        _attempt(session, qid, correct=False, selected="D", at=base + timedelta(days=3), tag="w3")
        session.commit()
    finally:
        session.close()

    client = make_client(quiz_router)
    body = client.post(
        "/api/v1/quiz-remediation/wrong-history", json={"question_ids": [qid], "limit_per_question": 3}
    ).json()

    history = body["history"][str(qid)]
    assert [item["selected_option_id"] for item in history] == ["D", "C", "A"]
    # 选项字母要换成文字，AI 读文字才有用。
    assert history[0]["selected_text"] == "壬戌学制"
    assert history[0]["correct_text"] == "癸卯学制"


def test_wrong_history_caps_per_question_and_ignores_unknown_ids(make_client, session_factory) -> None:
    session = session_factory()
    try:
        qid = _seed(session)
        base = datetime(2026, 12, 1, 10, 0, 0)
        for index in range(5):
            _attempt(session, qid, correct=False, selected="A", at=base + timedelta(days=index), tag=f"w{index}")
        session.commit()
    finally:
        session.close()

    client = make_client(quiz_router)
    body = client.post(
        "/api/v1/quiz-remediation/wrong-history",
        json={"question_ids": [qid, 999999], "limit_per_question": 2},
    ).json()

    assert len(body["history"][str(qid)]) == 2
    assert "999999" not in body["history"]


def test_wrong_history_is_empty_for_never_wrong_questions(make_client, session_factory) -> None:
    session = session_factory()
    try:
        qid = _seed(session)
        _attempt(session, qid, correct=True, selected="B", at=datetime(2026, 12, 1), tag="r1")
        session.commit()
    finally:
        session.close()

    client = make_client(quiz_router)
    body = client.post("/api/v1/quiz-remediation/wrong-history", json={"question_ids": [qid]}).json()

    assert body["history"] == {}
