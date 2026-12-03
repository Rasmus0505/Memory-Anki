"""Public Palace Quiz read contracts."""

from .application.ai_remediation_generation import clean_route, generate_remediation
from .application.export_questions import (
    list_export_palace_ids_with_wrong_questions,
    read_export_questions,
)
from .application.freestyle_projection import (
    list_mastery_profiles_for_palaces,
    list_node_bindings_for_palaces,
    list_published_questions_for_palaces,
    list_study_text_bindings,
)
from .application.learning_loop import build_mastery_profile, record_attempt_event
from .application.learning_progress_evidence import read_learning_progress_quiz
from .application.node_binding import rehome_orphaned_question_bindings
from .application.palace_count_badges import (
    project_palace_question_sets,
    project_palace_quiz_count_badges,
)
from .application.question_contracts import sort_questions_for_bank_display
from .application.question_scheduler import question_is_due
from .application.question_schema import serialize_question, serialize_question_rows
from .application.questions.commands import set_question_marked
from .application.questions.queries import list_question_rows_by_ids


def read_questions_by_ids(session, question_ids: list[int]) -> list[dict]:
    """题目完整内容（与 /palace-quiz-questions/by-ids 相同的序列化）。"""
    return serialize_question_rows(list_question_rows_by_ids(session, question_ids=question_ids))


__all__ = [
    "clean_route",
    "generate_remediation",
    "read_questions_by_ids",
    "list_export_palace_ids_with_wrong_questions",
    "read_export_questions",
    "read_learning_progress_quiz",
    "build_mastery_profile",
    "list_mastery_profiles_for_palaces",
    "list_node_bindings_for_palaces",
    "list_published_questions_for_palaces",
    "list_study_text_bindings",
    "project_palace_question_sets",
    "project_palace_quiz_count_badges",
    "question_is_due",
    "record_attempt_event",
    "rehome_orphaned_question_bindings",
    "serialize_question",
    "sort_questions_for_bank_display",
    "set_question_marked",
]
