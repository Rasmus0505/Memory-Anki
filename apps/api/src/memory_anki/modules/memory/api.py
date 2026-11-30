"""Public facade for permanent-mark review units."""

from .application.export_units import read_export_units
from .application.learning_progress_evidence import read_learning_progress_evidence
from .application.subject_memory_ladder import get_subject_memory_ladder
from .application.unit_favorites import list_unit_favorites, set_unit_favorite
from .application.unit_ladder_progress import get_palace_ladder_progress
from .application.unit_retention_read import (
    RetentionSummary,
    summarize_due_retention,
)
from .application.unit_review_preview import get_unit_review_preview
from .application.unit_review_projection import (
    list_active_review_unit_ids,
    list_due_review_unit_ids,
    repair_absurd_due_dates,
    warm_unit_projection_cache,
)
from .application.unit_review_queue_read import (
    count_active_units_by_palace,
    count_units_due_on,
    list_palace_ids_without_units,
    list_palace_unit_pass_states,
    list_round_unit_ratings,
    list_trusted_due_units_for_queue,
    list_unit_node_members,
    list_unit_scheduling_nodes,
    summarize_waiting_units,
)
from .application.unit_review_batch_fast import (
    FreestyleBatchPreload,
    preload_freestyle_batch_context,
    rate_freestyle_review_unit_fast,
    reconcile_palaces_for_unit_ids,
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
    count_rating_days,
    count_unit_review_ratings,
    get_palace_review_summary,
    get_review_queue_summary,
    get_unit_review_weekly_stats,
    list_live_unit_ratings,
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
    """Turn a rating-domain rejection into the HTTP ``detail`` the client sees.

    A rating that targets an attempt already superseded by later practice can
    never succeed on retry. Without a code the client only sees "400", keeps the
    tap as 未保存 and replays it on every focus.
    """
    if isinstance(exc, LaterAttemptExistsError):
        return {"code": "superseded_attempt", "message": str(exc)}
    return str(exc)


__all__ = [
    "read_export_units",
    "LaterAttemptExistsError",
    "domain_error_detail",
    "read_learning_progress_evidence",
    "get_unit_review_preview",
    "warm_unit_projection_cache",
    "INTERVAL_DAYS",
    "RATING_LABELS",
    "VALID_RATINGS",
    "adjust_unit_schedule",
    "clamp_due_dates_for_sprint",
    "remove_unit_permanently",
    "cancel_unrated_unit_review_encounter",
    "close_unit_review_encounter",
    "complete_unit_review_session",
    "get_palace_unit_projection",
    "get_palace_ladder_progress",
    "get_subject_memory_ladder",
    "get_palace_review_summary",
    "get_review_queue_summary",
    "count_rating_days",
    "list_live_unit_ratings",
    "RetentionSummary",
    "summarize_due_retention",
    "count_unit_review_ratings",
    "get_unit_review_weekly_stats",
    "get_unit_review_completion",
    "get_unit_review_session",
    "list_active_review_unit_ids",
    "list_due_review_unit_ids",
    "list_unit_favorites",
    "set_unit_favorite",
    "list_due_units",
    "list_palace_ids_without_units",
    "count_active_units_by_palace",
    "count_units_due_on",
    "list_trusted_due_units_for_queue",
    "summarize_waiting_units",
    "list_unit_node_members",
    "list_unit_scheduling_nodes",
    "list_palace_unit_pass_states",
    "list_latest_unit_ratings",
    "list_round_unit_ratings",
    "normalize_rating",
    "open_unit_review_encounter",
    "rate_freestyle_review_unit_fast",
    "rate_palace_due_units",
    "rate_review_unit",
    "rating_attempt_is_superseded",
    "rerate_unit_rating",
    "rerate_unit_ratings",
    "reconcile_palace_units",
    "reconcile_palaces_for_unit_ids",
    "repair_absurd_due_dates",
    "resolve_unit_definitions",
    "resolve_unit_successors",
    "project_palace_review_summaries",
    "read_palace_due_signals",
    "start_freestyle_unit_review_session",
    "start_unit_review_session",
    "undo_content_schedule_batch",
    "undo_unit_rating",
]
