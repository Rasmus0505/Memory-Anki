"""Bulk-preloaded fast path for rating many freestyle review units in one transaction.

Designed specifically for USB-backed SQLite storage: preloads unit states,
palace titles, rating operations, and round encounters in chunked ``IN`` queries
before the per-unit loop, avoids per-unit flushes/commits, skips unused 4x FSRS
button-preview computations, and completes freshly minted 1-unit sessions in
memory without issuing 4 extra ``SELECT`` statements per passed unit.
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import local_day, to_api_datetime, utc_now_naive
from memory_anki.infrastructure.db._tables.misc import StudySession
from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.unit_reviews import (
    ReviewSessionUnit,
    ReviewUnitEncounter,
    ReviewUnitRatingOperation,
    ReviewUnitState,
)

from .unit_review_projection import get_palace_unit_projection
from .unit_review_service import (
    ENCOUNTER_CLOSED,
    ENCOUNTER_OPEN,
    FREESTYLE_UNIT_REVIEW_SCENE,
    ITEM_PASSED,
    ITEM_PENDING,
    SESSION_ABANDONED,
    SESSION_ACTIVE,
    SESSION_COMPLETED,
    SprintHorizon,
    _active_successor_state,
    _attempt_identity,
    _close_rated_encounter,
    _effective_rating_day,
    _rate_open_encounter,
    _same_unit_identity,
    _session_item,
    _sprint_horizon,
    _state_snapshot,
    attempt_identity_matches,
)
from .unit_scheduler import normalize_rating

_SQLITE_IN_CHUNK = 400


def _chunked(values: list[str], size: int = _SQLITE_IN_CHUNK) -> list[list[str]]:
    return [values[idx : idx + size] for idx in range(0, len(values), size)]


@dataclass
class FreestyleBatchPreload:
    operations_by_id: dict[str, ReviewUnitRatingOperation] = field(default_factory=dict)
    states_by_id: dict[str, ReviewUnitState] = field(default_factory=dict)
    palace_titles: dict[int, str] = field(default_factory=dict)
    palace_active_states: dict[int, list[ReviewUnitState]] = field(default_factory=dict)
    studies_by_id: dict[str, StudySession] = field(default_factory=dict)
    encounters_by_id: dict[str, ReviewUnitEncounter] = field(default_factory=dict)
    round_rated_by_unit: dict[str, list[ReviewUnitEncounter]] = field(default_factory=dict)
    horizon: SprintHorizon | None = None


def reconcile_palaces_for_unit_ids(session: Session, unit_ids: list[str]) -> set[int]:
    """Reconcile each unique palace referenced by ``unit_ids`` at most once."""
    cleaned = sorted({str(uid or "").strip() for uid in unit_ids if str(uid or "").strip()})
    if not cleaned:
        return set()
    palace_ids: set[int] = set()
    for chunk in _chunked(cleaned):
        rows = (
            session.query(ReviewUnitState.palace_id)
            .filter(ReviewUnitState.id.in_(chunk))
            .distinct()
            .all()
        )
        palace_ids.update(int(pid) for (pid,) in rows if pid is not None)
    for palace_id in sorted(palace_ids):
        get_palace_unit_projection(session, palace_id, allow_reconcile=True)
    if session.new or session.dirty or session.deleted:
        session.commit()
    return palace_ids


def preload_freestyle_batch_context(
    session: Session,
    *,
    round_id: str,
    items: list[dict[str, Any]],
) -> FreestyleBatchPreload:
    """Fetch all ORM rows needed by ``rate_freestyle_review_unit_fast`` up front."""
    ctx = FreestyleBatchPreload(horizon=_sprint_horizon(session))
    op_ids = sorted({str(e.get("operation_id") or "").strip() for e in items if str(e.get("operation_id") or "").strip()})
    unit_ids = sorted({str(e.get("unit_id") or "").strip() for e in items if str(e.get("unit_id") or "").strip()})
    enc_ids = sorted({str(e.get("encounter_id") or "").strip() for e in items if str(e.get("encounter_id") or "").strip()})
    study_ids = sorted({str(e.get("study_session_id") or "").strip() for e in items if str(e.get("study_session_id") or "").strip()})

    for chunk in _chunked(op_ids):
        for op in session.query(ReviewUnitRatingOperation).filter(ReviewUnitRatingOperation.id.in_(chunk)).all():
            ctx.operations_by_id[op.id] = op

    palace_ids: set[int] = set()
    for chunk in _chunked(unit_ids):
        for state in session.query(ReviewUnitState).filter(ReviewUnitState.id.in_(chunk)).all():
            ctx.states_by_id[state.id] = state
            palace_ids.add(state.palace_id)

    if palace_ids:
        sorted_pids = sorted(palace_ids)
        for p in session.query(Palace).filter(Palace.id.in_(sorted_pids)).all():
            ctx.palace_titles[p.id] = str(p.title or "")
        for st in (
            session.query(ReviewUnitState)
            .filter(ReviewUnitState.palace_id.in_(sorted_pids), ReviewUnitState.active.is_(True))
            .all()
        ):
            ctx.palace_active_states.setdefault(st.palace_id, []).append(st)
            ctx.states_by_id.setdefault(st.id, st)

    for chunk in _chunked(study_ids):
        for study in session.query(StudySession).filter(StudySession.id.in_(chunk)).all():
            ctx.studies_by_id[study.id] = study

    for chunk in _chunked(enc_ids):
        for enc in session.query(ReviewUnitEncounter).filter(ReviewUnitEncounter.id.in_(chunk)).all():
            ctx.encounters_by_id[enc.id] = enc

    if round_id and unit_ids:
        for chunk in _chunked(unit_ids):
            rated_rows = (
                session.query(ReviewUnitEncounter)
                .filter(
                    ReviewUnitEncounter.round_id == round_id,
                    ReviewUnitEncounter.unit_id.in_(chunk),
                    ReviewUnitEncounter.selected_rating.isnot(None),
                )
                .order_by(ReviewUnitEncounter.created_at.desc(), ReviewUnitEncounter.sequence.desc())
                .all()
            )
            for enc in rated_rows:
                ctx.round_rated_by_unit.setdefault(enc.unit_id, []).append(enc)
                ctx.encounters_by_id.setdefault(enc.id, enc)

    return ctx


def _resolve_round_attempts_from_preload(
    session: Session,
    *,
    candidates: list[ReviewUnitEncounter],
    identity: dict[str, Any],
    encounter_id: str,
) -> tuple[ReviewUnitEncounter | None, ReviewUnitEncounter | None]:
    latest_rated = candidates[0] if candidates else None
    today = local_day()
    previous_rated: ReviewUnitEncounter | None = None
    for candidate in candidates:
        matches = candidate.id == encounter_id or (
            bool(identity)
            and attempt_identity_matches(
                json.loads(candidate.baseline_state_json).get("attempt_identity"),
                identity,
            )
        )
        if matches and _effective_rating_day(session, candidate) == today:
            previous_rated = candidate
            break
    return previous_rated, latest_rated


def _complete_created_batch_session_fast(
    study: StudySession,
    item: ReviewSessionUnit,
    encounter: ReviewUnitEncounter,
    active_palace_states: list[ReviewUnitState],
    close_operation_id: str,
) -> None:
    now = utc_now_naive()
    encounter.status = ENCOUNTER_CLOSED
    encounter.close_operation_id = close_operation_id
    encounter.closed_at = now
    if item.status == ITEM_PASSED:
        earliest_due = min(
            (st.due_date for st in active_palace_states if st.active and st.due_date is not None),
            default=None,
        )
        if encounter.created_at is not None:
            study.started_at = encounter.created_at
        study.status = SESSION_COMPLETED
        study.ended_at = now
        study.completion_method = "all_units_passed"
        study.summary_json = json.dumps(
            {
                "study_session_id": study.id,
                "palace_id": study.palace_id,
                "completed_unit_count": 1,
                "hard_retry_count": item.hard_count,
                "again_retry_count": item.again_count,
                "next_review_date": earliest_due.isoformat() if earliest_due else None,
                "completed_at": to_api_datetime(now),
            },
            ensure_ascii=False,
        )
    else:
        study.status = SESSION_ABANDONED
        study.ended_at = now
        study.completion_method = "freestyle_batch_sync"


def rate_freestyle_review_unit_fast(
    session: Session,
    *,
    study_session_id: str,
    unit_id: str,
    unit_revision: int,
    encounter_id: str,
    operation_id: str,
    rating: int | str,
    round_id: str,
    card_id: str = "",
    occurrence_id: str = "",
    retry_attempt: int = 0,
    close_after: bool = True,
    preload: FreestyleBatchPreload | None = None,
) -> dict[str, Any]:
    """Rate one freestyle unit inside a batch transaction without per-unit
    mind-map reconciliation, redundant SQL round-trips, or intermediate commits."""
    op_id = str(operation_id or "").strip()
    if not op_id:
        raise ValueError("operation_id is required")
    existing = (
        preload.operations_by_id.get(op_id)
        if preload is not None and op_id in preload.operations_by_id
        else session.get(ReviewUnitRatingOperation, op_id)
    )
    if existing is not None:
        if existing.unit_id != unit_id:
            raise ValueError("operation_id belongs to another encounter")
        return json.loads(existing.after_state_json)

    state = (
        preload.states_by_id.get(unit_id)
        if preload is not None and unit_id in preload.states_by_id
        else session.get(ReviewUnitState, unit_id)
    )
    if state is not None and not state.active:
        state = _active_successor_state(session, state)
    if state is None or not state.active:
        raise ValueError("review unit not found")

    requested_encounter_id = str(encounter_id or "").strip()
    if not requested_encounter_id:
        raise ValueError("rating identity mismatch")
    requested_round_id = str(round_id or "").strip()
    if not requested_round_id:
        raise ValueError("round_id is required")
    requested_session_id = str(study_session_id or "").strip()

    study = (
        (preload.studies_by_id.get(requested_session_id) if preload is not None else session.get(StudySession, requested_session_id))
        if requested_session_id
        else None
    )
    encounter = (
        preload.encounters_by_id.get(requested_encounter_id)
        if preload is not None and requested_encounter_id in preload.encounters_by_id
        else session.get(ReviewUnitEncounter, requested_encounter_id)
    )
    if encounter is not None and str(encounter.unit_id or "") != str(state.id):
        raise ValueError("rating identity mismatch")

    identity = _attempt_identity(card_id, occurrence_id, retry_attempt)
    live = (
        study is not None
        and study.status == SESSION_ACTIVE
        and state.palace_id == study.palace_id
        and encounter is not None
        and encounter.study_session_id == study.id
        and encounter.unit_id == state.id
        and encounter.status == ENCOUNTER_OPEN
        and str(encounter.round_id or "") == requested_round_id
        and encounter.unit_revision == state.revision
    )
    created_for_batch = False
    skip_later_check = False
    if live:
        assert study is not None and encounter is not None
        snapshot = json.loads(encounter.baseline_state_json)
        stored_identity = snapshot.get("attempt_identity")
        if identity and stored_identity and not attempt_identity_matches(stored_identity, identity):
            if not _same_unit_identity(state.id, stored_identity, identity):
                raise ValueError("rating attempt identity mismatch")
        if identity and identity != stored_identity:
            snapshot["attempt_identity"] = identity
            encounter.baseline_state_json = json.dumps(snapshot, ensure_ascii=False)
        item = _session_item(session, study.id, state.id)
    else:
        if encounter is not None and encounter.unit_id == state.id and not identity:
            identity = json.loads(encounter.baseline_state_json).get("attempt_identity", {})
        candidates = (
            preload.round_rated_by_unit.get(state.id, [])
            if preload is not None
            else (
                session.query(ReviewUnitEncounter)
                .filter_by(unit_id=state.id, round_id=requested_round_id)
                .filter(ReviewUnitEncounter.selected_rating.isnot(None))
                .order_by(ReviewUnitEncounter.created_at.desc(), ReviewUnitEncounter.sequence.desc())
                .all()
            )
        )
        previous_rated, latest_rated = _resolve_round_attempts_from_preload(
            session,
            candidates=candidates,
            identity=identity,
            encounter_id=requested_encounter_id,
        )
        effective_encounter_id = (
            str(uuid.uuid4())
            if encounter is not None
            else requested_encounter_id
        )
        now = utc_now_naive()
        palace_title = (
            preload.palace_titles.get(state.palace_id, "")
            if preload is not None and state.palace_id in preload.palace_titles
            else str((session.get(Palace, state.palace_id) or Palace(title="")).title or "")
        )
        study = StudySession(
            id=uuid.uuid4().hex,
            status=SESSION_ACTIVE,
            scene=FREESTYLE_UNIT_REVIEW_SCENE,
            target_type="palace",
            target_id=state.palace_id,
            palace_id=state.palace_id,
            title=palace_title,
            started_at=now,
            summary_json="{}",
            progress_json="{}",
            events_json="[]",
        )
        session.add(study)
        item = ReviewSessionUnit(
            study_session_id=study.id,
            unit_id=state.id,
            unit_revision=state.revision,
            node_uids_json=state.node_uids_json,
            order_index=0,
            status=ITEM_PENDING,
            retry_count=0,
            hard_count=0,
            again_count=0,
        )
        session.add(item)
        baseline = _state_snapshot(state, item)
        if previous_rated is not None:
            baseline = json.loads(previous_rated.baseline_state_json)
            baseline["amend_source_id"] = previous_rated.id
        elif latest_rated is not None and _effective_rating_day(session, latest_rated) == local_day():
            previous_item = _session_item(session, latest_rated.study_session_id, state.id)
            for key in ("retry_count", "hard_count", "again_count"):
                baseline["item"][key] = getattr(previous_item, key)
        else:
            skip_later_check = True
        if identity:
            baseline["attempt_identity"] = identity
        encounter = ReviewUnitEncounter(
            id=effective_encounter_id,
            study_session_id=study.id,
            unit_id=state.id,
            unit_revision=state.revision,
            round_id=requested_round_id,
            sequence=0,
            created_at=now,
            baseline_state_json=json.dumps(baseline, ensure_ascii=False),
            status=ENCOUNTER_OPEN,
        )
        session.add(encounter)
        if preload is not None:
            preload.encounters_by_id[encounter.id] = encounter
        created_for_batch = True

    after = _rate_open_encounter(
        session,
        study=study,
        state=state,
        item=item,
        encounter=encounter,
        operation_id=op_id,
        rating=normalize_rating(rating),
        include_effects=False,
        skip_later_attempt_check=skip_later_check,
        horizon_override=preload.horizon if preload is not None else None,
    )
    if preload is not None:
        preload.round_rated_by_unit.setdefault(state.id, []).insert(0, encounter)

    if created_for_batch:
        active_palace_states = (
            preload.palace_active_states.get(state.palace_id)
            if preload is not None and state.palace_id in preload.palace_active_states
            else (
                session.query(ReviewUnitState)
                .filter(ReviewUnitState.palace_id == state.palace_id, ReviewUnitState.active.is_(True))
                .all()
            )
        )
        _complete_created_batch_session_fast(
            study,
            item,
            encounter,
            active_palace_states,
            f"{op_id}:close",
        )
    elif close_after:
        _close_rated_encounter(
            session,
            study=study,
            encounter=encounter,
            close_operation_id=f"{op_id}:close",
        )
        if study.status == SESSION_ACTIVE:
            study.status = SESSION_ABANDONED
            study.ended_at = utc_now_naive()
            study.completion_method = "freestyle_batch_sync"
    return after


__all__ = [
    "FreestyleBatchPreload",
    "preload_freestyle_batch_context",
    "rate_freestyle_review_unit_fast",
    "reconcile_palaces_for_unit_ids",
]
