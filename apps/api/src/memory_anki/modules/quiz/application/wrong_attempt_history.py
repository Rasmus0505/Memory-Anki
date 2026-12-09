"""错题历史：出题时告诉 AI「这个知识点上你以前还错在哪」。

一道题反复错和第一次错，需要的补救深度完全不同。只带当前这一题的误选，AI 不知道学生是不是
在同一组概念上反复摔跤；把近几次做错的记录一起给它，它才能往真正的顽固盲区上挖。
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import PalaceQuizQuestion
from memory_anki.infrastructure.db._tables.study import QuestionAttempt

MAX_HISTORY_PER_QUESTION = 3


def _json(raw: Any, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _choice_text(options: Any, option_id: Any) -> str:
    """把选项字母换成选项文字——AI 读文字比读字母有用得多。"""
    if not isinstance(option_id, str):
        return ""
    for option in options if isinstance(options, list) else []:
        if isinstance(option, dict) and str(option.get("id")) == option_id:
            return str(option.get("text") or "").strip()
    return ""


def recent_wrong_attempts(
    session: Session,
    *,
    question_ids: list[int],
    limit_per_question: int = MAX_HISTORY_PER_QUESTION,
) -> dict[int, list[dict[str, Any]]]:
    """每道题最近几次做错的记录（新的在前），含当时的误选文字与正确答案。"""
    if not question_ids:
        return {}
    ids = [int(q) for q in question_ids][:200]
    questions = {
        int(q.id): q
        for q in session.query(PalaceQuizQuestion).filter(PalaceQuizQuestion.id.in_(ids)).all()
    }
    rows = (
        session.query(QuestionAttempt)
        .filter(
            QuestionAttempt.question_id.in_(ids),
            QuestionAttempt.correct.is_(False),
        )
        .order_by(QuestionAttempt.answered_at.desc(), QuestionAttempt.id.desc())
        .all()
    )

    history: dict[int, list[dict[str, Any]]] = {}
    for row in rows:
        if row.question_id is None:
            continue
        qid = int(row.question_id)
        bucket = history.setdefault(qid, [])
        if len(bucket) >= limit_per_question:
            continue
        question = questions.get(qid)
        if question is None:
            continue
        options = _json(question.options_json, [])
        answer = _json(question.answer_payload_json, {})
        attempt = _json(row.answer_json, {})
        selected = attempt.get("selectedOptionId") or attempt.get("selected_option_id")
        correct_id = answer.get("correct_option_id") or answer.get("correctOptionId")
        bucket.append(
            {
                "answered_at": row.answered_at.isoformat() if row.answered_at else None,
                "selected_option_id": selected,
                "selected_text": _choice_text(options, selected),
                "correct_option_id": correct_id,
                "correct_text": _choice_text(options, correct_id),
            }
        )
    return history
