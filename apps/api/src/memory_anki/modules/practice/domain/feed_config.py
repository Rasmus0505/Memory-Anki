"""Freestyle immersive feed configuration validation."""

from __future__ import annotations

import json
from typing import Any

DEFAULT_MINDMAP_WEIGHT = 2
DEFAULT_ANKI_WEIGHT = 2
DEFAULT_QUIZ_WEIGHT = 1
DEFAULT_SEED = 17
DEFAULT_MIX_RATIO_MINDMAP = 2
DEFAULT_MIX_RATIO_QUIZ = 1

PALACE_ORDER_SEQUENTIAL = "finish_palace_then_next"
PALACE_ORDER_INTERLEAVE = "interleave_palaces"
# Serve palaces by star weight x forgetting degree x subject share, one palace at a time.
PALACE_ORDER_EXAM_PRIORITY = "exam_priority"

# Where NEW mind-map units (has_passed is false) sit relative to REVIEW units.
NEW_PLACEMENT_NEW_FIRST = "new_first"
NEW_PLACEMENT_REVIEW_FIRST = "review_first"
NEW_PLACEMENT_RATIO = "ratio"
NEW_PLACEMENTS = {
    NEW_PLACEMENT_NEW_FIRST,
    NEW_PLACEMENT_REVIEW_FIRST,
    NEW_PLACEMENT_RATIO,
}
DEFAULT_NEW_PLACEMENT = NEW_PLACEMENT_NEW_FIRST
# "Every N review cards, one new card" when new_placement is ratio.
REVIEW_NEW_RATIO_VALUES = {1, 2, 4}
DEFAULT_REVIEW_NEW_RATIO = 4

# Which review units the round may serve. A unit is NEW until it has ever
# passed; REVIEW is every unit that has. Both selected is the full pool.
LEARN_SCOPE_NEW = "new"
LEARN_SCOPE_REVIEW = "review"
LEARN_SCOPES = (LEARN_SCOPE_NEW, LEARN_SCOPE_REVIEW)
DEFAULT_LEARN_SCOPE = [LEARN_SCOPE_NEW, LEARN_SCOPE_REVIEW]

MIX_MODE_MINDMAP_ONLY = "mindmap_only"
MIX_MODE_QUIZ_ONLY = "quiz_only"
MIX_MODE_SEQUENTIAL_MAP_QUIZ = "sequential_map_quiz"
MIX_MODE_SEQUENTIAL_QUIZ_MAP = "sequential_quiz_map"
MIX_MODE_RATIO = "ratio"
MIX_MODE_RANDOM = "random"

BOUND_QUIZ_FOLLOW_UNIT = "follow_unit"
BOUND_QUIZ_INTO_MIX = "into_mix"
BOUND_QUIZ_STREAM = "quiz_stream"

QUIZ_SCOPE_CROSS = "cross_palace_random"
QUIZ_SCOPE_SINGLE = "single_palace_random"

# Toolbar 做题 pool membership. The default follows the round's own review
# units; 整个宫殿 is the opt-in wide range. Legacy stored values ("all", "due")
# sanitize to the default: the old due range is retired, and an old "all" must
# not keep a learner on the wide pool after this rule changed.
OVERLAY_QUESTION_RANGE_ROUND_UNITS = "round_units"
OVERLAY_QUESTION_RANGE_WHOLE_PALACE = "whole_palace"

OVERLAY_KIND_OBJECTIVE = "objective"
OVERLAY_KIND_SUBJECTIVE = "subjective"
DEFAULT_OVERLAY_QUESTION_KINDS = [OVERLAY_KIND_OBJECTIVE, OVERLAY_KIND_SUBJECTIVE]
OVERLAY_TYPE_ORDER_INTERLEAVE = "interleave"
OVERLAY_TYPE_ORDER_OBJECTIVE_FIRST = "objective_then_subjective"
OVERLAY_TYPE_ORDER_SUBJECTIVE_FIRST = "subjective_then_objective"
OVERLAY_NESTING_PALACE_THEN_TYPE = "palace_then_type"
OVERLAY_NESTING_TYPE_THEN_PALACE = "type_then_palace"
OVERLAY_RATING_INHERIT_BLANK = "blank"
OVERLAY_RATING_INHERIT_LOWEST = "lowest_reviewed"
DEFAULT_OVERLAY_RATING_INHERIT = OVERLAY_RATING_INHERIT_LOWEST

QUIZ_MASTERY_UNSEEN = "unseen"
QUIZ_MASTERY_WEAK = "weak"
QUIZ_MASTERY_REINFORCE = "reinforce"
QUIZ_MASTERY_STABLE = "stable"

DEFAULT_QUIZ_MASTERY_BUCKETS = [
    QUIZ_MASTERY_UNSEEN,
    QUIZ_MASTERY_WEAK,
    QUIZ_MASTERY_REINFORCE,
]

MIX_MODES = {
    MIX_MODE_MINDMAP_ONLY,
    MIX_MODE_QUIZ_ONLY,
    MIX_MODE_SEQUENTIAL_MAP_QUIZ,
    MIX_MODE_SEQUENTIAL_QUIZ_MAP,
    MIX_MODE_RATIO,
    MIX_MODE_RANDOM,
}

BOUND_QUIZ_PLACEMENTS = {
    BOUND_QUIZ_FOLLOW_UNIT,
    BOUND_QUIZ_INTO_MIX,
    BOUND_QUIZ_STREAM,
}

PALACE_ORDERS = {
    PALACE_ORDER_SEQUENTIAL,
    PALACE_ORDER_INTERLEAVE,
    PALACE_ORDER_EXAM_PRIORITY,
}

QUESTION_TYPES = {
    "all",
    "multiple_choice",
    "true_false",
    "fill_blank",
    "matching",
    "ordering",
    "categorization",
    "statement_set",
    "cloze_choice",
    "short_answer",
}

QUIZ_MASTERY_BUCKETS = {
    QUIZ_MASTERY_UNSEEN,
    QUIZ_MASTERY_WEAK,
    QUIZ_MASTERY_REINFORCE,
    QUIZ_MASTERY_STABLE,
}

QUIZ_SCOPES = {
    QUIZ_SCOPE_CROSS,
    QUIZ_SCOPE_SINGLE,
}

QUIZ_ORDER_NEW_FIRST = "new_first"
QUIZ_ORDER_RANDOM = "random"
QUIZ_ORDERS = {QUIZ_ORDER_NEW_FIRST, QUIZ_ORDER_RANDOM}

OVERLAY_QUESTION_RANGES = {
    OVERLAY_QUESTION_RANGE_ROUND_UNITS,
    OVERLAY_QUESTION_RANGE_WHOLE_PALACE,
}
DEFAULT_OVERLAY_QUESTION_RANGE = OVERLAY_QUESTION_RANGE_ROUND_UNITS

OVERLAY_QUESTION_KINDS = {
    OVERLAY_KIND_OBJECTIVE,
    OVERLAY_KIND_SUBJECTIVE,
}

OVERLAY_TYPE_ORDERS = {
    OVERLAY_TYPE_ORDER_INTERLEAVE,
    OVERLAY_TYPE_ORDER_OBJECTIVE_FIRST,
    OVERLAY_TYPE_ORDER_SUBJECTIVE_FIRST,
}

OVERLAY_TYPE_PALACE_NESTINGS = {
    OVERLAY_NESTING_PALACE_THEN_TYPE,
    OVERLAY_NESTING_TYPE_THEN_PALACE,
}

OVERLAY_RATING_INHERITS = {
    OVERLAY_RATING_INHERIT_BLANK,
    OVERLAY_RATING_INHERIT_LOWEST,
}

SUBJECT_SCOPES = {"all", "english", "non_english"}

TRAINING_MODES = {"memory_palace", "quiz", "english", "mixed"}
TRAINING_STREAMS = {"memory_palace", "quiz", "english"}
UNIT_ORDERS = {"structured", "random"}
MIX_STRATEGIES = {"ratio", "random", "sequential"}


def _as_bool(value: Any, default: bool) -> bool:
    return value if isinstance(value, bool) else default


def _as_int(value: Any, default: int, *, minimum: int, maximum: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = default
    return max(minimum, min(maximum, number))


def _as_positive_ids(value: Any) -> list[int]:
    if not isinstance(value, list):
        return []
    result: list[int] = []
    seen: set[int] = set()
    for item in value:
        try:
            number = int(item)
        except (TypeError, ValueError):
            continue
        if number <= 0 or number in seen:
            continue
        seen.add(number)
        result.append(number)
    return result


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _infer_mix_mode(
    raw_mode: Any,
    *,
    mindmap_enabled: bool,
    anki_enabled: bool,
    quiz_enabled: bool,
) -> str:
    mode = str(raw_mode or "").strip()
    if mode in MIX_MODES:
        return mode
    map_on = mindmap_enabled or anki_enabled
    if map_on and not quiz_enabled:
        return MIX_MODE_MINDMAP_ONLY
    if not map_on and quiz_enabled:
        return MIX_MODE_QUIZ_ONLY
    # Previous default: weighted interleave approx ratio.
    return MIX_MODE_RATIO


def _as_mix_ratio(
    value: Any,
    *,
    mindmap_weight: int,
    anki_weight: int,
    quiz_weight: int,
    has_explicit_weights: bool,
) -> dict[str, int]:
    if isinstance(value, dict):
        return {
            "mindmap": _as_int(
                value.get("mindmap"),
                DEFAULT_MIX_RATIO_MINDMAP,
                minimum=1,
                maximum=10,
            ),
            "quiz": _as_int(
                value.get("quiz"),
                DEFAULT_MIX_RATIO_QUIZ,
                minimum=1,
                maximum=10,
            ),
        }
    if has_explicit_weights:
        map_weight = max(0, mindmap_weight) + max(0, anki_weight)
        return {
            "mindmap": min(10, max(1, map_weight or DEFAULT_MIX_RATIO_MINDMAP)),
            "quiz": min(10, max(1, max(0, quiz_weight) or DEFAULT_MIX_RATIO_QUIZ)),
        }
    return {
        "mindmap": DEFAULT_MIX_RATIO_MINDMAP,
        "quiz": DEFAULT_MIX_RATIO_QUIZ,
    }


def _as_bound_placement(value: Any) -> str:
    """Missing placement defaults to into_mix so bound quizzes join mix_ratio."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return BOUND_QUIZ_INTO_MIX
    key = str(value).strip()
    if key in BOUND_QUIZ_PLACEMENTS:
        return key
    return BOUND_QUIZ_INTO_MIX


def _as_quiz_scope(value: Any) -> str:
    key = str(value or "").strip()
    if key in QUIZ_SCOPES:
        return key
    return QUIZ_SCOPE_CROSS


def _as_quiz_order(value: Any) -> str:
    key = str(value or "").strip()
    if key in QUIZ_ORDERS:
        return key
    return QUIZ_ORDER_NEW_FIRST


def _as_overlay_question_range(value: Any) -> str:
    key = str(value or "").strip()
    if key in OVERLAY_QUESTION_RANGES:
        return key
    return DEFAULT_OVERLAY_QUESTION_RANGE


def _as_overlay_question_kinds(value: Any) -> list[str]:
    if not isinstance(value, list):
        return list(DEFAULT_OVERLAY_QUESTION_KINDS)
    seen: set[str] = set()
    for item in value:
        key = str(item or "").strip()
        if key not in OVERLAY_QUESTION_KINDS or key in seen:
            continue
        seen.add(key)
    if not seen:
        return list(DEFAULT_OVERLAY_QUESTION_KINDS)
    return [kind for kind in DEFAULT_OVERLAY_QUESTION_KINDS if kind in seen]


def _as_overlay_type_order(value: Any) -> str:
    key = str(value or "").strip()
    return key if key in OVERLAY_TYPE_ORDERS else OVERLAY_TYPE_ORDER_INTERLEAVE


def _as_overlay_type_palace_nesting(value: Any) -> str:
    key = str(value or "").strip()
    if key in OVERLAY_TYPE_PALACE_NESTINGS:
        return key
    return OVERLAY_NESTING_PALACE_THEN_TYPE


def _as_overlay_rating_inherit(value: Any) -> str:
    key = str(value or "").strip()
    if key in OVERLAY_RATING_INHERITS:
        return key
    return DEFAULT_OVERLAY_RATING_INHERIT


def _as_new_placement(_value: Any) -> str:
    # Fixed product rule: unseen units come before due reviews.
    return DEFAULT_NEW_PLACEMENT


def _as_review_new_ratio(value: Any) -> int:
    # bool is an int subclass; True must not sneak in as ratio 1.
    if isinstance(value, bool):
        return DEFAULT_REVIEW_NEW_RATIO
    try:
        number = int(value)
    except (TypeError, ValueError):
        return DEFAULT_REVIEW_NEW_RATIO
    return number if number in REVIEW_NEW_RATIO_VALUES else DEFAULT_REVIEW_NEW_RATIO


def _as_subject_scope(value: Any) -> str:
    key = str(value or "").strip()
    return key if key in SUBJECT_SCOPES else "all"


def _as_training_mode(value: Any, fallback: str) -> str:
    key = str(value or "").strip()
    return key if key in TRAINING_MODES else fallback


def _as_unit_order(value: Any) -> str:
    key = str(value or "").strip()
    return key if key in UNIT_ORDERS else "structured"


def _as_mix_strategy(value: Any) -> str:
    key = str(value or "").strip()
    return key if key in MIX_STRATEGIES else "ratio"


def _stream_scope(value: Any, *, ids: list[int], subject_scope: str) -> dict[str, Any]:
    raw = value if isinstance(value, dict) else {}
    subject_ids = _as_positive_ids(raw.get("subject_ids", []))
    resolved_scope = _as_subject_scope(raw.get("subject_scope", subject_scope))
    if subject_ids:
        resolved_scope = "all"
    return {
        "specific_palace_ids": _as_positive_ids(raw.get("specific_palace_ids", ids)),
        # Palaces the learner added to the round from the left directory. They
        # widen the selection instead of replacing it, and persist across rounds.
        "extra_palace_ids": _as_positive_ids(raw.get("extra_palace_ids", [])),
        "subject_scope": resolved_scope,
        "subject_ids": subject_ids,
    }


def _migrate_english_training(
    *,
    training_mode: str,
    mixed_modes: list[str],
    memory: dict[str, Any],
    english: dict[str, Any],
) -> tuple[str, list[str], dict[str, Any]]:
    had_english = training_mode == "english" or "english" in mixed_modes
    if not had_english:
        return training_mode, mixed_modes, memory

    had_memory = training_mode == "memory_palace" or "memory_palace" in mixed_modes
    both_palace_streams = had_memory and training_mode != "english"

    if training_mode == "english" or not had_memory:
        memory = {
            **memory,
            "palace_order": english["palace_order"],
            "unit_order": english["unit_order"],
            "specific_palace_ids": (
                list(memory["specific_palace_ids"])
                if memory["specific_palace_ids"]
                else list(english["specific_palace_ids"])
            ),
        }

    if both_palace_streams:
        memory = {
            **memory,
            "subject_scope": "all",
            "subject_ids": [],
            "specific_palace_ids": list(dict.fromkeys([
                *memory["specific_palace_ids"],
                *english["specific_palace_ids"],
            ])),
        }
    else:
        memory = {
            **memory,
            "subject_scope": "english",
            "subject_ids": (
                list(memory["subject_ids"])
                if memory["subject_ids"]
                else list(english.get("subject_ids") or [])
            ),
            "specific_palace_ids": (
                list(memory["specific_palace_ids"])
                if memory["specific_palace_ids"]
                else list(english["specific_palace_ids"])
            ),
        }

    mixed_modes = [item for item in mixed_modes if item != "english"]
    if "memory_palace" not in mixed_modes:
        mixed_modes = ["memory_palace", *mixed_modes]

    if training_mode == "english":
        training_mode = "memory_palace"
        mixed_modes = ["memory_palace"]
    elif training_mode == "mixed" and len(mixed_modes) < 2:
        training_mode = mixed_modes[0] if mixed_modes else "memory_palace"
        mixed_modes = [training_mode]

    return training_mode, mixed_modes, memory


def _infer_training_mode(
    raw_mode: Any,
    raw_mix_mode: Any,
    *,
    mindmap_enabled: bool,
    quiz_enabled: bool,
    subject_scope: str,
) -> str:
    explicit = _as_training_mode(raw_mode, "")
    if explicit:
        return explicit
    legacy_mix = str(raw_mix_mode or "").strip()
    if legacy_mix == MIX_MODE_QUIZ_ONLY:
        return "quiz"
    if legacy_mix == MIX_MODE_MINDMAP_ONLY:
        return "english" if subject_scope == "english" else "memory_palace"
    if mindmap_enabled and not quiz_enabled:
        return "english" if subject_scope == "english" else "memory_palace"
    if quiz_enabled and not mindmap_enabled:
        return "quiz"
    return "mixed"


def _sanitize_mixed_modes(value: Any, fallback: list[str]) -> list[str]:
    if isinstance(value, list):
        result: list[str] = []
        for item in value:
            key = str(item or "").strip()
            if key in TRAINING_STREAMS and key not in result:
                result.append(key)
        if result:
            return result
    return list(fallback)


def _as_learn_scope(value: Any) -> list[str]:
    """新学 / 复习 selection. Empty or unknown falls back to the full pool."""
    if isinstance(value, list):
        chosen = {str(item or "").strip() for item in value}
        result = [scope for scope in LEARN_SCOPES if scope in chosen]
        if result:
            return result
    return list(DEFAULT_LEARN_SCOPE)


def _as_quiz_mastery_buckets(value: Any) -> list[str]:
    if isinstance(value, list):
        result: list[str] = []
        seen: set[str] = set()
        for item in value:
            key = str(item or "").strip()
            if key not in QUIZ_MASTERY_BUCKETS or key in seen:
                continue
            seen.add(key)
            result.append(key)
        if result:
            return result
    return list(DEFAULT_QUIZ_MASTERY_BUCKETS)


def sanitize_feed_config(raw: Any) -> dict[str, Any]:
    data = _as_dict(raw)
    raw_content = data.get("content")
    content: dict[str, Any] = raw_content if isinstance(raw_content, dict) else {}
    legacy_mindmap = _as_bool(content.get("mindmap_branch"), True)
    legacy_quiz = _as_bool(content.get("quiz_question"), True)
    legacy_subject = _as_subject_scope(data.get("subject_scope"))
    legacy_mode = _infer_training_mode(
        data.get("training_mode"),
        data.get("mix_mode"),
        mindmap_enabled=legacy_mindmap,
        quiz_enabled=legacy_quiz,
        subject_scope=legacy_subject,
    )
    legacy_ids = _as_positive_ids(data.get("specific_palace_ids"))
    legacy_order = str(data.get("palace_order") or PALACE_ORDER_SEQUENTIAL)
    if legacy_order not in PALACE_ORDERS:
        legacy_order = PALACE_ORDER_SEQUENTIAL

    raw_streams = _as_dict(data.get("streams"))
    has_new_config = "training_mode" in data or "streams" in data
    raw_memory = _as_dict(raw_streams.get("memory_palace"))
    raw_quiz = _as_dict(raw_streams.get("quiz"))
    raw_english = _as_dict(raw_streams.get("english"))
    memory_fallback_scope = "all"
    if not has_new_config:
        memory_fallback_scope = "non_english" if legacy_subject == "english" else legacy_subject

    memory = {
        **_stream_scope(
            raw_memory,
            ids=[] if legacy_subject == "english" else legacy_ids,
            subject_scope=memory_fallback_scope,
        ),
        "palace_order": str(raw_memory.get("palace_order") or legacy_order),
        "unit_order": _as_unit_order(raw_memory.get("unit_order")),
    }
    if memory["palace_order"] not in PALACE_ORDERS:
        memory["palace_order"] = PALACE_ORDER_SEQUENTIAL

    english = {
        **_stream_scope(
            raw_english,
            ids=legacy_ids if legacy_subject == "english" else [],
            subject_scope="english",
        ),
        "palace_order": str(raw_english.get("palace_order") or legacy_order),
        "unit_order": _as_unit_order(raw_english.get("unit_order")),
    }
    english["subject_scope"] = "english"
    if english["palace_order"] not in PALACE_ORDERS:
        english["palace_order"] = PALACE_ORDER_SEQUENTIAL

    quiz = {
        **_stream_scope(raw_quiz, ids=legacy_ids, subject_scope=legacy_subject),
        "question_type": str(raw_quiz.get("question_type") or data.get("question_type") or "all"),
        "mastery_buckets": _as_quiz_mastery_buckets(
            raw_quiz.get("mastery_buckets", data.get("quiz_mastery_buckets")),
        ),
        "quiz_scope": _as_quiz_scope(raw_quiz.get("quiz_scope", data.get("quiz_scope"))),
        "order": _as_quiz_order(raw_quiz.get("order")),
        "overlay_question_range": _as_overlay_question_range(
            raw_quiz.get("overlay_question_range", data.get("overlay_question_range")),
        ),
        "weak_priority": _as_bool(raw_quiz.get("weak_priority", data.get("weak_quiz_priority")), True),
    }
    if quiz["question_type"] not in QUESTION_TYPES:
        quiz["question_type"] = "all"

    fallback_modes = (
        ["memory_palace", "quiz"]
        if legacy_mode == "mixed"
        else ["english" if legacy_mode == "english" else "quiz" if legacy_mode == "quiz" else "memory_palace"]
    )
    training_mode = _as_training_mode(data.get("training_mode"), legacy_mode)
    mixed_modes = _sanitize_mixed_modes(data.get("mixed_modes"), fallback_modes)
    if training_mode != "mixed":
        mixed_modes = [training_mode]
    if training_mode == "mixed" and len(mixed_modes) < 2:
        training_mode = mixed_modes[0] if mixed_modes else "memory_palace"
        mixed_modes = [training_mode]
    training_mode, mixed_modes, memory = _migrate_english_training(
        training_mode=training_mode,
        mixed_modes=mixed_modes,
        memory=memory,
        english=english,
    )

    raw_mix = _as_dict(data.get("mix"))
    raw_ratios = _as_dict(raw_mix.get("ratios"))
    stream_ratios: dict[str, int] = {
        "memory_palace": _as_int(raw_ratios.get("memory_palace"), 2, minimum=1, maximum=10),
        "quiz": _as_int(raw_ratios.get("quiz"), 1, minimum=1, maximum=10),
        "english": _as_int(raw_ratios.get("english"), 1, minimum=1, maximum=10),
    }
    mix: dict[str, Any] = {
        "strategy": _as_mix_strategy(raw_mix.get("strategy")),
        "ratios": stream_ratios,
    }

    has_memory = training_mode == "memory_palace" or (training_mode == "mixed" and "memory_palace" in mixed_modes)
    has_english = training_mode == "english" or (training_mode == "mixed" and "english" in mixed_modes)
    has_quiz = training_mode == "quiz" or (training_mode == "mixed" and "quiz" in mixed_modes)
    map_ratio = sum(stream_ratios[item] for item in mixed_modes if item in {"memory_palace", "english"})
    quiz_ratio = stream_ratios["quiz"] if has_quiz else 0
    first_map = next((item for item in mixed_modes if item in {"memory_palace", "english"}), None)
    if training_mode == "quiz":
        mix_mode = MIX_MODE_QUIZ_ONLY
    elif training_mode in {"memory_palace", "english"} or not has_quiz:
        mix_mode = MIX_MODE_MINDMAP_ONLY
    elif mix["strategy"] == "random":
        mix_mode = MIX_MODE_RANDOM
    elif mix["strategy"] == "sequential":
        mix_mode = MIX_MODE_SEQUENTIAL_MAP_QUIZ if first_map else MIX_MODE_SEQUENTIAL_QUIZ_MAP
    else:
        mix_mode = MIX_MODE_RATIO

    legacy_specific_ids = list(dict.fromkeys([
        *(memory["specific_palace_ids"] if has_memory else []),
        *(english["specific_palace_ids"] if has_english else []),
        *(quiz["specific_palace_ids"] if has_quiz else []),
    ]))
    legacy_scope = (
        "english" if training_mode == "english"
        else memory["subject_scope"] if training_mode == "memory_palace"
        else quiz["subject_scope"] if training_mode == "quiz"
        else "all"
    )
    map_order = memory["palace_order"] if has_memory else english["palace_order"]
    map_unit_order = memory["unit_order"] if has_memory else english["unit_order"]
    mindmap_weight = max(1, map_ratio or 2) if has_memory or has_english else 0
    quiz_weight = max(1, quiz_ratio or 1) if has_quiz else 0

    return {
        "training_mode": training_mode,
        "mixed_modes": mixed_modes,
        "streams": {"memory_palace": memory, "quiz": quiz, "english": english},
        "mix": mix,
        "seed": _as_int(data.get("seed"), DEFAULT_SEED, minimum=1, maximum=2_147_483_647),
        "content": {
            "mindmap_branch": has_memory or has_english,
            "anki_card": False,
            "quiz_question": has_quiz,
        },
        "weights": {
            "mindmap_branch": mindmap_weight,
            "anki_card": 0,
            "quiz_question": quiz_weight,
        },
        "mix_mode": mix_mode,
        "mix_ratio": {"mindmap": mindmap_weight or 2, "quiz": quiz_weight or 1},
        "bound_quiz_placement": _as_bound_placement(data.get("bound_quiz_placement")),
        "palace_order": map_order,
        "unit_order": map_unit_order,
        "quiz_mastery_buckets": quiz["mastery_buckets"],
        "quiz_scope": quiz["quiz_scope"],
        "quiz_order": quiz["order"],
        "overlay_question_range": quiz["overlay_question_range"],
        "specific_palace_ids": legacy_specific_ids,
        "subject_scope": legacy_scope,
        "subject_ids": (
            list(quiz["subject_ids"])
            if training_mode == "quiz"
            else list(memory["subject_ids"])
        ),
        "question_type": quiz["question_type"],
        "weak_quiz_priority": quiz["weak_priority"],
        "overlay_quiz_setup_done": _as_bool(data.get("overlay_quiz_setup_done"), False),
        "overlay_question_kinds": _as_overlay_question_kinds(data.get("overlay_question_kinds")),
        "overlay_type_order": _as_overlay_type_order(data.get("overlay_type_order")),
        "overlay_type_palace_nesting": _as_overlay_type_palace_nesting(
            data.get("overlay_type_palace_nesting")
        ),
        # Display only. Must stay out of queue_construction_signature: changing
        # how a blank score is shown must not rebuild the card queue.
        "overlay_rating_inherit": _as_overlay_rating_inherit(data.get("overlay_rating_inherit")),
        # Overlay pool filter for collected external AI remediation questions.
        # Kept out of queue_construction_signature so toggling does not rebuild card order.
        "overlay_include_ai_questions": _as_bool(data.get("overlay_include_ai_questions"), False),
        "new_placement": _as_new_placement(data.get("new_placement")),
        "review_new_ratio": _as_review_new_ratio(data.get("review_new_ratio")),
        "learn_scope": _as_learn_scope(data.get("learn_scope")),
    }


def queue_construction_signature(raw: Any) -> str:
    """Fields that rebuild unstarted round-plan order when they change.

    Scope-key changes rebind the same round. This signature is only the
    queue-construction knobs: palace/unit order, mix, seed, and quiz draw order.
    """
    config = sanitize_feed_config(raw)
    memory = config["streams"]["memory_palace"]
    quiz = config["streams"]["quiz"]
    return json.dumps(
        {
            "training_mode": config["training_mode"],
            "mixed_modes": config["mixed_modes"],
            "mix": config["mix"],
            "seed": config["seed"],
            "palace_order": memory["palace_order"],
            "unit_order": memory["unit_order"],
            "quiz_scope": quiz["quiz_scope"],
            "quiz_order": quiz["order"],
            # 新学 / 复习 is a different card set, not a reorder.
            "learn_scope": config["learn_scope"],
            # overlay_question_range is deliberately absent: it narrows the 做题
            # pool only. Rebuilding the review card queue when the learner
            # switches 本轮单元 / 整个宫殿 would reorder work they did not change.
            "weak_priority": quiz["weak_priority"],
            "question_type": quiz["question_type"],
        },
        sort_keys=True,
        ensure_ascii=True,
        separators=(",", ":"),
    )


__all__ = [
    "BOUND_QUIZ_FOLLOW_UNIT",
    "BOUND_QUIZ_INTO_MIX",
    "BOUND_QUIZ_PLACEMENTS",
    "BOUND_QUIZ_STREAM",
    "DEFAULT_ANKI_WEIGHT",
    "DEFAULT_LEARN_SCOPE",
    "DEFAULT_NEW_PLACEMENT",
    "DEFAULT_REVIEW_NEW_RATIO",
    "LEARN_SCOPES",
    "LEARN_SCOPE_NEW",
    "LEARN_SCOPE_REVIEW",
    "NEW_PLACEMENT_NEW_FIRST",
    "NEW_PLACEMENT_RATIO",
    "NEW_PLACEMENT_REVIEW_FIRST",
    "DEFAULT_MINDMAP_WEIGHT",
    "DEFAULT_MIX_RATIO_MINDMAP",
    "DEFAULT_MIX_RATIO_QUIZ",
    "DEFAULT_OVERLAY_QUESTION_KINDS",
    "DEFAULT_QUIZ_MASTERY_BUCKETS",
    "DEFAULT_QUIZ_WEIGHT",
    "DEFAULT_SEED",
    "MIX_MODE_MINDMAP_ONLY",
    "MIX_MODE_QUIZ_ONLY",
    "MIX_MODE_RANDOM",
    "MIX_MODE_RATIO",
    "MIX_MODE_SEQUENTIAL_MAP_QUIZ",
    "MIX_MODE_SEQUENTIAL_QUIZ_MAP",
    "MIX_MODES",
    "PALACE_ORDER_INTERLEAVE",
    "PALACE_ORDER_SEQUENTIAL",
    "PALACE_ORDERS",
    "QUESTION_TYPES",
    "queue_construction_signature",
    "QUIZ_MASTERY_REINFORCE",
    "QUIZ_MASTERY_BUCKETS",
    "QUIZ_MASTERY_STABLE",
    "QUIZ_MASTERY_UNSEEN",
    "QUIZ_MASTERY_WEAK",
    "QUIZ_SCOPE_CROSS",
    "QUIZ_SCOPE_SINGLE",
    "QUIZ_SCOPES",
    "sanitize_feed_config",
]
