from __future__ import annotations

import re
import unicodedata
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.palaces import PalaceQuizQuestion

from ..question_contracts import json_load
from .dedup_keys import build_question_dedup_key, question_to_dedup_payload


def find_duplicate_question(
    session: Session,
    palace_id: int | None,
    source_chapter_id: int | None,
    normalized_payload: dict[str, Any],
    *,
    exclude_question_id: int | None = None,
) -> PalaceQuizQuestion | None:
    duplicate_key = build_question_dedup_key(normalized_payload)
    query = session.query(PalaceQuizQuestion)
    if palace_id is not None:
        query = query.filter(
            PalaceQuizQuestion.palace_id == palace_id,
            PalaceQuizQuestion.deleted_at.is_(None),
        )
    else:
        query = query.filter(
            PalaceQuizQuestion.source_chapter_id == source_chapter_id,
            PalaceQuizQuestion.classified_chapter_id == normalized_payload["classified_chapter_id"],
            PalaceQuizQuestion.deleted_at.is_(None),
        )
    candidates = (
        query.order_by(PalaceQuizQuestion.sort_order.asc(), PalaceQuizQuestion.id.asc()).all()
    )
    for candidate in candidates:
        if exclude_question_id is not None and candidate.id == exclude_question_id:
            continue
        if build_question_dedup_key(question_to_dedup_payload(candidate)) == duplicate_key:
            return candidate
    return None


def _normalize_import_text(value: Any) -> str:
    text = unicodedata.normalize("NFKC", str(value or ""))
    punctuation_map: dict[str, str | int | None] = {
        "“": '"',
        "”": '"',
        "‘": "'",
        "’": "'",
        "（": "(",
        "）": ")",
        "，": ",",
        "。": ".",
        "；": ";",
        "：": ":",
        "？": "?",
        "！": "!",
    }
    text = text.translate(
        str.maketrans(punctuation_map)
    )
    text = text.replace('"', "").replace("'", "")
    text = re.sub(r"^\s*\d+\s*[.、．]\s*", "", text)
    text = re.sub(r"\s+", "", text)
    return text.strip().lower()


def build_import_dedup_key(payload: dict[str, Any]) -> str:
    options = payload.get("options") or []
    option_text = ""
    if isinstance(options, list):
        option_text = "|".join(
            f"{_normalize_import_text(item.get('id') if isinstance(item, dict) else '')}:"
            f"{_normalize_import_text(item.get('text') if isinstance(item, dict) else item)}"
            for item in options
        )
    return "|".join(
        [
            str(payload.get("question_type") or ""),
            _normalize_import_text(payload.get("stem")),
            option_text,
        ]
    )


def question_row_to_import_dedup_key(question: PalaceQuizQuestion) -> str:
    return build_import_dedup_key(
        {
            "question_type": question.question_type,
            "stem": question.stem,
            "options": json_load(question.options_json, []),
        }
    )


def build_existing_import_dedup_keys(
    session: Session,
    *,
    exclude_question_ids: set[int] | None = None,
) -> set[str]:
    excluded_ids = exclude_question_ids or set()
    return {
        question_row_to_import_dedup_key(question)
        for question in session.query(PalaceQuizQuestion)
        .filter(PalaceQuizQuestion.deleted_at.is_(None))
        .all()
        if question.id not in excluded_ids
    }


__all__ = [
    "build_existing_import_dedup_keys",
    "build_import_dedup_key",
    "build_question_dedup_key",
    "find_duplicate_question",
    "question_row_to_import_dedup_key",
    "question_to_dedup_payload",
]
