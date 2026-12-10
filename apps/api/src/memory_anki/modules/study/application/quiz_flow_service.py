from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now, utc_now_naive
from memory_anki.infrastructure.db._tables.study import QuestionAttempt, ReviewLog, StudyRound
from memory_anki.modules.study_engine import as_utc
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR
from memory_anki.modules.study_engine.quiz_codec import (
    decode_event,
    decode_settings,
    encode_progress,
    encode_settings,
)
from memory_anki.modules.study_engine.quiz_pool import PoolSettings, QuizPool, build_pool
from memory_anki.modules.study_engine.quiz_progress import QuizProgress, rescope
from memory_anki.modules.study_engine.quiz_round import QuizRound, RoundEvent

from .quiz_flow_inputs import FlowInputs, load_flow_inputs
from .quiz_flow_map import build_map
from .quiz_round_store import (
    active_round,
    append_events,
    load_quiz_round,
    round_scope,
    round_settings,
)
from .unit_rating import apply_quiz_unit_rating, retract_quiz_unit_rating

CLIENT_EVENT_KINDS = {
    "answered",
    "answer_undone",
    "moved",
    "excluded",
    "restored",
    "palaces_skipped",
    "palaces_unskipped",
    "cleared",
}
RESCORE_EVENT_KINDS = frozenset({"answer_undone", "cleared", "excluded", "restored"})
FLOW_DEFAULTS: dict[str, Any] = {
    "auto_schedule": False,
    "strict": False,
    "wrong_first": False,
    "batch_unit_ids": [],
    "deferred_unit_ids": [],
    "manual_ratings": {},
    "stage": "main",
    "settled_scopes": [],
}
WINDOW = 12
# Flow keys that describe *this* round (its chapter selection, manual ratings,
# phase), not the learner's preferences. They must never leak into the next round.
ROUND_ONLY_FLOW_KEYS = frozenset({"batch_unit_ids", "deferred_unit_ids", "manual_ratings", "stage", "settled_scopes"})
DEFAULT_SETTINGS_KEY = "client_preferences.quiz_flow_defaults"
logger = logging.getLogger(__name__)


def _preference_part(stored: dict[str, Any]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    quiz = stored.get("quiz")
    if isinstance(quiz, dict):
        result["quiz"] = {k: v for k, v in quiz.items() if k != "seed"}
    flow = stored.get("flow")
    if isinstance(flow, dict):
        result["flow"] = {k: v for k, v in flow.items() if k not in ROUND_ONLY_FLOW_KEYS}
    return result


def _read_default_settings(session: Session) -> dict[str, Any]:
    row = session.execute(text("SELECT value FROM config WHERE key = :k"), {"k": DEFAULT_SETTINGS_KEY}).first()
    try:
        value = json.loads(row[0]) if row and row[0] else {}
    except (TypeError, ValueError):
        value = {}
    return value if isinstance(value, dict) else {}


def _write_default_settings(session: Session, stored: dict[str, Any]) -> None:
    payload = json.dumps(_preference_part(stored), ensure_ascii=False, sort_keys=True)
    session.execute(
        text(
            "INSERT INTO config (key, value, updated_at) VALUES (:k, :v, :t) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
        ),
        {"k": DEFAULT_SETTINGS_KEY, "v": payload, "t": utc_now_naive()},
    )


@dataclass
class Computed:
    inputs: FlowInputs
    pool: QuizPool
    settings: PoolSettings
    progress: QuizProgress
    state: QuizRound
    last_seq: int


def _naive(value: datetime) -> datetime:
    return as_utc(value).replace(tzinfo=None)


def _client_pref(session: Session, key: str) -> dict[str, Any]:
    row = session.execute(text("SELECT value FROM config WHERE key = :k"), {"k": f"client_preferences.{key}"}).first()
    try:
        value = json.loads(row[0]) if row and row[0] else {}
    except (TypeError, ValueError):
        value = {}
    if isinstance(value, dict) and "value" in value and isinstance(value["value"], dict | bool):
        value = value["value"]
    return value if isinstance(value, dict) else {"value": value}


def flow_settings(session: Session, row: StudyRound) -> dict[str, Any]:
    stored = round_settings(row).get("flow")
    if isinstance(stored, dict):
        return {**FLOW_DEFAULTS, **stored}
    rating = _client_pref(session, "freestyle_quiz_rating_settings")
    wrong = _client_pref(session, "freestyle_wrong_priority")
    return {
        **FLOW_DEFAULTS,
        "auto_schedule": bool(rating.get("auto_sync")),
        "strict": bool(rating.get("strict")),
        "wrong_first": bool(wrong.get("enabled", wrong.get("value", False))),
    }


def quiz_settings(row: StudyRound) -> PoolSettings:
    raw = round_settings(row).get("quiz")
    return decode_settings(raw) if isinstance(raw, dict) else PoolSettings()


def _sprint_ids(session: Session, row: StudyRound, now: datetime) -> list[int]:
    if row.workspace != "primary":
        return []
    from .sprint_plan_service import read_active_sprint_launch_palace_ids

    today = DEFAULT_CALENDAR.study_day_of(now).isoformat()
    return [int(p) for p in read_active_sprint_launch_palace_ids(session, on_date=today)]


def compute(session: Session, row: StudyRound, now: datetime) -> Computed:
    from memory_anki.modules.learning_engine.public.queries import (
        engine_mode,
        flagged_ids,
        order_pool,
    )

    state, last_seq = load_quiz_round(session, row.round_id)
    settings = quiz_settings(row)
    progress = state.progress
    adaptive = engine_mode(session) == "adaptive"
    inputs = load_flow_inputs(
        session,
        scope=round_scope(row),
        # 接管模式下“近期答对过就跳过”由引擎按记忆状态决定，不再按固定天数
        settings=replace(settings, skip_recent_days=0) if adaptive else settings,
        sprint_ids=_sprint_ids(session, row, now),
        skipped_palace_ids=progress.skipped_palace_ids,
        round_id=row.round_id,
        today=DEFAULT_CALENDAR.study_day_of(now),
        # 本轮已作答（含收起来的）的题永远留在题池里：改设置、跨天都不会让作答记录消失。
        pinned_ids=frozenset(
            [*progress.completed_ids, *progress.states, *progress.parked.completed_ids, *progress.parked.states]
        ),
    )
    pool = build_pool(inputs.request)
    flagged = flagged_ids(session) - inputs.request.pinned_ids
    if flagged:
        pool = replace(pool, question_ids=[q for q in pool.question_ids if q not in flagged])
    if adaptive:
        ordered = order_pool(session, list(pool.question_ids), now=now, pinned=inputs.request.pinned_ids)
        if ordered is not None:
            pool = replace(pool, question_ids=ordered)
    progress = rescope(state.progress, pool, settings)
    return Computed(inputs, pool, settings, progress, state, last_seq)


def _synced_ratings(session: Session, round_id: str) -> dict[str, int]:
    row = session.get(StudyRound, round_id)
    legacy = round_settings(row).get("legacy_synced_ratings") if row is not None else None
    result = {str(k): int(v) for k, v in (legacy or {}).items() if v}
    result.update(_logged_ratings(session, round_id))
    return result


def _logged_ratings(session: Session, round_id: str) -> dict[str, int]:
    rows = (
        session.query(ReviewLog)
        .filter(ReviewLog.round_id == round_id, ReviewLog.source == "quiz_auto")
        .order_by(ReviewLog.seq.asc())
        .all()
    )
    undone = {r.target_event_id for r in rows if r.kind == "undo"}
    result: dict[str, int] = {}
    for r in rows:
        if r.kind == "rating" and r.event_id not in undone and r.rating:
            result[r.unit_id] = int(r.rating)
    return result


def _withdrawn_units(session: Session, round_id: str) -> set[str]:
    rows = (
        session.query(ReviewLog.unit_id, ReviewLog.kind, ReviewLog.event_id, ReviewLog.target_event_id)
        .filter(ReviewLog.round_id == round_id, ReviewLog.source == "quiz_auto")
        .all()
    )
    undone = {r.target_event_id for r in rows if r.kind == "undo" and r.target_event_id}
    rated = {r.unit_id for r in rows if r.kind == "rating" and r.event_id not in undone}
    ever = {r.unit_id for r in rows if r.kind == "rating"}
    return {uid for uid in ever if uid not in rated}


def _remediated_units(row: StudyRound) -> set[str]:
    try:
        payload = json.loads(row.remediation_json or "{}")
    except (TypeError, ValueError):
        return set()
    ids = payload.get("passed_unit_ids") if isinstance(payload, dict) else None
    return {str(u) for u in ids or []}


def _questions_window(session: Session, progress: QuizProgress) -> list[dict[str, Any]]:
    from memory_anki.modules.quiz.api import read_questions_by_ids

    ids = list(progress.question_ids)
    start = max(0, progress.current_index - 2)
    return read_questions_by_ids(session, ids[start : start + WINDOW])


def _payload(session: Session, row: StudyRound, c: Computed, *, with_questions: bool) -> dict[str, Any]:
    flow = flow_settings(session, row)
    synced = _synced_ratings(session, row.round_id)
    tree = build_map(
        c.inputs,
        pool_question_ids=list(c.progress.question_ids),
        states=c.progress.states,
        strict=bool(flow.get("strict")),
        remediated_unit_ids=_remediated_units(row),
        synced_ratings=synced,
    )
    return {
        "round": {
            "round_id": row.round_id,
            "workspace": row.workspace,
            "created_at": as_utc(row.created_at).isoformat(),
            "study_day": DEFAULT_CALENDAR.study_day_of(as_utc(row.created_at)).isoformat(),
        },
        "last_seq": c.last_seq,
        "progress": encode_progress(c.progress),
        "question_palace_ids": {str(k): v for k, v in c.pool.question_palace_ids.items()},
        "kind_counts": c.pool.kind_counts,
        "ai_question_count": c.pool.ai_question_count,
        # 近期答对过、这一轮没再出的题数（做题配置里显示）
        "skipped_recent_count": len(c.pool.skipped_recent_ids),
        "settings": {"quiz": encode_settings(c.settings), "flow": flow},
        "map": tree,
        "questions": _questions_window(session, c.progress) if with_questions else [],
        "today": DEFAULT_CALENDAR.study_day_of(as_utc(utc_now_naive())).isoformat(),
        "sprint": _sprint_pace(session, row),
        "engine": _engine_payload(session, c),
    }


def _engine_payload(session: Session, c: Computed) -> dict[str, Any] | None:
    """自适应引擎：模式、今日达标、每题小标签。引擎出错不影响刷题。"""
    from memory_anki.modules.learning_engine.public.queries import flow_payload

    try:
        return flow_payload(session, list(c.progress.question_ids), now=utc_now())
    except Exception:  # noqa: BLE001 — 引擎是附加信息，任何问题都不能挡住刷题
        logger.exception("learning engine payload failed")
        return None


def _sprint_pace(session: Session, row: StudyRound) -> dict[str, Any] | None:
    if row.workspace != "primary":
        return None
    from .sprint_plan_service import read_sprint_pace

    return read_sprint_pace(session, on_date=DEFAULT_CALENDAR.study_day_of(as_utc(utc_now_naive())).isoformat())


def start_round(session: Session, *, workspace: str, now: datetime, settle: bool) -> StudyRound:
    """开新一轮：范围 = 当下到期的复习单元（宫殿按书架顺序），设置沿用上一轮。"""
    from memory_anki.modules.study_engine import is_due

    from .legacy_import import legacy_unit_schedule

    previous = active_round(session, workspace)
    carry = round_settings(previous) if previous is not None else {}
    if previous is not None and settle:
        previous.status = "settled"
        previous.settled_at = _naive(now)
        session.flush()
    today = DEFAULT_CALENDAR.study_day_of(now)
    rows = session.execute(
        text(
            """
            SELECT u.*, p.group_sort_order AS palace_sort FROM review_unit_states u
            JOIN palaces p ON p.id = u.palace_id
            WHERE u.active = 1 AND p.deleted_at IS NULL AND p.archived = 0
            ORDER BY p.group_sort_order, p.id, u.due_date, u.topology_order, u.id
            """
        )
    ).all()
    units = [r for r in rows if is_due(legacy_unit_schedule(r), today=today)]
    palaces: list[int] = []
    for r in units:
        if int(r.palace_id) not in palaces:
            palaces.append(int(r.palace_id))
    new_row = StudyRound(
        round_id=f"quiz-{uuid.uuid4().hex}",
        workspace=workspace,
        status="active",
        scope_json=json.dumps(
            {"review_unit_ids": [str(r.id) for r in units], "palace_ids": palaces},
            ensure_ascii=False,
        ),
        settings_json=json.dumps(_new_round_settings(session, carry), ensure_ascii=False),
        created_at=_naive(now),
    )
    session.add(new_row)
    session.flush()
    return new_row


def _new_round_settings(session: Session, carry: dict[str, Any]) -> dict[str, Any]:
    """设置沿用上一轮；没有上一轮（新设备、刚清空）就用最后一次保存的做题配置。"""
    saved = _read_default_settings(session)
    source = _preference_part(carry) if carry else {}
    quiz = source.get("quiz") or saved.get("quiz")
    flow = source.get("flow") if "flow" in source else saved.get("flow")
    base = encode_settings(PoolSettings())
    if source and not saved:
        _write_default_settings(session, carry)  # older databases: remember it now
    return {
        "quiz": encode_settings(decode_settings({**base, **quiz})) if isinstance(quiz, dict) else base,
        "flow": dict(flow) if isinstance(flow, dict) else None,
    }


def _prepare_sprint(session: Session, row: StudyRound, now: datetime) -> None:
    if row.workspace != "primary":
        return
    from . import sprint_units
    from .sprint_plan_service import ensure_daily_sprint_rebalance

    sprint_units.split_whole_palace_units_once(session)
    today = DEFAULT_CALENDAR.study_day_of(now).isoformat()
    if ensure_daily_sprint_rebalance(session, on_date=today):
        session.commit()
    scope = round_scope(row)
    palaces = [int(p) for p in scope.get("palace_ids") or []]
    units = [str(u) for u in scope.get("review_unit_ids") or []]
    changed = False
    for pid in _sprint_ids(session, row, now):
        if pid not in palaces:
            palaces.append(pid)
            changed = True
        for unit_id in sprint_units.ensure_units(session, pid):
            if unit_id not in units:
                units.append(unit_id)
                changed = True
    if changed:
        row = session.get(StudyRound, row.round_id) or row
        row.scope_json = json.dumps(
            {**round_scope(row), "palace_ids": palaces, "review_unit_ids": units}, ensure_ascii=False
        )
        session.commit()
    sprint_units.backfill_answered(
        session,
        round_id=row.round_id,
        palace_ids=sprint_units.answered_sprint_palaces(session),
        strict=bool(flow_settings(session, row).get("strict")),
        now=now,
    )
    sprint_units.pull_in_after_review_end(session, now)


def read_session(session: Session, *, workspace: str, now: datetime) -> dict[str, Any]:
    from .sprint_plan_service import sprint_items_memo

    row = active_round(session, workspace)
    if row is None:
        row = start_round(session, workspace=workspace, now=now, settle=False)
        session.commit()
    with sprint_items_memo(session):
        _prepare_sprint(session, row, now)
        return _payload(session, row, compute(session, row, now), with_questions=True)


def settle_and_restart(
    session: Session,
    *,
    workspace: str,
    now: datetime,
    carry_remediation: dict[str, Any] | None = None,
    expected_round_id: str | None = None,
) -> dict[str, Any]:
    if expected_round_id:
        active = active_round(session, workspace)
        if active is not None and active.round_id != expected_round_id:
            return read_session(session, workspace=workspace, now=now)
    new_row = start_round(session, workspace=workspace, now=now, settle=True)
    if isinstance(carry_remediation, dict) and carry_remediation.get("schema") == 2:
        new_row.remediation_json = json.dumps({"v2": carry_remediation, "v2_version": 1}, ensure_ascii=False)
    session.commit()
    return read_session(session, workspace=workspace, now=now)


def _require_round(session: Session, round_id: str) -> StudyRound:
    row = session.get(StudyRound, round_id)
    if row is None or row.status != "active":
        raise ValueError("round not active")
    return row


def _rescope_event(c: Computed) -> RoundEvent | None:
    if c.progress == c.state.progress:
        return None
    return RoundEvent(event_id=f"rescope:{uuid.uuid4().hex}", kind="rescoped", pool=c.pool, settings=c.settings)


def _record_attempts(session: Session, row: StudyRound, events: list[RoundEvent], c: Computed, now: datetime) -> None:
    for event in events:
        if event.kind != "answered" or event.state.get("resolved") is not True:
            continue
        correct = event.state.get("correct")
        session.add(
            QuestionAttempt(
                event_id=f"attempt:{event.event_id}",
                question_id=event.question_id,
                palace_id=c.pool.question_palace_ids.get(event.question_id),
                round_id=row.round_id,
                source="quiz_flow",
                correct=correct if isinstance(correct, bool) else None,
                answer_json=json.dumps(dict(event.state), ensure_ascii=False),
                duration_ms=event.state.get("duration_ms"),
                answered_at=_naive(now),
            )
        )


def _auto_schedule(
    session: Session, row: StudyRound, c: Computed, now: datetime, touched: set[int]
) -> list[dict[str, Any]]:
    """只处理这次刚答的题所在的单元；打开页面、翻页、改设置都不会触发评分。"""
    flow = flow_settings(session, row)
    if not flow.get("auto_schedule") or not touched:
        return []
    tree = build_map(
        c.inputs,
        pool_question_ids=list(c.progress.question_ids),
        states=c.progress.states,
        strict=bool(flow.get("strict")),
        remediated_unit_ids=_remediated_units(row),
        synced_ratings=_synced_ratings(session, row.round_id),
    )
    manual = flow.get("manual_ratings") or {}
    withdrawn = _withdrawn_units(session, row.round_id)
    changes = []
    for unit in tree["units"]:
        if unit["unit_id"] in manual:
            continue  # 你手动定过的评分优先，刷题结果不再覆盖
        if not touched.intersection(unit["question_ids"]):
            continue
        if unit["rating"] is None:
            # 撤销作答后这个单元已经没有作答了：本轮写过的自动评分必须撤掉，
            # 否则「我把这题撤销重做对了」之后排期还按做错算。
            if unit["synced_rating"] is not None:
                change = retract_quiz_unit_rating(session, unit_id=unit["unit_id"], round_id=row.round_id, now=now)
                if change:
                    changes.append({**change, "title": unit["title"]})
            continue
        if unit["rating"] == unit["synced_rating"]:
            continue
        if not unit["ready"] and unit["synced_rating"] is None and unit["unit_id"] not in withdrawn:
            continue
        change = apply_quiz_unit_rating(
            session,
            unit_id=unit["unit_id"],
            rating=int(unit["rating"]),
            round_id=row.round_id,
            now=now,
        )
        if change:
            changes.append({**change, "title": unit["title"]})
    return changes


def post_events(
    session: Session,
    *,
    round_id: str,
    events_raw: list[dict[str, Any]],
    device: str | None,
    now: datetime,
) -> dict[str, Any]:
    row = _require_round(session, round_id)
    c = compute(session, row, now)
    incoming: list[RoundEvent] = []
    for raw in events_raw:
        kind = str(raw.get("kind") or "")
        event_id = str(raw.get("event_id") or "").strip()
        if kind not in CLIENT_EVENT_KINDS or not event_id or len(event_id) > 120:
            raise ValueError(f"invalid event: {kind or '?'}")
        incoming.append(decode_event(event_id, raw))
    prelude = [e for e in (_rescope_event(c),) if e is not None]
    state, applied = append_events(
        session, round_id=round_id, state=c.state, events=prelude + incoming, device=device, now=now
    )
    c.state, c.progress = state, state.progress
    _record_attempts(session, row, applied, c, now)
    touched = {e.question_id for e in applied if e.kind == "answered" and e.question_id}
    if any(e.kind in RESCORE_EVENT_KINDS for e in applied):
        # Undoing an answer (or clearing the round) changes the rating inputs, so the
        # whole round is re-rated — not just the questions touched by this batch.
        touched = set(c.progress.question_ids)
    ratings = _auto_schedule(session, row, c, now, touched)
    session.commit()
    _, last_seq = load_quiz_round(session, round_id)
    return {
        "applied": [e.event_id for e in applied if not e.event_id.startswith("rescope:")],
        "last_seq": last_seq,
        "progress": encode_progress(state.progress),
        "unit_ratings": ratings,
        "moments": _moments(session, applied),
        "engine_goal": _engine_goal(session, now),
        "coach": _coach(session, round_id, applied, now),
    }


def _coach(session: Session, round_id: str, applied: list[RoundEvent], now: datetime) -> dict[str, Any] | None:
    """刷题中的教练提醒（D11）：只在明显疲劳时说，一轮最多一次。"""
    if not any(e.kind == "answered" for e in applied):
        return None
    from memory_anki.modules.learning_engine.public.queries import coach_in_session

    try:
        return coach_in_session(session, round_id=round_id, now=now)
    except Exception:  # noqa: BLE001
        logger.exception("learning engine coach failed")
        return None


def _engine_goal(session: Session, now: datetime) -> dict[str, Any] | None:
    from memory_anki.modules.learning_engine.public.queries import goal_now

    try:
        return goal_now(session, now=now)
    except Exception:  # noqa: BLE001
        logger.exception("learning engine goal failed")
        return None


def _moments(session: Session, applied: list[RoundEvent]) -> dict[str, Any]:
    """答后瞬间（涟漪 / 当场诊断 / 解锁 / 里程碑），按客户端事件号返回。"""
    from memory_anki.modules.learning_engine.public.queries import moments_for

    ids = [e.event_id for e in applied if e.kind == "answered" and e.state.get("resolved") is True]
    if not ids:
        return {}
    try:
        found = moments_for(session, [f"attempt:{eid}" for eid in ids])
    except Exception:  # noqa: BLE001
        logger.exception("learning engine moments failed")
        return {}
    return {eid: found[f"attempt:{eid}"] for eid in ids if f"attempt:{eid}" in found}


def update_settings(
    session: Session,
    *,
    round_id: str,
    quiz: dict[str, Any] | None,
    flow: dict[str, Any] | None,
    now: datetime,
) -> dict[str, Any]:
    """改了立即生效：存进本轮设置，重算做题池，返回完整新会话。"""
    row = _require_round(session, round_id)
    stored = round_settings(row)
    before = flow_settings(session, row)
    if quiz is not None:
        merged = {**encode_settings(quiz_settings(row)), **quiz}
        stored["quiz"] = encode_settings(decode_settings(merged))
    if flow is not None:
        stored["flow"] = {**flow_settings(session, row), **flow}
    row.settings_json = json.dumps(stored, ensure_ascii=False, sort_keys=True)
    _write_default_settings(session, stored)
    session.flush()
    c = compute(session, row, now)
    event = _rescope_event(c)
    if event is not None:
        state, _ = append_events(session, round_id=round_id, state=c.state, events=[event], device="server", now=now)
        c.state = state
    ratings = _resync_after_settings(session, row, c, now, before)
    session.commit()
    c.last_seq = load_quiz_round(session, round_id)[1]
    return {**_payload(session, row, c, with_questions=True), "unit_ratings": ratings}


def _resync_after_settings(
    session: Session, row: StudyRound, c: Computed, now: datetime, before: dict[str, Any]
) -> list[dict[str, Any]]:
    after = flow_settings(session, row)
    if not after.get("auto_schedule"):
        return []
    strict_changed = bool(before.get("strict")) != bool(after.get("strict"))
    turned_on = not before.get("auto_schedule")
    if not (strict_changed or turned_on):
        return []
    return _auto_schedule(session, row, c, now, set(c.progress.question_ids))


def rate_unit_manually(
    session: Session, *, round_id: str, unit_id: str, rating: int, now: datetime
) -> dict[str, Any]:
    """「标掌握」/「调整评分」：手动给单元评分并写入排期，之后刷题结果不再覆盖它。"""
    if rating not in (1, 2, 3, 4):
        raise ValueError("rating must be 1-4")
    row = _require_round(session, round_id)
    stored = round_settings(row)
    flow = flow_settings(session, row)
    flow["manual_ratings"] = {**(flow.get("manual_ratings") or {}), unit_id: rating}
    stored["flow"] = flow
    row.settings_json = json.dumps(stored, ensure_ascii=False, sort_keys=True)
    change = apply_quiz_unit_rating(session, unit_id=unit_id, rating=rating, round_id=round_id, now=now)
    session.commit()
    return {"change": change, "flow": flow}


def read_wrong_question_ids(session: Session, *, workspace: str) -> dict[str, Any]:
    """本轮做错的题（只读、轻量：只重放进度事件，不组题）。宫殿编辑页题目地图的「本轮错」角标用。"""
    row = active_round(session, workspace)
    if row is None:
        return {
            "workspace": workspace,
            "round_id": None,
            "plan_version": 0,
            "wrong_question_ids": [],
        }
    state, last_seq = load_quiz_round(session, row.round_id)
    wrong = sorted(
        int(qid)
        for qid, item in state.progress.states.items()
        if isinstance(item, dict) and item.get("resolved") and item.get("correct") is False
    )
    return {
        "workspace": workspace,
        "round_id": row.round_id,
        "plan_version": int(last_seq or 0),
        "wrong_question_ids": wrong,
    }


def list_history(session: Session, *, workspace: str, limit: int = 30) -> list[dict[str, Any]]:
    rows = (
        session.query(StudyRound)
        .filter(StudyRound.workspace == workspace, StudyRound.status == "settled")
        .order_by(StudyRound.settled_at.desc())
        .limit(limit)
        .all()
    )
    out = []
    for r in rows:
        state, _ = load_quiz_round(session, r.round_id)
        p = state.progress
        wrong = [q for q, s in p.states.items() if s.get("resolved") and s.get("correct") is False]
        out.append(
            {
                "round_id": r.round_id,
                "created_at": as_utc(r.created_at).isoformat(),
                "settled_at": as_utc(r.settled_at).isoformat() if r.settled_at else None,
                "total": len(p.question_ids),
                "answered": len(p.completed_ids),
                "wrong_question_ids": wrong,
            }
        )
    return out
