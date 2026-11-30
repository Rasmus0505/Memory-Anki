"""新学习引擎 vs 旧排期：随机状态 + 随机评分序列逐步对拍。

真实数据只覆盖一部分分支（成熟卡遗忘恢复、冲刺上限、三次重练用尽……），
这里用固定种子生成几千条场景，旧 ``rate_unit`` 和新 ``study_engine.rate``
每一步都必须给出完全相同的排期。旧排期删除前，这是新引擎正确的主证据。
"""

from __future__ import annotations

import random
from datetime import UTC, date, datetime, time, timedelta

import pytest

from memory_anki.core.exam_horizon import SprintHorizon
from memory_anki.modules.memory.application.unit_fsrs_adapter import FsrsUnitState
from memory_anki.modules.memory.application.unit_intraday import IntradayState
from memory_anki.modules.memory.application.unit_scheduler import rate_unit
from memory_anki.modules.study_engine import (
    ExamHorizon,
    FsrsCard,
    Intraday,
    UnitSchedule,
    rate,
)
from memory_anki.modules.study_engine.calendar import DEFAULT_CALENDAR

BEIJING_OFFSET = timedelta(hours=8)


def _naive(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.astimezone(UTC).replace(tzinfo=None)


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _random_moment(rng: random.Random, day: date) -> datetime:
    # 学习日内的任意本地时刻：03:00 → 次日 02:59
    minutes = rng.randrange(0, 24 * 60)
    local = datetime.combine(day, time(3)) + timedelta(minutes=minutes)
    return (local - BEIJING_OFFSET).replace(tzinfo=UTC)


def _random_start(rng: random.Random, unit_id: str, day: date) -> UnitSchedule:
    kind = rng.choice(["new", "legacy", "fsrs", "fsrs", "fsrs"])
    if kind == "new":
        return UnitSchedule(unit_id=unit_id, due_date=day, early_step=rng.choice([None, 0]))
    stage = rng.randrange(0, 10)
    has_passed = stage > 0 or rng.random() < 0.3
    due = day + timedelta(days=rng.randrange(-20, 30))
    card = FsrsCard()
    if kind == "fsrs" and has_passed:
        interval = rng.choice([1, 2, 3, 5, 8, 13, 21, 40, 90, 200])
        last = datetime.combine(due - timedelta(days=interval), time(4), tzinfo=UTC)
        card = FsrsCard(
            stability=round(rng.uniform(0.5, 120.0), 4),
            difficulty=round(rng.uniform(1.0, 10.0), 4),
            state=2,
            step=None,
            due_at=datetime.combine(due, time(4), tzinfo=UTC),
            last_review=last,
        )
    lapse_days = rng.choice([None, None, 20, 45])
    return UnitSchedule(
        unit_id=unit_id,
        due_date=due,
        has_passed=has_passed,
        stage_index=stage,
        card=card,
        early_step=rng.choice([None, 0, 1, 1]),
        lapse_original_days=lapse_days,
        lapse_started_on=(day - timedelta(days=rng.randrange(0, 3))) if lapse_days else None,
    )


def _old_step(state: dict, rating: int, now: datetime, horizon_exam: date | None) -> dict:
    today = DEFAULT_CALENDAR.study_day_of(now)
    horizon = None
    if horizon_exam is not None and (horizon_exam - today).days > 0:
        horizon = SprintHorizon(exam_date=horizon_exam, days_left=(horizon_exam - today).days)
    card: FsrsCard = state["card"]
    fsrs_state = FsrsUnitState(
        stability=card.stability,
        difficulty=card.difficulty,
        fsrs_state=card.state,
        step=card.step,
        due_at=_naive(card.due_at),
        last_review=_naive(card.last_review),
    )
    if fsrs_state.is_empty():
        fsrs_state = FsrsUnitState.from_legacy(
            stage_index=state["stage_index"],
            has_passed=state["has_passed"],
            due_date=state["due_date"],
        )
    intraday: Intraday = state["intraday"]
    result = rate_unit(
        stage_index=state["stage_index"],
        has_passed=state["has_passed"],
        rating=rating,
        had_failure_in_encounter=False,
        today=today,
        fuzz_key=state["unit_id"],
        schedule_locked=state["due_date"] > today,
        locked_due_date=state["due_date"],
        horizon=horizon,
        fsrs_state=fsrs_state,
        intraday=IntradayState(
            day=intraday.day,
            due_at=_naive(intraday.due_at),
            retries=intraday.retries,
            step_pending=intraday.step_pending,
        ),
        now=_naive(now),
        booked_due_date=state["due_date"],
        early_step=state["early_step"],
        lapse_original_days=state["lapse_original_days"],
        lapse_started_on=state["lapse_started_on"],
    )
    fs = result.fsrs_state
    nxt = result.intraday
    return {
        "unit_id": state["unit_id"],
        "due_date": result.due_date,
        "has_passed": state["has_passed"] or result.passed,
        "stage_index": result.stage_index,
        "card": FsrsCard(
            stability=fs.stability,
            difficulty=fs.difficulty,
            state=fs.fsrs_state,
            step=fs.step,
            due_at=_aware(fs.due_at),
            last_review=_aware(fs.last_review),
        ),
        "intraday": Intraday(
            day=nxt.day,
            due_at=_aware(nxt.due_at),
            retries=nxt.retries,
            step_pending=nxt.step_pending,
        ),
        "early_step": result.early_step,
        "lapse_original_days": result.lapse_original_days,
        "lapse_started_on": result.lapse_started_on,
        "kind": result.intraday_kind,
        "minutes": result.retry_after_minutes,
    }


def _comparable(schedule: UnitSchedule) -> dict:
    return {
        "unit_id": schedule.unit_id,
        "due_date": schedule.due_date,
        "has_passed": schedule.has_passed,
        "stage_index": schedule.stage_index,
        "card": schedule.card,
        "intraday": schedule.intraday,
        "early_step": schedule.early_step,
        "lapse_original_days": schedule.lapse_original_days,
        "lapse_started_on": schedule.lapse_started_on,
    }


@pytest.mark.parametrize("seed", range(6))
def test_engine_matches_old_scheduler_on_random_sequences(seed: int) -> None:
    rng = random.Random(seed)
    for case in range(500):
        start_day = date(2026, 11, 1) + timedelta(days=rng.randrange(0, 60))
        schedule = _random_start(rng, f"u{seed}-{case}", start_day)
        old = _comparable(schedule)
        exam = date(2026, 12, 26) if rng.random() < 0.4 else None
        moment = _random_moment(rng, start_day)
        for _ in range(rng.randrange(1, 9)):
            rating = rng.choice([1, 1, 2, 3, 3, 4])
            today = DEFAULT_CALENDAR.study_day_of(moment)
            horizon = None
            if exam is not None and (exam - today).days > 0:
                horizon = ExamHorizon(exam_date=exam, days_left=(exam - today).days)
            outcome = rate(schedule, rating, now=moment, horizon=horizon)
            old_next = _old_step(old, rating, moment, exam)
            new_view = _comparable(outcome.schedule)
            old_view = {k: v for k, v in old_next.items() if k in new_view}
            assert new_view == old_view, (seed, case, rating, moment)
            assert outcome.intraday_kind == old_next["kind"]
            assert outcome.retry_after_minutes == old_next["minutes"]
            schedule, old = outcome.schedule, old_view
            # 下一次评分：有时同一天稍后，有时隔几天
            if rng.random() < 0.5 and schedule.intraday.due_at is not None:
                moment = schedule.intraday.due_at + timedelta(minutes=rng.randrange(0, 30))
            else:
                moment = _random_moment(
                    rng, today + timedelta(days=rng.choice([0, 1, 1, 2, 3, 7, 15]))
                )
