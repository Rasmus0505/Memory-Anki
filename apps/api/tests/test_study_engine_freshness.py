"""近期答对过的题不再重出：只出答错过的、没做过的、很久没见的。"""

from __future__ import annotations

from memory_anki.modules.study_engine.quiz_codec import decode_settings, encode_settings
from memory_anki.modules.study_engine.quiz_freshness import SeenRecord, drop_recent_correct
from memory_anki.modules.study_engine.quiz_pool import (
    PalaceTree,
    PoolRequest,
    PoolSettings,
    QuestionRef,
    UnitRegion,
    build_pool,
)

ROOT = "root"
TREE = {1: PalaceTree(root_uid=ROOT, parents={"a": ROOT, "b": ROOT})}
UNIT_A = UnitRegion(palace_id=1, anchor_uid="a", node_uids=("a",))
UNIT_B = UnitRegion(palace_id=1, anchor_uid="b", node_uids=("b",))


def _q(qid: int, node: str) -> QuestionRef:
    return QuestionRef(id=qid, palace_id=1, kind="objective", own_nodes=frozenset({node}))


QUESTIONS = [_q(1, "a"), _q(2, "a"), _q(3, "a"), _q(4, "b"), _q(5, "b")]


def _pool(history: dict[int, SeenRecord], *, days: int = 3, pinned: frozenset[int] = frozenset()) -> list[int]:
    request = PoolRequest(
        palace_ids=[1],
        questions=QUESTIONS,
        units=[UNIT_A, UNIT_B],
        trees=TREE,
        settings=PoolSettings(skip_recent_days=days),
        history=history,
        pinned_ids=pinned,
    )
    return sorted(build_pool(request).question_ids)


def test_recently_correct_questions_are_skipped_wrong_and_unseen_stay() -> None:
    history = {
        1: SeenRecord(age_days=1, correct=True),  # 昨天答对 → 不出
        2: SeenRecord(age_days=1, correct=False),  # 昨天答错 → 出
        4: SeenRecord(age_days=2, correct=True),  # 前天答对 → 不出
        5: SeenRecord(age_days=3, correct=True),  # 3 天前 → 到期复习，出
    }
    assert _pool(history) == [2, 3, 5]


def test_unit_fully_recent_keeps_two_oldest_for_a_check() -> None:
    history = {
        1: SeenRecord(age_days=0, correct=True),
        2: SeenRecord(age_days=2, correct=True),
        3: SeenRecord(age_days=1, correct=True),
    }
    request_ids = _pool(history)
    # 单元 a 全是近期答对：留最久没见的 2 道（2、3）；单元 b 没做过，全出。
    assert request_ids == [2, 3, 4, 5]


def test_questions_answered_in_this_round_are_never_dropped() -> None:
    history = {1: SeenRecord(age_days=1, correct=True), 4: SeenRecord(age_days=1, correct=True)}
    assert _pool(history, pinned=frozenset({1})) == [1, 2, 3, 5]


def test_zero_days_turns_the_filter_off() -> None:
    history = {q.id: SeenRecord(age_days=0, correct=True) for q in QUESTIONS}
    assert _pool(history, days=0) == [1, 2, 3, 4, 5]


def test_skipped_ids_are_reported() -> None:
    kept, skipped = drop_recent_correct(
        QUESTIONS, history={4: SeenRecord(age_days=1, correct=True)}, days=3, units=[UNIT_B], trees=TREE
    )
    assert skipped == [4]
    assert [q.id for q in kept] == [1, 2, 3, 5]


def test_setting_round_trips_and_defaults_to_three_days() -> None:
    assert decode_settings({}).skip_recent_days == 3
    assert decode_settings({"skip_recent_days": 0}).skip_recent_days == 0
    assert decode_settings(encode_settings(PoolSettings(skip_recent_days=7))).skip_recent_days == 7
