"""撤销重答必须改写评分：评分以最后一次作答为准。

覆盖这条被漏掉的链路：答错 → 自动评分写入排期 → 撤销 → 重答答对 → 评分必须跟着变。
"""

from __future__ import annotations

import json
from datetime import date

from sqlalchemy import text

from memory_anki.infrastructure.db._tables.palaces import (
    Palace,
    PalaceQuizQuestion,
    PalaceQuizQuestionNodeBinding,
)
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState
from memory_anki.modules.study.presentation import router as study_router

UNIT_ID = "unit-rescore"


def _seed(session) -> int:
    """一座宫殿、一个单元、单元里两道题。"""
    palace = Palace(title="教育学原理", description="", editor_doc=None)
    session.add(palace)
    session.flush()
    session.add(
        ReviewUnitState(
            id=UNIT_ID,
            palace_id=palace.id,
            anchor_uid="node-a",
            unit_kind="section",
            node_uids_json=json.dumps(["node-a"]),
            membership_hash="m",
            content_hash="c",
            active=True,
            permanently_removed=False,
            has_passed=True,
            due_date=date(2026, 12, 1),
        )
    )
    session.flush()
    ids = []
    for index in (1, 2):
        question = PalaceQuizQuestion(
            palace_id=palace.id,
            stem=f"题目 {index}",
            question_type="multiple_choice",
            source_meta_json=json.dumps({"source_kind": "manual"}),
        )
        session.add(question)
        session.flush()
        session.add(
            PalaceQuizQuestionNodeBinding(
                palace_id=palace.id, question_id=question.id, node_uid="node-a"
            )
        )
        ids.append(question.id)
    session.commit()
    return palace.id


def _unit_rating(session) -> int | None:
    """这个单元本轮当前有效的自动评分（被 undo 掉的不算）。"""
    rows = session.execute(
        text(
            "SELECT event_id, kind, rating, target_event_id FROM review_log "
            "WHERE unit_id = :uid AND source = 'quiz_auto' ORDER BY seq"
        ),
        {"uid": UNIT_ID},
    ).all()
    undone = {r[3] for r in rows if r[1] == "undo" and r[3]}
    live = [int(r[2]) for r in rows if r[1] == "rating" and r[0] not in undone and r[2]]
    return live[-1] if live else None


def _answer(client, rid: str, qid: int, *, correct: bool, tag: str) -> dict:
    state = {"resolved": True, "correct": correct, "selectedOptionId": "A" if not correct else "B"}
    return client.post(
        f"/api/v1/quiz-flow/rounds/{rid}/events",
        json={"events": [{"event_id": f"e-{tag}", "kind": "answered", "question_id": qid, "state": state}]},
    ).json()


def _undo(client, rid: str, qid: int, tag: str) -> dict:
    return client.post(
        f"/api/v1/quiz-flow/rounds/{rid}/events",
        json={"events": [{"event_id": f"e-{tag}", "kind": "answer_undone", "question_id": qid}]},
    ).json()


def _send(client, rid: str, events: list[dict]) -> dict:
    return client.post(f"/api/v1/quiz-flow/rounds/{rid}/events", json={"events": events}).json()


def _answered(qid: int, *, correct: bool, tag: str) -> dict:
    return {
        "event_id": f"e-{tag}",
        "kind": "answered",
        "question_id": qid,
        "state": {
            "resolved": True,
            "correct": correct,
            "selectedOptionId": "A" if not correct else "B",
        },
    }


def _undone(qid: int, tag: str) -> dict:
    return {"event_id": f"e-{tag}", "kind": "answer_undone", "question_id": qid}


def _open_round(client, session_factory, palace_id: int) -> str:
    session = session_factory()
    try:
        session.execute(
            text("INSERT INTO config (key, value) VALUES ('quiz_flow_scope', :v)"),
            {"v": json.dumps({"palace_ids": [palace_id], "review_unit_ids": [UNIT_ID]})},
        )
        session.commit()
    finally:
        session.close()
    opened = client.get("/api/v1/quiz-flow/session").json()
    rid = opened["round"]["round_id"]
    client.put(f"/api/v1/quiz-flow/rounds/{rid}/settings", json={"flow": {"auto_schedule": True}})
    return rid


def test_undo_then_correct_answer_replaces_the_bad_rating(make_client, session_factory) -> None:
    """答错记了「忘记」，撤销后重答答对，评分必须变成「记得」。"""
    session = session_factory()
    try:
        palace_id = _seed(session)
    finally:
        session.close()
    client = make_client(study_router)
    rid = _open_round(client, session_factory, palace_id)

    session = session_factory()
    try:
        qids = [
            int(r[0])
            for r in session.execute(
                text("SELECT id FROM palace_quiz_questions WHERE palace_id = :p ORDER BY id"),
                {"p": palace_id},
            ).all()
        ]
    finally:
        session.close()

    _answer(client, rid, qids[0], correct=False, tag="wrong")
    session = session_factory()
    try:
        assert _unit_rating(session) == 1  # 忘记
    finally:
        session.close()

    # 撤销和重答落在同一批事件里（前端撤销走 400ms 防抖，常常和下一次作答一起送达）
    _send(
        client,
        rid,
        [_undone(qids[0], "undo"), _answered(qids[0], correct=True, tag="right")],
    )

    session = session_factory()
    try:
        # 最后一次作答是答对 → 评分必须跟上去，哪怕这个单元还没全部答完。
        assert _unit_rating(session) == 3  # 记得
    finally:
        session.close()


def test_undo_then_correct_answer_in_separate_requests_replaces_the_bad_rating(
    make_client, session_factory
) -> None:
    """撤销和重答分成两次请求送达，评分同样要跟上。"""
    session = session_factory()
    try:
        palace_id = _seed(session)
    finally:
        session.close()
    client = make_client(study_router)
    rid = _open_round(client, session_factory, palace_id)

    session = session_factory()
    try:
        qids = [
            int(r[0])
            for r in session.execute(
                text("SELECT id FROM palace_quiz_questions WHERE palace_id = :p ORDER BY id"),
                {"p": palace_id},
            ).all()
        ]
    finally:
        session.close()

    _answer(client, rid, qids[0], correct=False, tag="wrong")
    _undo(client, rid, qids[0], tag="undo")
    _answer(client, rid, qids[0], correct=True, tag="right")

    session = session_factory()
    try:
        assert _unit_rating(session) == 3  # 记得
    finally:
        session.close()


def test_undoing_every_answer_withdraws_the_auto_rating(make_client, session_factory) -> None:
    """把作答全撤销掉，这个单元就不该再留着本轮的自动评分。"""
    session = session_factory()
    try:
        palace_id = _seed(session)
    finally:
        session.close()
    client = make_client(study_router)
    rid = _open_round(client, session_factory, palace_id)

    session = session_factory()
    try:
        qids = [
            int(r[0])
            for r in session.execute(
                text("SELECT id FROM palace_quiz_questions WHERE palace_id = :p ORDER BY id"),
                {"p": palace_id},
            ).all()
        ]
    finally:
        session.close()

    _answer(client, rid, qids[0], correct=False, tag="wrong")
    session = session_factory()
    try:
        assert _unit_rating(session) == 1
    finally:
        session.close()

    _undo(client, rid, qids[0], tag="undo")

    session = session_factory()
    try:
        assert _unit_rating(session) is None  # 评分已撤回
    finally:
        session.close()
