"""刷题做题池：新引擎 vs 旧实现，随机设置组合逐条对拍。

真实数据只用了「跨宫殿随机 + 客观主观混排」一种组合；这里覆盖全部排序设置、
范围模式、AI 题开关，以及范围变化时的进度合并（停放、排除、恢复）。
"""

from __future__ import annotations

import random

import pytest

from memory_anki.modules.practice.domain.overlay_quiz import (
    merge_overlay_quiz,
    normalize_overlay_quiz,
    order_overlay_questions,
    overlay_quiz_scope_signature,
)
from memory_anki.modules.study_engine.quiz_pool import (
    PoolSettings,
    QuestionRef,
    order_questions,
)
from memory_anki.modules.study_engine.quiz_progress import Parked, QuizProgress, rescope

SCOPES = ["cross_palace_random", "single_palace_random"]
TYPE_ORDERS = ["interleave", "objective_then_subjective", "subjective_then_objective"]
NESTINGS = ["palace_then_type", "type_then_palace"]


def _random_questions(rng: random.Random, palaces: list[int]) -> list[QuestionRef]:
    questions = []
    used: set[int] = set()
    for _ in range(rng.randrange(0, 60)):
        qid = rng.randrange(1, 5000)
        if qid in used:
            continue
        used.add(qid)
        questions.append(
            QuestionRef(
                id=qid,
                palace_id=rng.choice(palaces),
                kind=rng.choice(["objective", "objective", "subjective"]),
            )
        )
    return questions


@pytest.mark.parametrize("seed", range(4))
def test_order_matches_old(seed: int) -> None:
    rng = random.Random(seed)
    for _ in range(400):
        palaces = rng.sample(range(1, 40), rng.randrange(1, 8))
        questions = _random_questions(rng, palaces)
        settings = PoolSettings(
            quiz_scope=rng.choice(SCOPES),
            type_order=rng.choice(TYPE_ORDERS),
            nesting=rng.choice(NESTINGS),
            seed=rng.randrange(0, 100),
        )
        new = [q.id for q in order_questions(questions, palaces, settings)]
        old = [
            int(card["id"])
            for card in order_overlay_questions(
                [{"id": q.id, "palace_id": q.palace_id, "kind": q.kind} for q in questions],
                palaces,
                quiz_scope=settings.quiz_scope,
                type_order=settings.type_order,
                nesting=settings.nesting,
                seed=settings.seed,
            )
        ]
        assert new == old


class _Pool:
    def __init__(self, question_ids: list[int], palace_ids: list[int]) -> None:
        self.question_ids = question_ids
        self.ordered_palace_ids = palace_ids


@pytest.mark.parametrize("seed", range(4))
def test_rescope_matches_old_merge(seed: int, monkeypatch: pytest.MonkeyPatch) -> None:
    # 旧合并规则只在「出题规则变了」时还适用；规则没变的稳定分支另有测试。
    monkeypatch.setattr('memory_anki.modules.study_engine.quiz_progress._same_rules', lambda *a: False)
    rng = random.Random(100 + seed)
    for _ in range(400):
        palaces = rng.sample(range(1, 20), rng.randrange(1, 5))
        settings = PoolSettings(quiz_scope=rng.choice(SCOPES), seed=rng.randrange(0, 5))
        universe = rng.sample(range(1, 200), 40)
        before = rng.sample(universe, rng.randrange(0, 30))
        completed = [q for q in before if rng.random() < 0.4]
        states = {
            q: {"resolved": True, "correct": rng.random() < 0.7}
            for q in before
            if rng.random() < 0.5
        }
        parked_ids = [q for q in universe if q not in before and rng.random() < 0.15]
        parked_done = [q for q in parked_ids if rng.random() < 0.6]
        excluded = [q for q in universe if rng.random() < 0.05]
        old_signature = (
            overlay_quiz_scope_signature(palaces, settings.quiz_scope)
            if rng.random() < 0.5
            else "stale"
        )
        raw_previous = {
            "scope_signature": old_signature,
            "quiz_scope": settings.quiz_scope,
            "seed": settings.seed if rng.random() < 0.8 else settings.seed + 1,
            "question_ids": before,
            "current_index": rng.randrange(0, max(1, len(before))),
            "completed_ids": completed,
            "states": {str(k): v for k, v in states.items()},
            "excluded_ids": excluded,
            "parked": {
                "question_ids": parked_ids,
                "completed_ids": parked_done,
                "states": {str(q): {"resolved": True} for q in parked_done},
            },
        }
        incoming = before[:] if rng.random() < 0.3 else rng.sample(universe, rng.randrange(0, 35))
        rng.shuffle(incoming)
        old = merge_overlay_quiz(
            raw_previous,
            question_ids=incoming,
            quiz_scope=settings.quiz_scope,
            seed=settings.seed,
            scope_signature=overlay_quiz_scope_signature(
                palaces,
                settings.quiz_scope,
                overlay_question_kinds=list(settings.kinds),
                overlay_type_order=settings.type_order,
                overlay_type_palace_nesting=settings.nesting,
                overlay_include_ai_questions=settings.include_ai,
            ),
            limit_reached=False,
            candidate_count=len(incoming),
        )
        normalized = normalize_overlay_quiz(raw_previous)
        previous = QuizProgress.normalized(
            scope_signature=normalized["scope_signature"],
            quiz_scope=normalized["quiz_scope"],
            seed=normalized["seed"],
            question_ids=normalized["question_ids"],
            current_index=normalized["current_index"],
            completed_ids=normalized["completed_ids"],
            states={int(k): v for k, v in normalized["states"].items()},
            excluded_ids=normalized["excluded_ids"],
            parked=Parked(
                question_ids=tuple(normalized["parked"]["question_ids"]),
                completed_ids=tuple(normalized["parked"]["completed_ids"]),
                states={int(k): v for k, v in normalized["parked"]["states"].items()},
            ),
        )
        new = rescope(previous, _Pool(incoming, palaces), settings)
        assert list(new.question_ids) == old["question_ids"]
        assert list(new.completed_ids) == old["completed_ids"]
        assert new.current_index == old["current_index"]
        assert {str(k): v for k, v in new.states.items()} == old["states"]
        assert list(new.parked.question_ids) == old["parked"]["question_ids"]
        assert list(new.parked.completed_ids) == old["parked"]["completed_ids"]


def test_rescope_keeps_order_and_place_when_pool_shrinks() -> None:
    settings = PoolSettings(quiz_scope="cross_palace_random", seed=1)
    first = rescope(QuizProgress.normalized(), _Pool([1, 2, 3, 4, 5], [7, 8]), settings)
    answered = QuizProgress.normalized(
        scope_signature=first.scope_signature,
        quiz_scope=first.quiz_scope,
        seed=first.seed,
        question_ids=list(first.question_ids),
        current_index=0,
        completed_ids=[1],
        states={1: {"resolved": True, "correct": True}},
    )
    # 第 1 题所在宫殿被移出池子、第 3 题也没了：当前位置不乱跳，剩下的题顺序不变。
    after = rescope(answered, _Pool([2, 3, 4, 5], [8]), settings)
    assert list(after.question_ids) == [2, 3, 4, 5]
    shrunk = rescope(answered, _Pool([1, 2, 4, 5], [7, 8]), settings)
    assert list(shrunk.question_ids) == [1, 2, 4, 5]
    assert shrunk.question_ids[shrunk.current_index] == 1


def test_rescope_appends_new_questions_without_reshuffling_open_ones() -> None:
    settings = PoolSettings(quiz_scope="cross_palace_random", seed=1)
    first = rescope(QuizProgress.normalized(), _Pool([5, 3, 9, 1, 7], [7, 8]), settings)
    grown = rescope(first, _Pool([5, 3, 11, 9, 1, 12, 7], [7, 8, 9]), settings)
    assert list(grown.question_ids) == [5, 3, 9, 1, 7, 11, 12]
