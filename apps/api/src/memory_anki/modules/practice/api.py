"""Practice context public facade."""

# 给新核心一次性导入旧轮次用（第 3 阶段）；旧 practice 删除时一起删。
from .application.freestyle_overview import build_freestyle_overview
from .application.new_palace_sprint_service import (
    ensure_daily_sprint_rebalance,
    read_active_sprint_launch_palace_ids,
    read_sprint_learned_palace_ids,
    read_sprint_pace,
    sprint_items_memo,
)
from .application.overlay_quiz_service import classify_round_question_badges
from .application.queue_service import build_freestyle_queue
from .application.round_overlay_service import (
    drop_overlay_quiz_for_palaces,
    ensure_overlay_quiz,
    progress_overlay_quiz,
    set_overlay_skipped_palaces,
)
from .application.round_state_service import (
    apply_round_action,
    apply_round_rating,
    get_or_create_active_round,
    get_round,
    rate_freestyle_round_unit,
    rate_freestyle_round_units_batch,
    start_new_round,
)
from .domain.feed_config import sanitize_feed_config
from .domain.round_plan import (
    live_review_palace_ids,
    live_review_unit_ids,
    normalize_plan,
    removed_review_palace_ids,
    waiting_review_unit_ids,
)

__all__ = [
    "build_freestyle_overview",
    "classify_round_question_badges",
    "ensure_daily_sprint_rebalance",
    "read_active_sprint_launch_palace_ids",
    "read_sprint_learned_palace_ids",
    "read_sprint_pace",
    "sprint_items_memo",
    "live_review_palace_ids",
    "live_review_unit_ids",
    "normalize_plan",
    "removed_review_palace_ids",
    "sanitize_feed_config",
    "waiting_review_unit_ids",
    "apply_round_action",
    "apply_round_rating",
    "build_freestyle_queue",
    "drop_overlay_quiz_for_palaces",
    "ensure_overlay_quiz",
    "get_or_create_active_round",
    "get_round",
    "progress_overlay_quiz",
    "rate_freestyle_round_unit",
    "rate_freestyle_round_units_batch",
    "set_overlay_skipped_palaces",
    "start_new_round",
]
