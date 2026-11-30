"""Single-unit and bulk-batch rating writes for freestyle rounds.

Every write in this module funnels through ``_commit_operation`` so an
optimistic concurrency race on ``FreestyleRoundState.version`` never escapes as
an unhandled ``StaleDataError`` (HTTP 500).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from memory_anki.core.time import parse_api_datetime, utc_now_naive
from memory_anki.infrastructure.db._tables.misc import (
    FreestyleRoundOperationReceipt,
    FreestyleRoundState,
)
from memory_anki.modules.memory.api import (
    domain_error_detail,
    preload_freestyle_batch_context,
    rate_freestyle_review_unit_fast,
    rate_palace_due_units,
    rate_review_unit,
    reconcile_palaces_for_unit_ids,
)
from memory_anki.modules.practice.domain.round_commands import (
    ApplyRating,
    apply_command,
)
from memory_anki.modules.practice.domain.round_plan import (
    assert_rating_identity,
    normalize_plan,
)

from .round_state_payload import _plan_of, _serve
from .round_state_service import (
    _apply_plan,
    _commit_operation,
    _operation_seen,
    _require_operation_id,
    _row_by_id,
    _text,
)


def _parse_available_at(item: dict[str, Any] | None) -> datetime | None:
    """The rating response carries an offset-aware instant; storage is naive UTC."""
    raw = str((item or {}).get("intraday_due_at") or "").strip()
    if not raw:
        return None
    return parse_api_datetime(raw)


def _text_optional(item: dict[str, Any] | None, key: str) -> str | None:
    value = str((item or {}).get(key) or "").strip()
    return value or None


def apply_round_rating(
    session: Session,
    *,
    round_id: str,
    operation_id: str,
    expected_version: int,
    card_id: str,
    occurrence_id: str,
    encounter_id: str,
    rating: int,
    unit_id: str | None = None,
    unit_revision: int | None = None,
    available_at: datetime | None = None,
    intraday_kind: str | None = None,
    intraday_exhausted: bool = False,
) -> dict[str, Any]:
    op_id = _require_operation_id(operation_id)
    row = _row_by_id(session, round_id)
    if row is None:
        raise ValueError("freestyle round not found")
    if op_id and _operation_seen(session, row, op_id):
        return _serve(session, row, duplicate=True)
    if int(expected_version or 0) > 0 and int(row.version or 0) != int(expected_version):
        return _serve(session, row, conflict=True)
    if row.status != "active":
        raise ValueError("freestyle round is not active")
    plan, _ = apply_command(
        _plan_of(row),
        ApplyRating(
            card_id=card_id,
            rating=int(rating),
            encounter_id=encounter_id,
            occurrence_id=occurrence_id or "",
            unit_id=unit_id or "",
            round_id=row.round_id,
            unit_revision=unit_revision,
            available_at=available_at,
            intraday_kind=intraday_kind,
            intraday_exhausted=intraday_exhausted,
        ),
    )
    changed = _apply_plan(row, plan, operation_id=op_id)
    if not changed:
        row.last_operation_id = op_id
    if not _commit_operation(session, row, op_id):
        return _serve(session, row, conflict=True)
    return _serve(session, row)


def rate_freestyle_round_unit(
    session: Session,
    *,
    round_id: str,
    operation_id: str,
    expected_version: int,
    intent_sequence: int = 0,
    card_id: str,
    occurrence_id: str,
    encounter_id: str,
    rating: int,
    study_session_id: str,
    unit_id: str,
    unit_revision: int,
    palace_batch: dict[str, Any] | None = None,
) -> dict[str, Any]:
    op_id = _require_operation_id(operation_id)
    row = _row_by_id(session, round_id)
    if row is None:
        raise ValueError("freestyle round not found")
    if _operation_seen(session, row, op_id):
        return {"item": None, "round": _serve(session, row, duplicate=True)}
    assert_rating_identity(
        _plan_of(row),
        card_id=card_id,
        occurrence_id=occurrence_id or "",
        encounter_id=encounter_id,
        unit_id=unit_id,
    )

    occurrence = next(
        (
            entry
            for entry in _plan_of(row).get("occurrences", [])
            if entry.get("occurrence_id") == occurrence_id
        ),
        None,
    )
    attempt_identity = {
        "card_id": card_id,
        "occurrence_id": occurrence_id or "",
        "retry_attempt": int((occurrence or {}).get("retry_attempt") or 0),
    }
    item: dict[str, Any] | None = None
    batch = palace_batch if isinstance(palace_batch, dict) else None
    if batch:
        current = batch.get("current")
        if not isinstance(current, dict):
            current = {
                "study_session_id": study_session_id,
                "unit_id": unit_id,
                "unit_revision": unit_revision,
                "encounter_id": encounter_id,
            }
        item = rate_palace_due_units(
            session,
            palace_id=int(batch.get("palace_id") or 0),
            operation_id=op_id,
            rating=rating,
            round_id=row.round_id,
            current={**current, **attempt_identity},
            exclude_unit_ids=[str(value) for value in batch.get("exclude_unit_ids") or []],
            include_unit_ids=[str(value) for value in batch.get("include_unit_ids") or []],
            commit=False,
            adopt_live_revision=True,
        )
    elif _text(unit_id):
        item = rate_review_unit(
            session,
            study_session_id=study_session_id,
            unit_id=unit_id,
            unit_revision=int(unit_revision or 0),
            encounter_id=encounter_id,
            operation_id=op_id,
            rating=rating,
            round_id=row.round_id,
            commit=False,
            card_id=card_id,
            occurrence_id=occurrence_id or "",
            retry_attempt=int((occurrence or {}).get("retry_attempt") or 0),
            adopt_live_revision=True,
        )

    if _operation_seen(session, row, op_id):
        return {"item": item, "round": _serve(session, row, duplicate=True)}

    payload = apply_round_rating(
        session,
        round_id=row.round_id,
        operation_id=op_id,
        expected_version=0,
        card_id=card_id,
        occurrence_id=occurrence_id or "",
        encounter_id=encounter_id,
        rating=rating,
        unit_id=unit_id,
        unit_revision=unit_revision,
        available_at=_parse_available_at(item),
        intraday_kind=_text_optional(item, "intraday_kind"),
        intraday_exhausted=bool((item or {}).get("intraday_exhausted")),
    )
    return {"item": item, "round": payload}


def _preload_round_receipts(
    session: Session,
    operation_ids: list[str],
) -> dict[str, FreestyleRoundOperationReceipt]:
    cleaned = sorted({op for op in operation_ids if op})
    if not cleaned:
        return {}
    found: dict[str, FreestyleRoundOperationReceipt] = {}
    for idx in range(0, len(cleaned), 400):
        chunk = cleaned[idx : idx + 400]
        for receipt in (
            session.query(FreestyleRoundOperationReceipt)
            .filter(FreestyleRoundOperationReceipt.operation_id.in_(chunk))
            .all()
        ):
            found[receipt.operation_id] = receipt
    return found


def rate_freestyle_round_units_batch(
    session: Session,
    *,
    round_id: str,
    items: list[dict[str, Any]],
) -> dict[str, Any]:
    """Rate many units of one freestyle round in a single transaction.

    Reconciles each referenced palace once, preloads all round receipts and unit
    rows in bulk, applies every rating without intermediate flushes, and commits
    through ``_commit_operation`` (retrying once on an optimistic version race so
    no ``StaleDataError`` or rolled-back fake ack can escape).
    """
    row = _row_by_id(session, round_id)
    if row is None:
        raise ValueError("freestyle round not found")
    if row.status != "active":
        raise ValueError("freestyle round is not active")
    if not items:
        return {"results": [], "round": _serve(session, row)}

    reconcile_palaces_for_unit_ids(
        session,
        [str(entry.get("unit_id") or "") for entry in items],
    )

    for attempt in range(3):
        row = _row_by_id(session, round_id)
        if row is None:
            raise ValueError("freestyle round not found")
        session.refresh(row)
        if row.status != "active":
            raise ValueError("freestyle round is not active")

        raw_op_ids = [str(entry.get("operation_id") or "").strip() for entry in items]
        receipts_by_id = _preload_round_receipts(session, raw_op_ids)
        preload = preload_freestyle_batch_context(
            session,
            round_id=row.round_id,
            items=items,
        )

        plan = normalize_plan(_plan_of(row))
        occurrences_by_id = {
            str(entry.get("occurrence_id") or ""): entry
            for entry in plan.get("occurrences", [])
            if entry.get("occurrence_id")
        }
        results: list[dict[str, Any]] = []
        succeeded_op_ids: list[str] = []

        for entry in items:
            card_id = str(entry.get("card_id") or "")
            occurrence_id = str(entry.get("occurrence_id") or "")
            encounter_id = str(entry.get("encounter_id") or "")
            unit_id = str(entry.get("unit_id") or "")
            unit_revision = int(entry.get("unit_revision") or 0)
            study_session_id = str(entry.get("study_session_id") or "")
            rating = int(entry.get("rating") or 0)
            close_after = bool(entry.get("close_after", True))
            try:
                op_id = _require_operation_id(str(entry.get("operation_id") or ""))
            except ValueError as exc:
                results.append(
                    {
                        "card_id": card_id,
                        "operation_id": "",
                        "status": "failed",
                        "item": None,
                        "error": str(exc),
                        "error_code": None,
                    }
                )
                continue

            existing_receipt = receipts_by_id.get(op_id)
            if existing_receipt is not None or row.last_operation_id == op_id:
                if existing_receipt is not None and existing_receipt.round_id != row.round_id:
                    results.append(
                        {
                            "card_id": card_id,
                            "operation_id": op_id,
                            "status": "failed",
                            "item": None,
                            "error": "operation_id belongs to another round",
                            "error_code": None,
                        }
                    )
                    continue
                results.append(
                    {
                        "card_id": card_id,
                        "operation_id": op_id,
                        "status": "replayed",
                        "item": None,
                        "error": None,
                        "error_code": None,
                    }
                )
                continue

            occurrence = occurrences_by_id.get(occurrence_id) if occurrence_id else None
            try:
                with session.begin_nested():
                    assert_rating_identity(
                        plan,
                        card_id=card_id,
                        occurrence_id=occurrence_id,
                        encounter_id=encounter_id,
                        unit_id=unit_id,
                    )
                    rated_item: dict[str, Any] | None = None
                    if _text(unit_id):
                        rated_item = rate_freestyle_review_unit_fast(
                            session,
                            study_session_id=study_session_id,
                            unit_id=unit_id,
                            unit_revision=unit_revision,
                            encounter_id=encounter_id,
                            operation_id=op_id,
                            rating=rating,
                            round_id=row.round_id,
                            card_id=card_id,
                            occurrence_id=occurrence_id,
                            retry_attempt=int((occurrence or {}).get("retry_attempt") or 0),
                            close_after=close_after,
                            preload=preload,
                        )
                    unit_meta = (rated_item or {}).get("unit")
                    actual_encounter_id = str((rated_item or {}).get("encounter_id") or encounter_id)
                    actual_revision = (
                        int(unit_meta["revision"])
                        if isinstance(unit_meta, dict) and unit_meta.get("revision") is not None
                        else unit_revision
                    )
                    next_plan, _ = apply_command(
                        plan,
                        ApplyRating(
                            card_id=card_id,
                            rating=rating,
                            encounter_id=actual_encounter_id,
                            occurrence_id=occurrence_id,
                            unit_id=unit_id,
                            round_id=row.round_id,
                            unit_revision=actual_revision,
                            available_at=_parse_available_at(rated_item),
                            intraday_kind=_text_optional(rated_item, "intraday_kind"),
                            intraday_exhausted=bool((rated_item or {}).get("intraday_exhausted")),
                        ),
                    )
                receipts_by_id[op_id] = FreestyleRoundOperationReceipt(
                    operation_id=op_id,
                    round_id=row.round_id,
                    created_at=utc_now_naive(),
                )
                plan = next_plan
                succeeded_op_ids.append(op_id)
                results.append(
                    {
                        "card_id": card_id,
                        "operation_id": op_id,
                        "status": "saved",
                        "item": rated_item,
                        "error": None,
                        "error_code": None,
                    }
                )
            except ValueError as exc:
                detail = domain_error_detail(exc)
                if isinstance(detail, dict):
                    error_message = str(detail.get("message") or exc)
                    error_code = str(detail.get("code") or "") or None
                else:
                    error_message = str(detail)
                    error_code = None
                results.append(
                    {
                        "card_id": card_id,
                        "operation_id": op_id,
                        "status": "failed",
                        "item": None,
                        "error": error_message,
                        "error_code": error_code,
                    }
                )

        if not succeeded_op_ids:
            return {"results": results, "round": _serve(session, row)}

        last_op_id = succeeded_op_ids[-1]
        seen_staged: set[str] = set()
        for op_id in succeeded_op_ids[:-1]:
            if op_id == last_op_id or op_id in seen_staged:
                continue
            seen_staged.add(op_id)
            session.add(receipts_by_id[op_id])
        changed = _apply_plan(row, plan, operation_id=last_op_id)
        if not changed:
            row.last_operation_id = last_op_id
        if _commit_operation(session, row, last_op_id):
            return {"results": results, "round": _serve(session, row)}
        # A concurrent write (e.g. overlay quiz progress or heartbeat) won the
        # version race; `_commit_operation` rolled back cleanly. Retry against
        # the winner's committed round snapshot.

    raise StaleDataError("freestyle round batch rating lost version race repeatedly")


__all__ = [
    "apply_round_rating",
    "rate_freestyle_round_unit",
    "rate_freestyle_round_units_batch",
]
