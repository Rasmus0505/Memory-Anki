"""补漏航线的状态文档（AI 补漏题、作答、每条错题链的处置、插入位置）。

存在本轮 ``study_round.remediation_json`` 的 ``v2`` 键下，带版本号：两台设备同时改时，
后到的一方拿到 409 和最新文档，重新应用自己的那一步改动即可，不会互相覆盖。
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.study import StudyRound

MAX_DOC_BYTES = 4_000_000


class RemediationConflict(Exception):
    def __init__(self, current: dict[str, Any]) -> None:
        super().__init__("remediation doc changed")
        self.current = current


def _raw(row: StudyRound) -> dict[str, Any]:
    try:
        value = json.loads(row.remediation_json or "{}")
    except (TypeError, ValueError):
        value = {}
    return value if isinstance(value, dict) else {}


def read_doc(session: Session, round_id: str) -> dict[str, Any]:
    row = session.get(StudyRound, round_id)
    if row is None:
        raise ValueError("round not found")
    raw = _raw(row)
    legacy = {k: v for k, v in raw.items() if k not in ("v2", "v2_version", "passed_unit_ids")}
    return {
        "version": int(raw.get("v2_version") or 0),
        "doc": raw.get("v2"),
        # 旧版补漏记录（还没转成新格式时给前端转换用）
        "legacy": legacy if raw.get("v2") is None and legacy.get("rounds") else None,
    }


def write_doc(
    session: Session, round_id: str, *, base_version: int, doc: dict[str, Any]
) -> dict[str, Any]:
    row = session.get(StudyRound, round_id)
    if row is None:
        raise ValueError("round not found")
    raw = _raw(row)
    current = int(raw.get("v2_version") or 0)
    if base_version != current:
        raise RemediationConflict({"version": current, "doc": raw.get("v2")})
    encoded = json.dumps(doc, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_DOC_BYTES:
        raise ValueError("补漏记录太大，请先清理已完成的补漏题")
    raw["v2"] = doc
    raw["v2_version"] = current + 1
    passed = doc.get("passed_unit_ids") if isinstance(doc, dict) else None
    if isinstance(passed, list):
        raw["passed_unit_ids"] = [str(u) for u in passed]
    row.remediation_json = json.dumps(raw, ensure_ascii=False)
    session.commit()
    return {"version": current + 1}
