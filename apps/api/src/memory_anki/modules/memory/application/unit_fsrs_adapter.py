from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from importlib.metadata import PackageNotFoundError, version
from typing import Any, Protocol

from fsrs import Card, Scheduler, State

from memory_anki.core.exam_horizon import SprintHorizon
from memory_anki.core.time import ensure_utc_naive, study_day_of
from memory_anki.modules.study_engine import as_utc, day_rules
from memory_anki.modules.study_engine.day_rules import (
    ANCHOR_EASY_DAYS,
    ANCHOR_FIRST_EASY_DAYS,
    ANCHOR_GRADUATED_STEP,
    ANCHOR_HARD_DAYS,
    ANCHOR_PASS_DAYS,
    ANCHOR_PHASE_STEP,
    ANCHOR_STEP_DAYS,
    CAP_MAX_PREVIOUS_DAYS,
    EASY_CAP_RATIO,
    FUZZ_MIN_INTERVAL_DAYS,
    GOOD_CAP_RATIO,
    HARD_RATIO_MIN,
    LAPSE_MIN_PREVIOUS_DAYS,
    LAPSE_RECOVERY_RATIO,
    MIN_PASSED_INTERVAL_DAYS,
    MIN_PASSED_STAGE_INDEX,
    RETRY_AFTER_CARDS,
    lapse_recovery_days,
    stage_for_interval,
)
from memory_anki.modules.study_engine.fsrs_card import (
    DEFAULT_RETENTION,
    FSRS_RATINGS,
    LEGACY_STAGE_INTERVALS,
    MAXIMUM_INTERVAL_DAYS,
    build_scheduler,
)

FUZZ_RATIO = day_rules.FUZZ_RATIO
LEARNING_STEPS: tuple[timedelta, ...] = ()
RELEARNING_STEPS: tuple[timedelta, ...] = ()

# Kept for callers that used the retired four-step builder.
ANCHOR_STEPS = 2
HARD_RATIO_MAX = 1.0

try:
    _FSRS_DISTRIBUTION_VERSION = version("fsrs")
except PackageNotFoundError:  # packaged builds may omit distribution metadata
    _FSRS_DISTRIBUTION_VERSION = "unknown"

FSRS_ENGINE_VERSION = f"fsrs-{_FSRS_DISTRIBUTION_VERSION}"
SCHEDULER_POLICY_VERSION = "anchor2-bands-1"
SCHEDULER_VERSION = f"{FSRS_ENGINE_VERSION}+{SCHEDULER_POLICY_VERSION}"


@dataclass(frozen=True)
class FsrsUnitState:
    """The FSRS card fields persisted for one review unit."""

    stability: float | None = None
    difficulty: float | None = None
    fsrs_state: int = int(State.Learning)
    step: int | None = 0
    due_at: datetime | None = None
    last_review: datetime | None = None

    @classmethod
    def empty(cls) -> FsrsUnitState:
        return cls()

    def is_empty(self) -> bool:
        return self.stability is None and self.last_review is None

    @classmethod
    def from_legacy(
        cls,
        *,
        stage_index: int,
        has_passed: bool,
        due_date: date,
    ) -> FsrsUnitState:
        stage = day_rules.clamp_stage(stage_index)
        if not has_passed and stage == 0:
            return cls.empty()
        interval = max(1, LEGACY_STAGE_INTERVALS[stage])
        due_at = datetime.combine(due_date, time(4))
        return cls(
            stability=float(interval),
            difficulty=5.0,
            fsrs_state=int(State.Review),
            step=None,
            due_at=due_at,
            last_review=due_at - timedelta(days=interval),
        )


@dataclass(frozen=True)
class FsrsScheduleResult:
    state: FsrsUnitState
    due_date: date
    passed: bool
    retry_after_cards: int
    schedule_changed: bool
    hard_penalty_applied: bool
    fsrs_applied: bool
    schedule_locked: bool
    horizon_applied: bool
    fuzz_applied: bool
    raw_due_date: date | None
    raw_interval_days: int
    interval_days: int
    # True when the booked gap came from the anchor phase rather than FSRS'
    # interval. The audit fields above still carry FSRS' own answer.
    early_ladder_applied: bool = False
    anchor_applied: bool = False
    # True when a guardrail (困难 band, young-card cap, lapse recovery) replaced
    # FSRS' own answer.
    growth_cap_applied: bool = False
    guardrail_applied: bool = False
    early_step: int | None = None
    # A mature lapse keeps the pre-lapse interval until the overnight
    # confirmation passes; both columns persist on the unit.
    lapse_original_days: int | None = None
    lapse_started_on: date | None = None


@dataclass(frozen=True)
class ReplayResult:
    """The end state of replaying a unit's effective rating history."""

    state: FsrsUnitState
    due_date: date | None
    has_passed: bool
    stage_index: int
    operations: int
    skipped: int
    early_step: int | None = None


class HistoryOperation(Protocol):
    """The columns the adapter needs from review_unit_rating_operations."""

    created_at: datetime
    rating: int
    before_state_json: str


def infer_early_step(*, booked_gap_days: int | None) -> int | None:
    if booked_gap_days is None:
        return None
    return day_rules.infer_legacy_early_step(booked_gap_days=booked_gap_days)


def migrate_legacy_early_step(value: int | None) -> int | None:
    """Map the retired 0..3 anchor counter onto 0 (anchored) / 1 (graduated)."""
    if value is None:
        return None
    return day_rules.migrate_legacy_early_step(value)


def anchor_interval_days(*, rating: int, step_pending: bool, was_passed: bool) -> int:
    return day_rules.anchor_interval_days(rating=int(rating), step_pending=step_pending, was_passed=was_passed)


def next_anchor_step(*, rating: int, early_step: int | None, step_pending: bool, was_passed: bool) -> int | None:
    return day_rules.next_anchor_step(
        rating=int(rating), early_step=early_step, step_pending=step_pending, was_passed=was_passed
    )


def hard_band_days(*, previous_interval_days: int | None) -> tuple[int, int] | None:
    if previous_interval_days is None:
        return None
    return day_rules.hard_band_days(previous_interval_days)


def young_cap_days(*, rating: int, previous_interval_days: int | None) -> int | None:
    """Ceiling for a 记得/轻松 pass below ten days, or None when uncapped."""
    if previous_interval_days is None:
        return None
    return day_rules.young_cap_days(rating=int(rating), previous_interval_days=previous_interval_days)


def project_stage_index(
    *,
    current_stage: int,
    rating: int,
    result: FsrsScheduleResult,
) -> int:
    """The stored display projection after one rating (shared by live and replay)."""
    stage = day_rules.clamp_stage(current_stage)
    if not result.schedule_changed:
        return stage
    if int(rating) == 1:
        return 0
    interval = result.interval_days if result.anchor_applied or result.guardrail_applied else result.raw_interval_days
    return max(MIN_PASSED_STAGE_INDEX, stage_for_interval(interval))


build_unit_scheduler = build_scheduler


def should_apply_fsrs(
    rating: int,
    *,
    schedule_locked: bool,
    hard_penalized_today: bool = False,
) -> bool:
    _ = hard_penalized_today
    if rating >= 2 and schedule_locked:
        return False
    return True


def state_from_card(card: Card) -> FsrsUnitState:
    return FsrsUnitState(
        stability=card.stability,
        difficulty=card.difficulty,
        fsrs_state=int(card.state),
        step=card.step,
        due_at=ensure_utc_naive(card.due) if card.due else None,
        last_review=ensure_utc_naive(card.last_review) if card.last_review else None,
    )


def card_from_state(state: FsrsUnitState) -> Card:
    return Card(
        card_id=0,
        state=State(int(state.fsrs_state)),
        step=state.step,
        stability=state.stability,
        difficulty=state.difficulty,
        due=as_utc(state.due_at) if state.due_at else None,
        last_review=as_utc(state.last_review) if state.last_review else None,
    )


def state_payload(state: FsrsUnitState) -> dict[str, Any]:
    """JSON-safe audit form stored in rating snapshots for undo/amend."""
    return {
        "stability": state.stability,
        "difficulty": state.difficulty,
        "state": state.fsrs_state,
        "step": state.step,
        "due_at": state.due_at.isoformat() if state.due_at else None,
        "last_review": state.last_review.isoformat() if state.last_review else None,
    }


def rate_unit_with_fsrs(
    *,
    current: FsrsUnitState,
    has_passed: bool,
    rating: int,
    today: date,
    rated_at: datetime,
    schedule_locked: bool,
    locked_due_date: date | None,
    hard_penalized_today: bool = False,
    fuzz_key: str | None = None,
    horizon: SprintHorizon | None = None,
    scheduler: Scheduler | None = None,
    previous_interval_days: int | None = None,
    current_stage: int | None = None,
    early_step: int | None = None,
    step_pending: bool = False,
    lapse_original_days: int | None = None,
    lapse_started_on: date | None = None,
) -> FsrsScheduleResult:
    normalized = int(rating)
    if normalized not in FSRS_RATINGS:
        raise ValueError("rating must be 1-4")
    use_fsrs = should_apply_fsrs(
        normalized,
        schedule_locked=schedule_locked,
        hard_penalized_today=hard_penalized_today,
    )
    state = current
    raw_due_date: date | None = None
    raw_interval_days = 0
    if use_fsrs:
        reviewed, _ = (scheduler or build_unit_scheduler()).review_card(
            card_from_state(current),
            FSRS_RATINGS[normalized],
            review_datetime=as_utc(rated_at),
        )
        state = state_from_card(reviewed)
        raw_due_date = study_day_of(reviewed.due)
        raw_interval_days = max(0, (raw_due_date - today).days)

    passed = normalized >= 2
    schedule_changed = not (passed and schedule_locked)
    hard_penalty_applied = False
    horizon_applied = False
    fuzz_applied = False
    previous = max(0, int(previous_interval_days or 0))
    anchored = early_step is not None and int(early_step) < ANCHOR_GRADUATED_STEP
    next_step = next_anchor_step(
        rating=normalized,
        early_step=early_step,
        step_pending=step_pending,
        was_passed=has_passed,
    )
    next_lapse_original = lapse_original_days
    next_lapse_started = lapse_started_on
    anchor_applied = False
    guardrail_applied = False

    if not passed:
        due = today
        interval = 0
        if not anchored and previous >= LAPSE_MIN_PREVIOUS_DAYS:
            if next_lapse_original is None:
                next_lapse_original = previous
                next_lapse_started = today
    elif schedule_locked:
        # A pass on an early card proves nothing about the booked interval.
        due = locked_due_date or today
        interval = max(0, (due - today).days)
    elif anchored:
        interval = anchor_interval_days(
            rating=normalized,
            step_pending=step_pending,
            was_passed=has_passed,
        )
        anchor_applied = True
        due = today + timedelta(days=interval)
    else:
        if next_lapse_original is not None and next_lapse_started is not None and today > next_lapse_started:
            # The overnight confirmation passed: restore a fraction of the gap
            # the card had before the lapse, then clear the state.
            interval = lapse_recovery_days(rating=normalized, original_interval_days=next_lapse_original)
            next_lapse_original = None
            next_lapse_started = None
            guardrail_applied = True
        else:
            interval = max(MIN_PASSED_INTERVAL_DAYS, raw_interval_days)
            if normalized == 2:
                band = hard_band_days(previous_interval_days=previous)
                if band is not None:
                    low, high = band
                    guarded = min(max(interval, low), high)
                    guardrail_applied = guarded != interval
                    interval = guarded
            else:
                cap = young_cap_days(rating=normalized, previous_interval_days=previous)
                if cap is not None and interval > cap:
                    interval = cap
                    guardrail_applied = True
        if fuzz_key and interval >= FUZZ_MIN_INTERVAL_DAYS:
            offset = day_rules.fuzz_offset(interval, f"{fuzz_key}:fsrs")
            if offset:
                interval = max(1, interval + offset)
                fuzz_applied = True
        due = today + timedelta(days=interval)
        if horizon is not None:
            bounded = horizon.schedule(interval, today=today, seed=fuzz_key)
            horizon_applied = bounded != due
            due = bounded
            interval = max(1, (due - today).days)

    return FsrsScheduleResult(
        state=state,
        due_date=due,
        passed=passed,
        retry_after_cards=0 if passed else RETRY_AFTER_CARDS,
        schedule_changed=schedule_changed,
        hard_penalty_applied=hard_penalty_applied,
        fsrs_applied=use_fsrs,
        schedule_locked=schedule_locked,
        horizon_applied=horizon_applied,
        fuzz_applied=fuzz_applied,
        raw_due_date=raw_due_date,
        raw_interval_days=raw_interval_days,
        interval_days=interval,
        early_ladder_applied=anchor_applied,
        anchor_applied=anchor_applied,
        growth_cap_applied=guardrail_applied,
        guardrail_applied=guardrail_applied,
        early_step=next_step,
        lapse_original_days=next_lapse_original,
        lapse_started_on=next_lapse_started,
    )


def replay_history(
    operations: Sequence[HistoryOperation],
    *,
    unit_id: str,
    scheduler: Scheduler | None = None,
) -> ReplayResult:
    active_scheduler = scheduler or build_unit_scheduler()
    state = FsrsUnitState.empty()
    due_date: date | None = None
    has_passed = False
    stage_index = 0
    skipped = 0
    seeded = False
    previous_interval_days: int | None = 0
    previous_operation_day: date | None = None
    early_step: int | None = None
    lapse_original: int | None = None
    lapse_started: date | None = None
    for operation in operations:
        before = _before_state(operation.before_state_json)
        operation_day = study_day_of(as_utc(operation.created_at))
        due_before = _parse_date(before.get("due_date"))
        if not seeded:
            seeded = True
            legacy_stage = int(before.get("stage_index") or 0)
            legacy_passed = bool(before.get("has_passed"))
            if legacy_stage > 0 or legacy_passed:
                state = FsrsUnitState.from_legacy(
                    stage_index=legacy_stage,
                    has_passed=legacy_passed,
                    due_date=due_before or operation_day,
                )
                stage_index = min(legacy_stage, len(LEGACY_STAGE_INTERVALS) - 1)
                has_passed = legacy_passed
                due_date = due_before
                previous_interval_days = LEGACY_STAGE_INTERVALS[stage_index]
                recorded_step = before.get("early_step")
                early_step = (
                    migrate_legacy_early_step(int(str(recorded_step)))
                    if recorded_step not in (None, "")
                    else migrate_legacy_early_step(infer_early_step(booked_gap_days=previous_interval_days))
                )
            else:
                previous_interval_days = 0
                early_step = ANCHOR_PHASE_STEP
            recorded_lapse = before.get("lapse_original_days")
            lapse_original = int(str(recorded_lapse)) if recorded_lapse not in (None, "") else None
            lapse_started = _parse_date(before.get("lapse_started_on"))
        if due_before is not None and previous_operation_day is not None:
            previous_interval_days = max(0, (due_before - previous_operation_day).days)
        schedule_locked = due_before is not None and due_before > operation_day
        if early_step is None and previous_operation_day is not None:
            early_step = migrate_legacy_early_step(infer_early_step(booked_gap_days=previous_interval_days))
        try:
            result = rate_unit_with_fsrs(
                current=state,
                has_passed=bool(before.get("has_passed")),
                rating=int(operation.rating),
                today=operation_day,
                rated_at=as_utc(operation.created_at),
                schedule_locked=schedule_locked,
                locked_due_date=due_before if schedule_locked else None,
                fuzz_key=unit_id,
                scheduler=active_scheduler,
                previous_interval_days=previous_interval_days,
                current_stage=stage_index,
                early_step=early_step,
                lapse_original_days=lapse_original,
                lapse_started_on=lapse_started,
            )
        except (TypeError, ValueError):
            skipped += 1
            continue
        state = result.state
        due_date = result.due_date
        has_passed = bool(before.get("has_passed")) or result.passed
        early_step = result.early_step
        lapse_original = result.lapse_original_days
        lapse_started = result.lapse_started_on
        # The same projection the live rating persists, so a replay cannot put
        # a unit in a different display band than earning it live would.
        stage_index = project_stage_index(
            current_stage=stage_index,
            rating=int(operation.rating),
            result=result,
        )
        previous_operation_day = operation_day
    return ReplayResult(
        state=state,
        due_date=due_date,
        has_passed=has_passed,
        stage_index=stage_index,
        operations=len(operations),
        skipped=skipped,
        early_step=early_step,
    )


def _before_state(raw: str) -> dict[str, Any]:
    try:
        loaded = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    state = loaded.get("state") if isinstance(loaded, dict) else None
    return state if isinstance(state, dict) else {}


def _parse_date(value: Any) -> date | None:
    raw = str(value or "").strip()[:10]
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


__all__ = [
    "ANCHOR_EASY_DAYS",
    "ANCHOR_FIRST_EASY_DAYS",
    "ANCHOR_GRADUATED_STEP",
    "ANCHOR_HARD_DAYS",
    "ANCHOR_PASS_DAYS",
    "ANCHOR_PHASE_STEP",
    "ANCHOR_STEPS",
    "ANCHOR_STEP_DAYS",
    "CAP_MAX_PREVIOUS_DAYS",
    "DEFAULT_RETENTION",
    "EASY_CAP_RATIO",
    "FSRS_ENGINE_VERSION",
    "FSRS_RATINGS",
    "FsrsScheduleResult",
    "FsrsUnitState",
    "GOOD_CAP_RATIO",
    "HARD_RATIO_MAX",
    "HARD_RATIO_MIN",
    "HistoryOperation",
    "LAPSE_MIN_PREVIOUS_DAYS",
    "LAPSE_RECOVERY_RATIO",
    "LEGACY_STAGE_INTERVALS",
    "MAXIMUM_INTERVAL_DAYS",
    "MIN_PASSED_STAGE_INDEX",
    "ReplayResult",
    "SCHEDULER_POLICY_VERSION",
    "SCHEDULER_VERSION",
    "Scheduler",
    "anchor_interval_days",
    "build_unit_scheduler",
    "card_from_state",
    "hard_band_days",
    "infer_early_step",
    "lapse_recovery_days",
    "migrate_legacy_early_step",
    "next_anchor_step",
    "project_stage_index",
    "rate_unit_with_fsrs",
    "replay_history",
    "should_apply_fsrs",
    "stage_for_interval",
    "state_from_card",
    "state_payload",
    "young_cap_days",
]
