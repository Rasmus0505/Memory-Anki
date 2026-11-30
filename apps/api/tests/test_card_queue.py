"""刷卡队列：原卡、复查/重练追加、到点、后写覆盖、打开落点。"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from memory_anki.modules.study_engine.card_queue import (
    CardRating,
    build_queue,
    next_open_after,
    open_index,
)

NOW = datetime(2026, 11, 30, 2, 0, tzinfo=UTC)


def test_source_cards_then_appended_reappearances_in_rating_order() -> None:
    ratings = [
        CardRating("b", 0, 1, "retry", NOW + timedelta(minutes=10)),
        CardRating("a", 0, 3, "step", NOW - timedelta(minutes=1)),
    ]
    items = build_queue(["a", "b", "c"], ratings, now=NOW)
    assert [(i.unit_id, i.occurrence, i.kind, i.status) for i in items] == [
        ("a", 0, "source", "rated"),
        ("b", 0, "source", "rated"),
        ("c", 0, "source", "unrated"),
        ("b", 1, "retry", "waiting"),
        ("a", 1, "step", "due"),
    ]
    # 打开时先去到点的重练/复查，而不是还没评的新卡
    assert open_index(items) == 4


def test_last_write_wins_for_the_same_occurrence() -> None:
    ratings = [
        CardRating("a", 0, 1, "retry", NOW),
        CardRating("a", 0, 3, None, None),
    ]
    items = build_queue(["a"], ratings, now=NOW)
    assert [(i.occurrence, i.rating) for i in items] == [(0, 3)]


def test_rated_reappearance_and_next_open() -> None:
    ratings = [
        CardRating("a", 0, 1, "retry", NOW - timedelta(minutes=5)),
        CardRating("a", 1, 3, None, None),
    ]
    items = build_queue(["a", "b"], ratings, now=NOW)
    assert items[2].status == "rated" and items[2].rating == 3
    assert open_index(items) == 1
    assert next_open_after(items, 1) is None
