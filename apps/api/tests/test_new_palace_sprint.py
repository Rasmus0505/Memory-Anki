from __future__ import annotations

from datetime import date

from memory_anki.modules.study.application.sprint_plan_domain import (
    SprintPalaceItem,
    build_sprint_plan_payload,
    schedule_new_palaces_balanced,
)


def test_schedule_new_palaces_preserves_subject_chapter_order_without_jumping():
    palaces = [
        SprintPalaceItem(1, "Ch1", 10, "政治", 100, 0, order_key=(10, 1)),
        SprintPalaceItem(2, "Ch2", 10, "政治", 40, 0, order_key=(20, 2)),
        SprintPalaceItem(3, "Ch3", 10, "政治", 50, 0, order_key=(30, 3)),
        SprintPalaceItem(4, "Ch4", 10, "政治", 90, 0, order_key=(40, 4)),
        SprintPalaceItem(5, "843-1", 11, "843", 30, 0, order_key=(10, 5)),
        SprintPalaceItem(6, "843-2", 11, "843", 30, 0, order_key=(20, 6)),
    ]
    days = schedule_new_palaces_balanced(
        palaces,
        start_date=date(2026, 11, 30),
        target_date=date(2026, 12, 1),
    )
    assert len(days) == 2
    day0 = days[0]["palace_ids"]
    day1 = days[1]["palace_ids"]
    assert sorted(day0 + day1) == [1, 2, 3, 4, 5, 6]

    # Within each subject, day indices must be monotonically non-decreasing (no jumping)
    day_of = {pid: idx for idx, d in enumerate(days) for pid in d["palace_ids"]}
    assert day_of[1] <= day_of[2] <= day_of[3] <= day_of[4]
    assert day_of[5] <= day_of[6]


def test_build_sprint_plan_payload_reports_behind_and_ahead():
    palaces_by_id = {
        1: SprintPalaceItem(1, "P1", 10, "政治", 20, 0),
        2: SprintPalaceItem(2, "P2", 10, "政治", 20, 10),
        3: SprintPalaceItem(3, "P3", 11, "843", 20, 20),
    }
    plan_days = [
        {"date": "2026-11-30", "palace_ids": [1]},
        {"date": "2026-12-01", "palace_ids": [2]},
        {"date": "2026-12-02", "palace_ids": [3]},
    ]
    behind = build_sprint_plan_payload(
        plan_days=plan_days,
        palaces_by_id=palaces_by_id,
        today=date(2026, 12, 1),
        target_date=date(2026, 12, 2),
    )
    assert behind["pace_status"] == "behind"
    assert behind["backlog_palace_ids"] == [1]
    assert behind["today_pending_palace_ids"] == [2]
    assert behind["launch_palace_ids"] == [1, 2]

    palaces_ahead = {
        1: SprintPalaceItem(1, "P1", 10, "政治", 20, 20),
        2: SprintPalaceItem(2, "P2", 10, "政治", 20, 0),
        3: SprintPalaceItem(3, "P3", 11, "843", 20, 20),
    }
    ahead = build_sprint_plan_payload(
        plan_days=plan_days,
        palaces_by_id=palaces_ahead,
        today=date(2026, 11, 30),
        target_date=date(2026, 12, 2),
    )
    assert ahead["pace_status"] == "ahead"
    assert ahead["completed_palaces"] == 2


def test_schedule_includes_deadline_and_handles_single_day():
    palace = SprintPalaceItem(1, "P", 1, "S", 5, 0)
    days = schedule_new_palaces_balanced(
        [palace], start_date=date(2026, 12, 10), target_date=date(2026, 12, 10)
    )
    assert days == [{"date": "2026-12-10", "palace_ids": [1]}]


def test_schedule_rejects_target_before_start():
    import pytest

    with pytest.raises(ValueError, match="target_date"):
        schedule_new_palaces_balanced(
            [], start_date=date(2026, 12, 11), target_date=date(2026, 12, 10)
        )


def test_payload_ignores_duplicate_deleted_and_empty_palaces():
    payload = build_sprint_plan_payload(
        plan_days=[
            {"date": "2026-11-29", "palace_ids": [1, 1, 2, 99]},
            {"date": "2026-11-30", "palace_ids": [1]},
        ],
        palaces_by_id={
            1: SprintPalaceItem(1, "P", 1, "S", 5, 2),
            2: SprintPalaceItem(2, "Empty", 1, "S", 0, 0),
        },
        today=date(2026, 11, 30),
        target_date=date(2026, 12, 10),
    )
    assert payload["total_palaces"] == 1
    assert payload["total_questions"] == 5
    assert payload["attempted_questions"] == 2
    assert payload["launch_palace_ids"] == [1]
