"""Public facade for permanent-mark review units."""

from .application.subject_memory_ladder import get_subject_memory_ladder
from .application.unit_review_preview import get_unit_review_preview
from .application.unit_review_projection import (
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
    get_palace_unit_projection,
    list_latest_unit_ratings,
    rate_review_unit,
    reconcile_palace_units,
    rerate_unit_ratings,
    resolve_unit_definitions,
    start_freestyle_unit_review_session,
    undo_content_schedule_batch,
)
from .application.unit_review_summary import (
    get_palace_review_summary,
    project_palace_review_summaries,
    read_palace_due_signals,
)
from .application.unit_scheduler import (
    INTERVAL_DAYS,
    RATING_LABELS,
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
    "adjust_unit_schedule",
    "cancel_unrated_unit_review_encounter",
    "clamp_due_dates_for_sprint",
    "close_unit_review_encounter",
    "domain_error_detail",
    "get_palace_review_summary",
    "get_palace_unit_projection",
    "get_subject_memory_ladder",
    "get_unit_review_preview",
    "list_latest_unit_ratings",
    "list_palace_unit_pass_states",
    "list_round_unit_ratings",
    "list_unit_node_members",
    "normalize_rating",
    "project_palace_review_summaries",
    "rate_review_unit",
    "read_palace_due_signals",
    "reconcile_palace_units",
    "repair_absurd_due_dates",
    "rerate_unit_ratings",
    "resolve_unit_definitions",
    "resolve_unit_successors",
    "start_freestyle_unit_review_session",
    "undo_content_schedule_batch",
    "warm_unit_projection_cache",
]
