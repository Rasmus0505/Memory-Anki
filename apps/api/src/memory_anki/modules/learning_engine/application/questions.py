"""题目标错（D7）：刷题中觉得题有问题 → 标记，引擎立即不再用它；可撤销。"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.adaptive import QuestionMeta

from .engine import invalidate


def flag_question(session: Session, question_id: int, *, reason: str) -> dict[str, Any]:
    meta = session.get(QuestionMeta, question_id)
    if meta is None:
        meta = QuestionMeta(question_id=question_id, created_at=utc_now_naive())
        session.add(meta)
    if meta.check_status != "flagged":
        meta.check_note = meta.check_status  # 记下原状态，撤销时还原
    meta.check_status, meta.flagged_at, meta.flag_reason = "flagged", utc_now_naive(), reason
    session.commit()
    invalidate()
    return {"question_id": question_id, "flagged": True}


def unflag_question(session: Session, question_id: int) -> dict[str, Any]:
    meta = session.get(QuestionMeta, question_id)
    if meta is not None and meta.check_status == "flagged":
        previous = meta.check_note if meta.check_note in ("unchecked", "passed") else "unchecked"
        meta.check_status, meta.check_note, meta.flagged_at, meta.flag_reason = previous, "", None, ""
        session.commit()
        invalidate()
    return {"question_id": question_id, "flagged": False}


def mark_honest(session: Session, *, round_id: str, question_id: int, honest: str | None) -> dict[str, Any]:
    """答对之后按“蒙的”：改这一轮这道题最近一次作答的诚实标记（引擎据此不给记忆加分、安排复验）。"""
    import json

    from sqlalchemy import text

    if honest not in (None, "guess", "unknown"):
        raise ValueError("honest 只能是 guess / unknown / 空")
    row = session.execute(
        text(
            "SELECT id, answer_json FROM question_attempt WHERE round_id = :r AND question_id = :q "
            "ORDER BY answered_at DESC, id DESC LIMIT 1"
        ),
        {"r": round_id, "q": int(question_id)},
    ).first()
    if row is None:
        raise LookupError("还没找到这次作答（可能还在上传）")
    try:
        state = json.loads(row.answer_json or "{}")
    except (TypeError, ValueError):
        state = {}
    if honest:
        state["honest"] = honest
    else:
        state.pop("honest", None)
    session.execute(
        text("UPDATE question_attempt SET answer_json = :j WHERE id = :i"),
        {"j": json.dumps(state, ensure_ascii=False), "i": int(row.id)},
    )
    session.commit()
    invalidate()
    return {"question_id": int(question_id), "honest": honest}


__all__ = ["flag_question", "mark_honest", "unflag_question"]
