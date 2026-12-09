"""Public facade for permanent-mark review units."""

from .application.learning_progress_evidence import read_learning_progress_evidence
from .application.subject_memory_ladder import get_subject_memory_ladder
from .application.unit_favorites import list_unit_favorites, set_unit_favorite
from .application.unit_ladder_progress import get_palace_ladder_progress
from .application.unit_review_preview import get_unit_review_preview
from .application.unit_review_projection import (
    list_active_review_unit_ids,
    list_due_review_unit_ids,
    repair_absurd_due_dates,
    warm_unit_projection_cache,
)
from .application.unit_review_queue_read import (
    list_palace_unit_pass_states,
    list_round_unit_ratings,
    list_unit_node_members,
)
from .application.unit_review_service import (
    LaterAttemptExistsError,
    adjust_unit_schedule,
    cancel_unrated_unit_review_encounter,
    clamp_due_dates_for_sprint,
    close_unit_review_encounter,
    complete_unit_review_session,
    get_palace_unit_projection,
    get_unit_review_completion,
    get_unit_review_session,
    list_due_units,
    list_latest_unit_ratings,
    open_unit_review_encounter,
    rate_palace_due_units,
    rate_review_unit,
    rating_attempt_is_superseded,
    reconcile_palace_units,
    remove_unit_permanently,
    rerate_unit_rating,
    rerate_unit_ratings,
    resolve_unit_definitions,
    start_freestyle_unit_review_session,
    start_unit_review_session,
    undo_content_schedule_batch,
    undo_unit_rating,
)
from .application.unit_review_summary import (
    get_palace_review_summary,
    project_palace_review_summaries,
    read_palace_due_signals,
)
from .application.unit_scheduler import (
    INTERVAL_DAYS,
    RATING_LABELS,
    VALID_RATINGS,
    normalize_rating,
)
from .application.unit_successors import resolve_unit_successors


def domain_error_detail(exc: Exception) -> str | dict:
    if isinstance(exc, LaterAttemptExistsError):
        return {"code": "superseded_attempt", "message": str(exc)}
    return str(exc)


__all__ = [
    "INTERVAL_DAYS",
    "LaterAttemptExistsError",
    "RATING_LABELS",
    "VALID_RATINGS",
    "adjust_unit_schedule",
    "cancel_unrated_unit_review_encounter",
    "clamp_due_dates_for_sprint",
    "close_unit_review_encounter",
    "complete_unit_review_session",
    "domain_error_detail",
    "get_palace_ladder_progress",
    "get_palace_review_summary",
    "get_palace_unit_projection",
    "get_subject_memory_ladder",
    "get_unit_review_completion",
    "get_unit_review_preview",
    "get_unit_review_session",
    "list_active_review_unit_ids",
    "list_due_review_unit_ids",
    "list_due_units",
    "list_latest_unit_ratings",
    "list_palace_unit_pass_states",
    "list_round_unit_ratings",
    "list_unit_favorites",
    "list_unit_node_members",
    "normalize_rating",
    "open_unit_review_encounter",
    "project_palace_review_summaries",
    "rate_palace_due_units",
    "rate_review_unit",
    "rating_attempt_is_superseded",
    "read_learning_progress_evidence",
    "read_palace_due_signals",
    "reconcile_palace_units",
    "remove_unit_permanently",
    "repair_absurd_due_dates",
    "rerate_unit_rating",
    "rerate_unit_ratings",
    "resolve_unit_definitions",
    "resolve_unit_successors",
    "set_unit_favorite",
    "start_freestyle_unit_review_session",
    "start_unit_review_session",
    "undo_content_schedule_batch",
    "undo_unit_rating",
    "warm_unit_projection_cache",
]
