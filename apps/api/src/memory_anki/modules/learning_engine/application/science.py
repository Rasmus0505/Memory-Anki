"""「学习科学」宫殿（白皮书 5.2 末段）：16 张科普卡做成一座真宫殿，每张卡一个复习单元、两道题。

它和普通宫殿走同一条路：导图 → 复习单元 → 预习 / 真题 → 引擎知识点。设置里关掉「科普卡进刷题流」
后，这些题像标错的题一样不再出（已作答的记录保留）。题目由卡片文字确定地生成，不调 AI、不花钱。
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.palaces import Palace

from .engine import invalidate
from .jobs_apply import _upsert_meta
from .reports import _cache_read, _cache_write
from .science_cards import CARDS

PALACE_TITLE = "学习科学"
CACHE_KEY = "science.palace"
SOURCE_KIND = "learning_science"
LETTERS = "ABCD"
# 干扰项取相隔较远的卡，避免两张相近的卡同时出现（如遗忘曲线 / 新失用理论）
DISTRACTOR_OFFSETS = (3, 7, 11)


def _node_uid(card_id: str) -> str:
    return f"science-{card_id}"


def _doc() -> dict[str, Any]:
    children = []
    for card in CARDS:
        detail = [{"data": {"text": card["plain"], "uid": f"{_node_uid(card['id'])}-plain"}, "children": []}]
        detail += [
            {"data": {"text": line, "uid": f"{_node_uid(card['id'])}-p{i}"}, "children": []}
            for i, line in enumerate(card["principle"], start=1)
        ]
        children.append(
            {
                "data": {
                    "text": card["title"],
                    "uid": _node_uid(card["id"]),
                    "note": f"{card['source']}。{card['where']}",
                    # 每张卡就是一个复习单元
                    "permanentSplitMark": True,
                },
                "children": detail,
            }
        )
    return {"root": {"data": {"text": PALACE_TITLE, "memoryAnkiRootKind": "palace", "uid": "palace-root"}, "children": children}}


def _rotate(correct: str, wrong: list[str], shift: int) -> tuple[list[str], str]:
    """把正确项放到第 shift % 4 个位置，答案不总是 A。"""
    slot = shift % 4
    options = wrong[:slot] + [correct] + wrong[slot:]
    return options, LETTERS[slot]


def questions() -> list[dict[str, Any]]:
    """每张卡两道：看原理认名字、看名字认原理。"""
    out = []
    n = len(CARDS)
    for i, card in enumerate(CARDS):
        others = [CARDS[(i + k) % n] for k in DISTRACTOR_OFFSETS]
        analysis = "\n".join([card["plain"], *card["principle"], f"出处：{card['source']}", f"在本系统里：{card['where']}"])
        options, answer = _rotate(card["title"], [o["title"] for o in others], i)
        out.append(
            {
                "card_id": card["id"],
                "stem": f"「{card['plain']}」——这句话说的是哪个学习科学原理？",
                "options": options,
                "answer": answer,
                "analysis": analysis,
            }
        )
        options, answer = _rotate(card["plain"], [o["plain"] for o in others], i + 2)
        out.append(
            {
                "card_id": card["id"],
                "stem": f"下面哪一句是「{card['title']}」的意思？",
                "options": options,
                "answer": answer,
                "analysis": analysis,
            }
        )
    return out


def status(session: Session) -> dict[str, Any]:
    cached = _cache_read(session, CACHE_KEY) or {}
    palace_id = cached.get("palace_id")
    alive = (
        palace_id is not None
        and session.execute(
            text("SELECT 1 FROM palaces WHERE id = :id AND deleted_at IS NULL"), {"id": int(palace_id)}
        ).first()
        is not None
    )
    count = 0
    if alive:
        count = int(
            session.execute(
                text("SELECT COUNT(*) FROM palace_quiz_questions WHERE palace_id = :id AND deleted_at IS NULL"),
                {"id": int(palace_id)},
            ).scalar()
            or 0
        )
    return {"palace_id": int(palace_id) if alive else None, "questions": count, "cards": len(CARDS)}


def create_palace(session: Session) -> dict[str, Any]:
    """建「学习科学」宫殿（已有就直接返回）：导图 16 个分支各成一个单元，每单元两道题。"""
    from memory_anki.modules.content.public.commands import save_palace_editor_state
    from memory_anki.modules.quiz.api import create_question

    current = status(session)
    if current["palace_id"] is not None:
        return current
    palace = Palace(title=PALACE_TITLE, description="16 张学习科学卡：这个系统为什么这样出题。", difficulty=0, review_mode="review")
    session.add(palace)
    session.flush()
    save_palace_editor_state(
        session,
        palace,
        {
            "editor_doc": _doc(),
            "editor_source": "learning_engine",
            "sync_reason": "mark_change",
            "reconcile_units": True,
            "response_mode": "ack",
        },
    )
    for item in questions():
        created = create_question(
            session,
            palace.id,
            {
                "question_type": "multiple_choice",
                "stem": item["stem"],
                "options": [{"id": LETTERS[i], "text": t} for i, t in enumerate(item["options"])],
                "correct_option_id": item["answer"],
                "analysis": item["analysis"],
                "source_meta": {"source_kind": SOURCE_KIND, "card_id": item["card_id"]},
                "node_uids": [_node_uid(item["card_id"])],
            },
            commit=False,
        )
        _upsert_meta(session, int(created["id"]), origin="science", check_status="passed")
    session.commit()
    _cache_write(session, CACHE_KEY, {"palace_id": palace.id, "created_at": utc_now_naive().isoformat()})
    invalidate()
    return status(session)


def hidden_ids(session: Session, *, enabled: bool) -> set[int]:
    """关掉「科普卡进刷题流」时要藏起来的题。"""
    if enabled:
        return set()
    return {
        int(r[0])
        for r in session.execute(text("SELECT question_id FROM question_meta WHERE origin = 'science'")).all()
    }


__all__ = ["create_palace", "hidden_ids", "questions", "status"]

