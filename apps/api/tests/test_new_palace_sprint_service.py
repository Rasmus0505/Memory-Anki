from __future__ import annotations

import json
from datetime import date, datetime

import pytest
from sqlalchemy import select

from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState
from memory_anki.modules.practice.application import new_palace_sprint_service as service


def _palace(session, title="P", attempts=(0, 0), **kwargs):
    palace = Palace(title=title, **kwargs)
    session.add(palace)
    session.flush()
    session.add_all(
        PalaceQuizQuestion(palace_id=palace.id, stem=f"Q{index}", attempt_count=count)
        for index, count in enumerate(attempts)
    )
    session.flush()
    return palace


def _save(session, days, target="2026-12-10"):
    service._write_saved_plan(session, {"days": days, "target_date": target})


def _all_ids(payload):
    return [p["palace_id"] for day in payload["days"] for p in day["palaces"]]


def test_multi_subject_counts_and_names_stay_paired(db_session):
    first = Subject(name="Z subject")
    second = Subject(name="A subject")
    db_session.add_all([first, second])
    db_session.flush()
    palace = _palace(db_session, attempts=(0, 2), subjects=[first, second])
    deleted = PalaceQuizQuestion(
        palace_id=palace.id, stem="deleted", attempt_count=1, deleted_at=datetime(2026, 11, 1)
    )
    db_session.add(deleted)
    item = service._load_palace_items(db_session)[palace.id]
    assert (item.question_count, item.attempted_count) == (2, 1)
    assert (item.subject_id, item.subject_name) == (first.id, first.name)


def test_primary_chapter_controls_subject_and_chapter_order(db_session):
    tagged = Subject(name="Tagged")
    primary = Subject(name="Primary")
    db_session.add_all([tagged, primary])
    db_session.flush()
    chapter = Chapter(subject_id=primary.id, name="Chapter", sort_order=2)
    db_session.add(chapter)
    db_session.flush()
    palace = _palace(db_session, primary_chapter_id=chapter.id, subjects=[tagged, primary])
    item = service._load_palace_items(db_session)[palace.id]
    assert (item.subject_id, item.subject_name) == (primary.id, primary.name)
    assert item.order_key[:2] == (2, chapter.id)


def test_initial_plan_only_contains_new_active_nonempty_palaces(db_session):
    new = _palace(db_session)
    _palace(db_session, attempts=(0, 1))
    _palace(db_session, attempts=(1, 1))
    _palace(db_session, archived=True)
    _palace(db_session, deleted_at=datetime(2026, 11, 1))
    _palace(db_session, attempts=())
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert _all_ids(payload) == [new.id]
    assert payload["total_questions"] == 2


def test_read_active_is_read_only_when_no_plan_exists(db_session):
    _palace(db_session)
    assert service.read_active_sprint_launch_palace_ids(db_session, on_date="2026-11-30") == []
    assert db_session.scalar(select(Config).where(Config.key == service.SPRINT_PLAN_CONFIG_KEY)) is None


def test_initialization_does_not_commit_the_callers_work(db_session):
    _palace(db_session)
    service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    db_session.rollback()
    assert db_session.scalar(select(Palace)) is None
    assert db_session.scalar(select(Config).where(Config.key == service.SPRINT_PLAN_CONFIG_KEY)) is None


def test_competing_initializer_keeps_first_plan(db_session):
    first = {"days": [{"date": "2026-11-30", "palace_ids": [1]}], "target_date": "2026-12-10"}
    later = {"days": [{"date": "2026-12-01", "palace_ids": [2]}], "target_date": "2026-12-20"}
    assert service._write_saved_plan(db_session, first, initialize=True) == first
    assert service._write_saved_plan(db_session, later, initialize=True) == first
    assert service._read_saved_plan(db_session) == first


def test_invalid_saved_json_is_repaired(db_session):
    _palace(db_session)
    db_session.add(Config(key=service.SPRINT_PLAN_CONFIG_KEY, value="not json"))
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert payload["total_palaces"] == 1
    assert service._read_saved_plan(db_session)["target_date"] == "2026-12-10"


def test_rebalance_keeps_custom_target_and_completed_original_dates(db_session):
    completed_past = _palace(db_session, attempts=(1, 1))
    completed_today = _palace(db_session, attempts=(1, 1))
    completed_early = _palace(db_session, attempts=(1, 1))
    partial_tracked = _palace(db_session, attempts=(1, 0))
    partial_untracked = _palace(db_session, attempts=(1, 0))
    fresh = _palace(db_session)
    _save(db_session, [
        {"date": "2026-11-29", "palace_ids": [completed_past.id, partial_tracked.id]},
        {"date": "2026-11-30", "palace_ids": [completed_today.id]},
        {"date": "2026-12-02", "palace_ids": [completed_early.id]},
    ], target="2026-12-05")
    payload = service.rebalance_sprint_plan(db_session, on_date="2026-11-30")
    assert payload["target_date"] == "2026-12-05"
    dates = {p["palace_id"]: day["date"] for day in payload["days"] for p in day["palaces"]}
    assert dates[completed_past.id] == "2026-11-29"
    assert dates[completed_today.id] == "2026-11-30"
    assert dates[completed_early.id] == "2026-12-02"
    assert "2026-11-30" <= dates[partial_tracked.id] <= "2026-12-05"
    assert "2026-11-30" <= dates[fresh.id] <= "2026-12-05"
    assert partial_untracked.id not in dates
    assert len(_all_ids(payload)) == len(set(_all_ids(payload))) == 5


def test_explicit_rebalance_target_is_used(db_session):
    _palace(db_session)
    service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    payload = service.rebalance_sprint_plan(
        db_session, on_date="2026-12-01", target_date="2026-12-04"
    )
    assert payload["target_date"] == "2026-12-04"
    assert payload["days"][-1]["date"] == "2026-12-04"


def test_existing_expired_plan_still_exposes_backlog(db_session):
    palace = _palace(db_session)
    _save(db_session, [{"date": "2026-12-10", "palace_ids": [palace.id]}])
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-12-11")
    assert payload["days_remaining"] == 0
    assert payload["launch_palace_ids"] == [palace.id]
    with pytest.raises(ValueError, match="target_date"):
        service.rebalance_sprint_plan(db_session, on_date="2026-12-11")


def test_due_reviews_combine_once_and_exclude_inactive_units(db_session):
    palace = _palace(db_session)
    other = _palace(db_session, attempts=(1, 1))
    for index, (pid, overrides) in enumerate([
        (palace.id, {}),
        (other.id, {}),
        (other.id, {"active": False}),
        (other.id, {"permanently_removed": True}),
        (other.id, {"has_passed": False}),
        (other.id, {"due_date": date(2026, 12, 1)}),
    ]):
        fields = dict(active=True, permanently_removed=False, has_passed=True, due_date=date(2026, 11, 30))
        fields.update(overrides)
        db_session.add(ReviewUnitState(
            id=f"unit-{index}", palace_id=pid, anchor_uid=f"node-{index}", unit_kind="section",
            node_uids_json="[]", membership_hash="m", content_hash="c", **fields,
        ))
    _save(db_session, [{"date": "2026-11-30", "palace_ids": [palace.id]}])
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert payload["due_review_palace_ids"] == [palace.id, other.id]
    assert [entry["due_unit_count"] for entry in payload["due_review_palaces"]] == [1, 1]
    assert payload["combined_launch_palace_ids"] == [palace.id, other.id]


def test_initial_plan_rejects_past_target_without_saving(db_session):
    _palace(db_session)
    with pytest.raises(ValueError, match="target_date"):
        service.get_or_create_sprint_plan(db_session, on_date="2026-12-11")
    assert service._read_saved_plan(db_session) is None


@pytest.mark.parametrize("invalid", ["2026-11-30garbage", "2026-11-30T10:00:00", "2026-02-30"])
def test_invalid_dates_are_not_silently_truncated(db_session, invalid):
    with pytest.raises(ValueError):
        service.get_or_create_sprint_plan(db_session, on_date=invalid)


def test_saved_plan_wins_over_get_target_parameter(db_session):
    palace = _palace(db_session)
    _save(db_session, [{"date": "2026-11-30", "palace_ids": [palace.id]}], target="2026-12-05")
    row = db_session.scalar(select(Config).where(Config.key == service.SPRINT_PLAN_CONFIG_KEY))
    original = row.value
    payload = service.get_or_create_sprint_plan(
        db_session, on_date="2026-11-30", target_date="2026-12-01"
    )
    assert payload["target_date"] == "2026-12-05"
    assert json.loads(row.value) == json.loads(original)


def test_sprint_routes_persist_initialization_and_rebalance(make_client, db_session):
    from memory_anki.modules.practice.presentation import router

    palace = _palace(db_session)
    db_session.commit()
    client = make_client(router)
    response = client.post('/api/v1/freestyle/sprint-plan/ensure?date=2026-11-30')
    assert response.status_code == 200
    assert palace.id in _all_ids(response.json())
    db_session.expire_all()
    assert service._read_saved_plan(db_session) is not None
    rebalanced = client.post('/api/v1/freestyle/sprint-plan/rebalance?date=2026-12-01&target_date=2026-12-05')
    assert rebalanced.status_code == 200
    db_session.expire_all()
    assert service._read_saved_plan(db_session)['target_date'] == '2026-12-05'


def test_sprint_route_rejects_invalid_dates_without_writing(make_client, db_session):
    from memory_anki.modules.practice.presentation import router

    client = make_client(router)
    response = client.post('/api/v1/freestyle/sprint-plan/ensure?date=not-a-date')
    assert response.status_code == 400
    assert service._read_saved_plan(db_session) is None


def _ai_question(session, palace, *, attempts=0, source_kind="external_ai_remediation"):
    session.add(PalaceQuizQuestion(
        palace_id=palace.id, stem="AI", attempt_count=attempts,
        source_meta_json=json.dumps({"source_kind": source_kind}),
    ))
    session.flush()


def test_ai_only_palaces_are_not_scheduled(db_session):
    palace = _palace(db_session, attempts=())
    _ai_question(db_session, palace)
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert payload["total_palaces"] == 0
    assert payload["total_questions"] == 0


def test_unattempted_ai_does_not_prevent_mixed_palace_completion(db_session):
    palace = _palace(db_session, attempts=(1, 1))
    _ai_question(db_session, palace)
    _save(db_session, [{"date": "2026-11-30", "palace_ids": [palace.id]}])
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert payload["total_questions"] == payload["attempted_questions"] == 2
    assert payload["completed_palaces"] == 1
    assert payload["launch_palace_ids"] == []


def test_attempted_ai_does_not_turn_new_base_questions_into_old_palace(db_session):
    palace = _palace(db_session)
    _ai_question(db_session, palace, attempts=1)
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert _all_ids(payload) == [palace.id]
    assert payload["total_questions"] == 2
    assert payload["attempted_questions"] == 0


@pytest.mark.parametrize("raw_meta,excluded", [
    ('{"source_kind": "external_ai_remediation"}', True),
    ('{"source_kind": " \\t\\nexternal_ai_remediation\\r "}', True),
    ('{"source_kind": "\\u3000external_ai_remediation\\u00a0"}', True),
    ('{"source_kind": "other_ai_generation"}', False),
    ('{"source_kind": null}', False),
    ('{"source_kind": ["external_ai_remediation"]}', False),
    ('["external_ai_remediation"]', False),
    ('"external_ai_remediation"', False),
    ('not json', False),
    ('', False),
])
def test_sprint_ai_filter_matches_overlay_default_rule(db_session, raw_meta, excluded):
    from memory_anki.modules.practice.application.overlay_quiz_service import (
        _is_external_ai_question,
    )

    palace = _palace(db_session, attempts=())
    db_session.add(PalaceQuizQuestion(palace_id=palace.id, stem="Q", source_meta_json=raw_meta))
    try:
        parsed = json.loads(raw_meta)
    except json.JSONDecodeError:
        parsed = {}
    assert _is_external_ai_question({"source_meta": parsed}) is excluded
    items = service._load_palace_items(db_session)
    assert (palace.id not in items) is excluded


def test_formal_ai_supplements_count_as_normal_palace_questions(db_session):
    palace = _palace(db_session, attempts=(1,))
    _ai_question(db_session, palace, source_kind="external_ai_supplement")
    _save(db_session, [{"date": "2026-11-30", "palace_ids": [palace.id]}])
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-11-30")
    assert payload["total_questions"] == 2
    assert payload["attempted_questions"] == 1
    assert payload["completed_palaces"] == 0
    assert payload["launch_palace_ids"] == [palace.id]


@pytest.mark.parametrize("tz_name", [None, "Asia/Shanghai"])
def test_default_today_uses_shared_study_day_boundary(db_session, monkeypatch, tz_name):
    from datetime import UTC

    from memory_anki.core import time as core_time

    monkeypatch.setattr(core_time, "utc_now", lambda: datetime(2026, 11, 29, 18, tzinfo=UTC))
    _palace(db_session)
    payload = service.get_or_create_sprint_plan(db_session, tz_name=tz_name)
    assert payload["today"] == core_time.local_day(tz_name).isoformat()
    assert payload["today"] == "2026-11-29"


def test_invalid_timezone_is_rejected(db_session):
    with pytest.raises(ValueError, match="invalid timezone"):
        service.get_or_create_sprint_plan(db_session, tz_name="not/a/real-timezone")


def test_today_passes_timezone_name_to_local_day(monkeypatch):
    received = []

    def fake_local_day(tz_name):
        received.append(tz_name)
        return date(2026, 11, 30)

    monkeypatch.setattr(service, "local_day", fake_local_day)
    assert service._resolve_today(None, "UTC") == date(2026, 11, 30)
    assert received == ["UTC"]


def test_daily_rebalance_runs_once_per_study_day_and_clears_backlog(db_session):
    """落后时每天第一次用到计划就自动重排一次：昨天没做完的不再堆成积压。"""
    behind = _palace(db_session, attempts=(0, 0))
    later = _palace(db_session, attempts=(0,))
    _save(db_session, [
        {"date": "2026-12-01", "palace_ids": [behind.id]},
        {"date": "2026-12-04", "palace_ids": [later.id]},
    ], target="2026-12-05")
    assert service.read_active_sprint_launch_palace_ids(db_session, on_date="2026-12-03") == [behind.id]

    assert service.ensure_daily_sprint_rebalance(db_session, on_date="2026-12-03") is True
    assert service.ensure_daily_sprint_rebalance(db_session, on_date="2026-12-03") is False
    saved = service._read_saved_plan(db_session)
    assert saved["rebalanced_on"] == "2026-12-03"
    assert all(day["date"] >= "2026-12-03" for day in saved["days"])
    payload = service.get_or_create_sprint_plan(db_session, on_date="2026-12-03")
    assert payload["backlog_palace_ids"] == []


def test_daily_rebalance_skips_after_target(db_session):
    _palace(db_session)
    _save(db_session, [{"date": "2026-12-10", "palace_ids": []}])
    assert service.ensure_daily_sprint_rebalance(db_session, on_date="2026-12-11") is False


def test_pace_counts_remaining_and_flags_behind(db_session):
    done = _palace(db_session, attempts=(1, 1))
    todo = _palace(db_session, attempts=(0, 0, 0, 0))
    _save(db_session, [{"date": "2026-12-09", "palace_ids": [done.id, todo.id]}], target="2026-12-10")
    pace = service.read_sprint_pace(db_session, on_date="2026-12-09")
    assert pace["total_questions"] == 6
    assert pace["learned_questions"] == 2
    assert pace["remaining_questions"] == 4
    assert pace["days_left"] == 2
    assert pace["need_per_day"] == 2
    assert pace["on_track"] is False  # 还没有实际速度，不能说「能按时学完」


def test_new_learning_stops_after_target_date(db_session):
    """过了截止日只复习：没学完的新宫殿不再塞进刷题流，进度提示说明新学已结束。"""
    palace = _palace(db_session)
    _save(db_session, [{"date": "2026-12-10", "palace_ids": [palace.id]}])
    assert service.read_active_sprint_launch_palace_ids(db_session, on_date="2026-12-10") == [palace.id]
    assert service.read_active_sprint_launch_palace_ids(db_session, on_date="2026-12-11") == []
    assert service.read_sprint_pace(db_session, on_date="2026-12-11")["ended"] is True
