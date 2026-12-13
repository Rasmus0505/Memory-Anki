from __future__ import annotations

from .question_contracts import (
    QUESTION_TYPE_CATEGORIZATION,
    QUESTION_TYPE_FILL_BLANK,
    QUESTION_TYPE_MATCHING,
    QUESTION_TYPE_MULTIPLE_CHOICE,
    QUESTION_TYPE_ORDERING,
    QUESTION_TYPE_SHORT_ANSWER,
    QUESTION_TYPE_TRUE_FALSE,
    QUESTION_TYPES,
    PalaceQuizNotFoundError,
    PalaceQuizValidationError,
    json_dump,
    json_load,
)
from .questions.dedup import (
    build_question_dedup_key,
    find_duplicate_question,
    question_to_dedup_payload,
)
from .questions.serialization import serialize_question, serialize_question_rows
from .questions.validation import get_chapter_or_raise, normalize_question_payload

__all__ = [
    "PalaceQuizNotFoundError",
    "PalaceQuizValidationError",
    "QUESTION_TYPE_CATEGORIZATION",
    "QUESTION_TYPE_FILL_BLANK",
    "QUESTION_TYPE_MATCHING",
    "QUESTION_TYPE_MULTIPLE_CHOICE",
    "QUESTION_TYPE_ORDERING",
    "QUESTION_TYPE_SHORT_ANSWER",
    "QUESTION_TYPE_TRUE_FALSE",
    "QUESTION_TYPES",
    "build_question_dedup_key",
    "find_duplicate_question",
    "get_chapter_or_raise",
    "json_dump",
    "json_load",
    "normalize_question_payload",
    "question_to_dedup_payload",
    "serialize_question",
    "serialize_question_rows",
]
