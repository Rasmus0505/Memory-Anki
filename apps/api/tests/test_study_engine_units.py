"""学习引擎的单元测试：换日、到期、冲刺上限、一轮事件归约。"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from memory_anki.modules.study_engine import (
    DEFAULT_CALENDAR,
    Intraday,
    UnitSchedule,
    is_due,
    is_servable,
    rate,
    resolve_horizon,
)
from memory_anki.modules.study_engine.quiz_pool import QuizPool
from memory_anki.modules.study_engine.quiz_progress import QuizProgress
from memory_anki.modules.study_engine.quiz_round import QuizRound, RoundEvent, apply, fold


def _bj(text: str) -> datetime:
    return datetime.fromisoformat(text + "+08:00")


def test_study_day_rolls_over_at_3am_beijing() -> None:
    assert DEFAULT_CALENDAR.study_day_of(_bj("2026-12-01T02:59:00")) == date(2026, 11, 30)
    assert DEFAULT_CALENDAR.study_day_of(_bj("2026-12-01T03:00:00")) == date(2026, 12, 1)
    assert DEFAULT_CALENDAR.day_deadline(date(2026, 11, 30)) == _bj(
        "2026-12-01T02:45:00"
    ).astimezone(UTC)


def test_due_but_waiting_is_not_servable() -> None:
    now = _bj("2026-11-30T10:00:00")
    waiting = UnitSchedule(
        unit_id="u",
        due_date=date(2026, 11, 30),
        intraday=Intraday(due_at=now + timedelta(minutes=5)),
    )
    assert is_due(waiting, today=date(2026, 11, 30))
    assert not is_servable(waiting, today=date(2026, 11, 30), now=now)
    assert is_servable(waiting, today=date(2026, 11, 30), now=now + timedelta(minutes=5))


def test_new_card_first_pass_gets_20_minute_recheck_then_tomorrow() -> None:
    now = _bj("2026-11-30T10:00:00")
    fresh = UnitSchedule(unit_id="new", due_date=date(2026, 11, 30), early_step=0)
    first = rate(fresh, 3, now=now)
    assert first.intraday_kind == "step"
    assert first.retry_after_minutes == 20
    second = rate(first.schedule, 3, now=now + timedelta(minutes=25))
    assert second.due_date == date(2026, 12, 1)
    assert second.intraday_kind is None


def test_forgot_retries_10m_1h_3h_then_tomorrow() -> None:
    now = _bj("2026-11-30T10:00:00")
    schedule = UnitSchedule(unit_id="f", due_date=date(2026, 11, 30), has_passed=True, early_step=1)
    waits = []
    for _ in range(3):
        outcome = rate(schedule, 1, now=now)
        waits.append(outcome.retry_after_minutes)
        schedule = outcome.schedule
        now = outcome.intraday_due_at or now
    assert waits == [10, 60, 180]
    last = rate(schedule, 1, now=now)
    assert last.intraday_exhausted and last.due_date == date(2026, 12, 1)


def test_horizon_only_when_sprint_mode_on_and_before_exam() -> None:
    today = date(2026, 11, 30)
    assert resolve_horizon(exam_date="2026-12-26", sprint_mode=False, today=today) is None
    assert resolve_horizon(exam_date="2026-11-30", sprint_mode=True, today=today) is None
    horizon = resolve_horizon(exam_date="2026-12-26", sprint_mode=True, today=today)
    assert horizon is not None and horizon.last_due == date(2026, 12, 25)
    assert horizon.schedule(60, today=today, seed="x") <= date(2026, 12, 25)


def _round(ids: list[int]) -> QuizRound:
    return QuizRound(progress=QuizProgress.normalized(question_ids=ids))


def test_answer_event_is_idempotent() -> None:
    state = _round([5, 6, 7])
    event = RoundEvent(event_id="e1", kind="answered", question_id=6, state={"correct": False})
    once = apply(state, event)
    twice = apply(once, event)
    assert once == twice
    assert once.progress.completed_ids == (6,)


def test_exclude_then_restore_returns_question_to_its_place() -> None:
    state = fold(
        [
            RoundEvent(event_id="m", kind="moved", index=2),
            RoundEvent(event_id="x", kind="excluded", question_id=6),
        ],
        _round([5, 6, 7, 8]),
    )
    assert state.progress.question_ids == (5, 7, 8)
    assert state.progress.current_index == 1  # 仍停在 7
    restored = apply(state, RoundEvent(event_id="r", kind="restored", question_id=6))
    assert restored.progress.question_ids == (5, 6, 7, 8)
    assert restored.progress.question_ids[restored.progress.current_index] == 7


def test_rescope_keeps_done_questions_first() -> None:
    from memory_anki.modules.study_engine.quiz_pool import PoolSettings

    start = fold(
        [RoundEvent(event_id="a", kind="answered", question_id=7, state={"correct": True})],
        _round([5, 7]),
    )
    pool = QuizPool(
        question_ids=[9, 5, 7],
        question_palace_ids={},
        kind_counts={},
        in_range_counts={},
        palace_counts={},
        ai_question_count=0,
        pool_palace_ids=[],
        ordered_palace_ids=[1],
        unit_scope_active=True,
    )
    after = apply(
        start, RoundEvent(event_id="s", kind="rescoped", pool=pool, settings=PoolSettings())
    )
    assert after.progress.question_ids == (7, 9, 5)
    assert after.progress.current_index == 1


def test_schedule_codec_round_trips() -> None:
    from memory_anki.modules.study_engine.schedule_codec import decode, encode

    now = _bj("2026-11-30T10:00:00")
    outcome = rate(UnitSchedule(unit_id="c", due_date=date(2026, 11, 30), early_step=0), 1, now=now)
    assert decode(encode(outcome.schedule)) == outcome.schedule


def test_review_log_undo_returns_previous_schedule() -> None:
    from memory_anki.modules.study_engine.review_log import LogEntry, current_schedule

    entries = [
        LogEntry(event_id="b", kind="baseline", schedule={"v": 0}),
        LogEntry(event_id="h", kind="history"),
        LogEntry(event_id="r1", kind="rating", schedule={"v": 1}),
        LogEntry(event_id="r2", kind="rating", schedule={"v": 2}),
        LogEntry(event_id="u", kind="undo", target_event_id="r2"),
    ]
    assert current_schedule(entries) == {"v": 1}
    assert current_schedule(entries[:2]) == {"v": 0}


def test_quiz_event_codec_round_trips() -> None:
    from memory_anki.modules.study_engine.quiz_codec import decode_event, encode_event
    from memory_anki.modules.study_engine.quiz_pool import PoolSettings

    progress = QuizProgress.normalized(
        question_ids=[3, 4], completed_ids=[3], states={3: {"correct": True}}
    )
    for event in (
        RoundEvent(event_id="s", kind="seeded", progress=progress),
        RoundEvent(event_id="a", kind="answered", question_id=4, state={"correct": False}),
        RoundEvent(event_id="m", kind="moved", index=1),
        RoundEvent(event_id="k", kind="palaces_skipped", palace_ids=(7,)),
        RoundEvent(event_id="p", kind="rescoped", settings=PoolSettings(seed=3)),
    ):
        assert decode_event(event.event_id, encode_event(event)) == event
