"""Public Palace Quiz read contracts."""

from .application.ai_remediation_generation import clean_route, generate_remediation
from .application.freestyle_projection import (
    list_node_bindings_for_palaces,
    list_published_questions_for_palaces,
    list_study_text_bindings,
)
from .application.learning_loop import record_attempt_event
from .application.node_binding import rehome_orphaned_question_bindings
from .application.palace_count_badges import (
    project_palace_question_sets,
    project_palace_quiz_count_badges,
)
from .application.question_contracts import sort_questions_for_bank_display
from .application.question_schema import serialize_question, serialize_question_rows
from .application.questions.commands import set_question_marked
from .application.questions.queries import list_question_rows_by_ids


def read_questions_by_ids(session, question_ids: list[int]) -> list[dict]:
    """题目完整内容（与 /palace-quiz-questions/by-ids 相同的序列化）。"""
    return serialize_question_rows(list_question_rows_by_ids(session, question_ids=question_ids))


__all__ = [
    "clean_route",
    "generate_remediation",
    "list_node_bindings_for_palaces",
    "list_published_questions_for_palaces",
    "list_study_text_bindings",
    "project_palace_question_sets",
    "project_palace_quiz_count_badges",
    "read_questions_by_ids",
    "record_attempt_event",
    "rehome_orphaned_question_bindings",
    "serialize_question",
    "set_question_marked",
    "sort_questions_for_bank_display",
]
