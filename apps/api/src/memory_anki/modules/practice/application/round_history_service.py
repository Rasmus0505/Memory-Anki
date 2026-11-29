"""Read-only history of completed/archived freestyle rounds with overlay wrong items."""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.misc import FreestyleRoundState
from memory_anki.infrastructure.db._tables.palaces import (
    Palace,
    PalaceQuizQuestion,
)
from memory_anki.modules.content.api import resolve_palace_title
from memory_anki.modules.practice.domain.overlay_quiz import normalize_overlay_quiz
from memory_anki.modules.quiz.api import serialize_question


def _summarize_wrong_answer(state: Any) -> str:
    if not isinstance(state, dict):
        return ""
    opts = state.get("selectedOptionIds")
    if isinstance(opts, list) and opts:
        return "、".join(str(x) for x in opts)
    opt = state.get("selectedOptionId")
    if isinstance(opt, str) and opt.strip():
        return opt.strip()
    tf = state.get("trueFalseAnswer")
    if isinstance(tf, bool):
        return "对" if tf else "错"
    sa = state.get("shortAnswerText")
    if isinstance(sa, str) and sa.strip():
        return sa.strip()[:48]
    return ""


def _load_plan_dict(raw: str | None) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def list_freestyle_round_quiz_history(
    session: Session,
    *,
    workspace: str = "primary",
    limit: int = 30,
) -> dict[str, Any]:
    safe_limit = max(1, min(60, int(limit)))
    rows = (
        session.query(FreestyleRoundState)
        .filter(
            FreestyleRoundState.workspace == workspace,
            FreestyleRoundState.status != "active",
        )
        .order_by(FreestyleRoundState.updated_at.desc())
        .limit(safe_limit)
        .all()
    )

    parsed_rows: list[tuple[FreestyleRoundState, dict[str, Any], list[int]]] = []
    all_wrong_qids: set[int] = set()
    all_palace_ids: set[int] = set()

    for row in rows:
        plan = _load_plan_dict(row.plan_json)
        ov = normalize_overlay_quiz(plan.get("overlay_quiz"))
        qids = ov["question_ids"]
        states = ov["states"]
        if not qids and not states:
            continue

        wrong_qids: list[int] = []
        seen_wrong: set[int] = set()
        for qid_str, st in states.items():
            try:
                qid = int(qid_str)
            except (TypeError, ValueError):
                continue
            if (
                qid > 0
                and qid not in seen_wrong
                and isinstance(st, dict)
                and st.get("resolved") is True
                and st.get("correct") is False
            ):
                wrong_qids.append(qid)
                seen_wrong.add(qid)
                all_wrong_qids.add(qid)

        for sp in (ov.get("scope_palaces") or {}).get("palaces") or []:
            pid = sp.get("palace_id")
            if isinstance(pid, int) and pid > 0:
                all_palace_ids.add(pid)
        for pid in (ov.get("question_palace_ids") or {}).values():
            if isinstance(pid, int) and pid > 0:
                all_palace_ids.add(pid)

        parsed_rows.append((row, ov, wrong_qids))

    questions_by_id: dict[int, PalaceQuizQuestion] = {}
    if all_wrong_qids:
        q_rows = (
            session.query(PalaceQuizQuestion)
            .filter(
                PalaceQuizQuestion.id.in_(sorted(all_wrong_qids)),
                PalaceQuizQuestion.deleted_at.is_(None),
            )
            .all()
        )
        for q in q_rows:
            questions_by_id[q.id] = q
            if q.palace_id:
                all_palace_ids.add(q.palace_id)

    palace_title_by_id: dict[int, str] = {}
    if all_palace_ids:
        p_rows = (
            session.query(Palace)
            .filter(Palace.id.in_(sorted(all_palace_ids)))
            .all()
        )
        for p in p_rows:
            palace_title_by_id[p.id] = resolve_palace_title(p)

    items: list[dict[str, Any]] = []
    for row, ov, wrong_qids in parsed_rows:
        qids = ov["question_ids"]
        states = ov["states"]
        completed_ids = ov["completed_ids"]
        main_total = len(qids)
        main_answered = len(completed_ids) if completed_ids else sum(
            1 for s in states.values() if isinstance(s, dict) and s.get("resolved") is True
        )

        titles: list[str] = []
        seen_titles: set[str] = set()
        for sp in (ov.get("scope_palaces") or {}).get("palaces") or []:
            title = str(sp.get("title") or "").strip()
            if title and title not in seen_titles:
                titles.append(title)
                seen_titles.add(title)
        if not titles:
            for pid in (ov.get("question_palace_ids") or {}).values():
                if isinstance(pid, int) and pid in palace_title_by_id:
                    t = palace_title_by_id[pid]
                    if t and t not in seen_titles:
                        titles.append(t)
                        seen_titles.add(t)

        wrong_items: list[dict[str, Any]] = []
        for qid in wrong_qids:
            q_item = questions_by_id.get(qid)
            if q_item is None:
                continue
            pid = q_item.palace_id
            ptitle = (
                palace_title_by_id.get(pid, "")
                if pid is not None
                else ""
            ) or (f"宫殿 {pid}" if pid is not None else "未归属宫殿")
            if ptitle and ptitle not in seen_titles:
                titles.append(ptitle)
                seen_titles.add(ptitle)
            wrong_items.append(
                {
                    "question": serialize_question(q_item),
                    "palace_id": pid,
                    "palace_title": ptitle,
                    "selected_answer_text": _summarize_wrong_answer(states.get(str(qid))),
                }
            )

        items.append(
            {
                "round_id": row.round_id,
                "status": row.status,
                "settled_at": row.updated_at.isoformat() if row.updated_at else "",
                "palace_titles": titles,
                "main_total": main_total,
                "main_answered": main_answered,
                "wrong_items": wrong_items,
            }
        )

    return {"items": items}


__all__ = ["list_freestyle_round_quiz_history"]
