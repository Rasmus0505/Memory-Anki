"""Server-side persistence for freestyle AI remediation sessions."""

from __future__ import annotations

import json
import re
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import to_api_datetime, utc_now_naive
from memory_anki.infrastructure.db._tables.misc import FreestyleRemediationSession

_ARCHIVE_TS_SUFFIX_RE = re.compile(r"^((?:archive|archive-practice):.+)-(\d{10,14})$")


def _normalize_round_id(round_id: str | None) -> str:
    rid = str(round_id or "").strip()[:256]
    if not rid:
        raise ValueError("round_id is required")
    return rid


def _canonical_round_id(round_id: str) -> str:
    """Collapse device-local archive record IDs onto the shared round_id.

    A locally settled archive gets ``id = "<round_id>-<settledAt>"`` while a
    server-merged archive on another device gets ``id = "srv-<round_id>"``.
    Both refer to the same round and must share one remediation session.
    """
    rid = _normalize_round_id(round_id)
    for prefix in ("archive-practice:srv-", "archive:srv-"):
        if rid.startswith(prefix):
            ns = prefix.split(":", 1)[0]
            return f"{ns}:{rid[len(prefix):]}"
    match = _ARCHIVE_TS_SUFFIX_RE.match(rid)
    if match:
        return match.group(1)
    return rid


def _find_session_row(session: Session, round_id: str) -> tuple[str, FreestyleRemediationSession | None]:
    raw_id = _normalize_round_id(round_id)
    canonical_id = _canonical_round_id(raw_id)
    candidates = [canonical_id]
    if raw_id != canonical_id:
        candidates.append(raw_id)
    for ns in ("archive:", "archive-practice:"):
        if canonical_id.startswith(ns):
            bare = canonical_id[len(ns):]
            srv_alias = f"{ns}srv-{bare}"
            if srv_alias not in candidates:
                candidates.append(srv_alias)
    for candidate in candidates:
        row = session.get(FreestyleRemediationSession, candidate)
        if row is not None:
            return canonical_id, row
    return canonical_id, None


def _empty_payload() -> dict[str, Any]:
    return {
        "rounds": [],
        "activeRoundNumber": 1,
        "activeIndex": 0,
    }


def _normalize_payload(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return _empty_payload()
    rounds = raw.get("rounds")
    normalized_rounds = [r for r in rounds if isinstance(r, dict)] if isinstance(rounds, list) else []

    raw_round_num = raw.get("activeRoundNumber")
    try:
        active_round_number = int(raw_round_num)
    except (TypeError, ValueError):
        active_round_number = 0
    if active_round_number < 1:
        last_round = normalized_rounds[-1].get("roundNumber") if normalized_rounds else 1
        try:
            active_round_number = max(1, int(last_round))
        except (TypeError, ValueError):
            active_round_number = 1

    raw_index = raw.get("activeIndex")
    try:
        active_index = max(0, int(raw_index))
    except (TypeError, ValueError):
        active_index = 0

    result: dict[str, Any] = {
        "rounds": normalized_rounds,
        "activeRoundNumber": active_round_number,
        "activeIndex": active_index,
    }
    if raw.get("activeTrack") in {"preview", "main", "remediation"}:
        result["activeTrack"] = raw["activeTrack"]
    if isinstance(raw.get("unitDispositions"), dict):
        result["unitDispositions"] = raw["unitDispositions"]
    if isinstance(raw.get("attackBatch"), dict):
        result["attackBatch"] = raw["attackBatch"]
    if isinstance(raw.get("diagnosisEntries"), list):
        result["diagnosisEntries"] = [entry for entry in raw["diagnosisEntries"] if isinstance(entry, dict)]
    if isinstance(raw.get("previewSession"), dict):
        result["previewSession"] = raw["previewSession"]
    if isinstance(raw.get("probeReview"), dict):
        result["probeReview"] = raw["probeReview"]
    return result


def _json_dump(value: dict[str, Any]) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def _json_load_object(raw: str | None) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _serialize_row(row: FreestyleRemediationSession) -> dict[str, Any]:
    return {
        "round_id": row.round_id,
        "exists": True,
        "version": int(row.version or 1),
        "payload": _normalize_payload(_json_load_object(row.payload_json)),
        "updated_at": to_api_datetime(row.updated_at) if row.updated_at else None,
    }


def get_remediation_session(session: Session, round_id: str) -> dict[str, Any]:
    canonical_id, row = _find_session_row(session, round_id)
    if row is None:
        return {
            "round_id": canonical_id,
            "exists": False,
            "version": 0,
            "payload": _empty_payload(),
            "updated_at": None,
        }
    return _serialize_row(row)


def save_remediation_session(
    session: Session,
    *,
    round_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    canonical_id, existing = _find_session_row(session, round_id)
    normalized = _normalize_payload(payload)
    serialized = _json_dump(normalized)
    now = utc_now_naive()
    row = session.get(FreestyleRemediationSession, canonical_id)
    if row is None:
        next_version = (int(existing.version or 1) + 1) if existing is not None else 1
        row = FreestyleRemediationSession(
            round_id=canonical_id,
            version=next_version,
            payload_json=serialized,
            created_at=existing.created_at if existing is not None else now,
            updated_at=now,
        )
        session.add(row)
        if existing is not None and existing.round_id != canonical_id:
            session.delete(existing)
        session.commit()
        return _serialize_row(row)

    if row.payload_json != serialized:
        row.payload_json = serialized
        row.version = int(row.version or 1) + 1
        row.updated_at = now
        session.commit()
    return _serialize_row(row)
