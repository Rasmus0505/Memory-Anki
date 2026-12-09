from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import study_day_of
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState

from .unit_scheduler import INTERVAL_DAYS, assert_schedulable_due, clamp_stage


@dataclass(frozen=True)
class InheritanceSource:
    """Entry-time evidence: reconciliation must not vote on its own mutations."""

    id: str
    anchor_uid: str
    unit_kind: str
    node_uids: frozenset[str]
    active: bool
    stage_index: int
    due_date: date
    has_passed: bool
    last_passed_at: datetime | None
    # Fixed early-ladder position. Carried with the schedule so a split or a
    # restored mark does not replay a review the learner already did.
    early_step: int | None = None
    # Any FSRS checkpoint at all. A row that was rated (even 忘记) has one; a
    # row that only exists because a mark was drawn does not.
    fsrs_last_review: datetime | None = None
    fsrs_stability: float | None = None
    fsrs_difficulty: float | None = None
    fsrs_state: int | None = None
    fsrs_step: int | None = None
    fsrs_due_at: datetime | None = None
    fsrs_scheduler_version: str | None = None
    lapse_original_interval_days: int | None = None
    lapse_started_on: date | None = None

    @classmethod
    def from_row(cls, row: ReviewUnitState) -> InheritanceSource:
        return cls(
            id=row.id,
            anchor_uid=row.anchor_uid,
            unit_kind=row.unit_kind,
            node_uids=frozenset(_json_load_list(row.node_uids_json)),
            active=row.active,
            stage_index=row.stage_index,
            due_date=row.due_date,
            has_passed=row.has_passed,
            last_passed_at=row.last_passed_at,
            early_step=row.early_step,
            fsrs_last_review=row.fsrs_last_review,
            fsrs_stability=row.fsrs_stability,
            fsrs_difficulty=row.fsrs_difficulty,
            fsrs_state=row.fsrs_state,
            fsrs_step=row.fsrs_step,
            fsrs_due_at=row.fsrs_due_at,
            fsrs_scheduler_version=row.fsrs_scheduler_version,
            lapse_original_interval_days=row.lapse_original_interval_days,
            lapse_started_on=row.lapse_started_on,
        )


def _json_load_list(raw: str | None) -> list[str]:
    """Corrupt membership is not evidence of a genuinely unstudied region."""
    if not raw:
        raise ValueError("review unit membership is missing")
    value = json.loads(raw)
    if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
        raise ValueError("review unit membership must be a list of node UIDs")
    return value


def _members(row: InheritanceSource) -> frozenset[str]:
    return row.node_uids


def inheritance_candidates(session: Session, palace_id: int) -> list[InheritanceSource]:
    rows = (
        session.query(ReviewUnitState)
        .filter(
            ReviewUnitState.palace_id == palace_id,
            ReviewUnitState.permanently_removed.is_(False),
        )
        .order_by(ReviewUnitState.updated_at.asc(), ReviewUnitState.id.asc())
        .all()
    )
    return [InheritanceSource.from_row(row) for row in rows]


def region_is_live(candidates: list[InheritanceSource], members: set[str]) -> bool:
    return any(row.active and _members(row) & members for row in candidates)


def overlapping_sources(
    candidates: list[InheritanceSource],
    members: set[str],
) -> list[InheritanceSource]:
    selected: dict[str, InheritanceSource] = {}
    for uid in sorted(members):
        overlapping = [row for row in candidates if uid in _members(row)]
        active = [row for row in overlapping if row.active]
        for row in active or overlapping:
            selected[row.id] = row
    return list(selected.values())


def sources_for_members(
    candidates: list[InheritanceSource],
    members: set[str],
    nodes: dict[str, Any],
) -> list[InheritanceSource]:
    branches = [row for row in candidates if row.unit_kind != "cohort"]
    selected = {row.id: row for row in overlapping_sources(branches, members)}
    known_members = set().union(*(_members(row) for row in candidates))
    for uid in sorted(members - known_members):
        parent = nodes[uid].get("parent_uid")
        visited = {uid}
        while parent is not None:
            if parent in visited:
                raise ValueError("cycle in review unit ancestor chain")
            visited.add(parent)
            owners = [row for row in branches if parent in _members(row) or parent == row.anchor_uid]
            active = [row for row in owners if row.active]
            if owners:
                for row in active or owners:
                    selected[row.id] = row
                break
            parent = nodes[parent].get("parent_uid")
    return list(selected.values())


def same_identity_sources(
    candidates: list[InheritanceSource],
    anchor_uid: str,
    unit_kind: str,
) -> list[InheritanceSource]:
    """Prior incarnations of one active identity, oldest first."""
    return [
        row for row in candidates if (str(row.anchor_uid), str(row.unit_kind)) == (str(anchor_uid), str(unit_kind))
    ]


def has_learning_evidence(row: Any) -> bool:
    return bool(
        getattr(row, "has_passed", False)
        or getattr(row, "last_passed_at", None) is not None
        or getattr(row, "fsrs_last_review", None) is not None
        or getattr(row, "early_step", None) is not None
        or int(getattr(row, "stage_index", 0) or 0) > 0
    )


def evidence_sources(sources: Sequence[Any]) -> list[Any]:
    evidence = [row for row in sources if has_learning_evidence(row)]
    return evidence or list(sources)


def inheritance_vote(
    sources: list[InheritanceSource],
    *,
    default_stage: int,
    default_due: date,
) -> tuple[int, date, bool]:
    if not sources:
        return default_stage, default_due, False
    # Bad evidence must fail before writes, never silently rebook studied content.
    for row in sources:
        assert_schedulable_due(row.due_date, today=default_due)
    voters = evidence_sources(sources)
    return (
        min(int(row.stage_index) for row in voters),
        min(row.due_date for row in sources),
        all(bool(row.has_passed) for row in voters),
    )


def has_fsrs_checkpoint(row: Any) -> bool:
    """True when the row holds an actual FSRS memory state, not just a bucket."""
    return bool(
        getattr(row, "fsrs_stability", None) is not None or getattr(row, "fsrs_last_review", None) is not None
    )


def _booked_interval_days(row: InheritanceSource) -> int:
    """The gap the row was actually booked at, regardless of its display bucket."""
    if row.fsrs_last_review is not None:
        return max(0, (row.due_date - study_day_of(row.fsrs_last_review)).days)
    if row.stage_index > 0:
        return INTERVAL_DAYS[clamp_stage(row.stage_index)]
    return 0


def inheritance_memory_source(
    sources: Sequence[InheritanceSource],
    candidates: Sequence[InheritanceSource],
    members: set[str],
) -> InheritanceSource | None:
    region = set(members)
    pools = (
        list(sources),
        [row for row in candidates if _members(row) & region],
    )
    for pool in pools:
        checkpointed = [row for row in evidence_sources(pool) if has_fsrs_checkpoint(row)]
        if checkpointed:
            return min(
                checkpointed,
                key=lambda row: (_booked_interval_days(row), row.due_date, row.id),
            )
    return None


def inherited_early_step(sources: list[InheritanceSource]) -> int | None:
    if not sources:
        return None
    weakest = min(
        evidence_sources(sources),
        key=lambda row: (int(row.stage_index), row.due_date),
    )
    return weakest.early_step


def find_resurrectable(
    candidates: list[InheritanceSource],
    *,
    anchor_uid: str,
    unit_kind: str,
    region_is_live: bool,
) -> InheritanceSource | None:
    if region_is_live:
        return None
    same_identity = same_identity_sources(candidates, anchor_uid, unit_kind)
    return same_identity[-1] if same_identity else None


__all__ = [
    "evidence_sources",
    "find_resurrectable",
    "has_fsrs_checkpoint",
    "has_learning_evidence",
    "inheritance_candidates",
    "inheritance_memory_source",
    "inheritance_vote",
    "inherited_early_step",
    "overlapping_sources",
    "region_is_live",
    "same_identity_sources",
]
