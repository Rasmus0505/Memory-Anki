from __future__ import annotations

from datetime import UTC, datetime, timedelta

from memory_anki.modules.study_engine.adaptive import genes, metrics
from memory_anki.modules.study_engine.adaptive.fold import EngineState, apply_attempt, fold
from memory_anki.modules.study_engine.adaptive.grading import AGAIN, EASY, GOOD, HARD, grade
from memory_anki.modules.study_engine.adaptive.graph_check import check
from memory_anki.modules.study_engine.adaptive.memory import PointMemory, explicit_review, implicit_credit
from memory_anki.modules.study_engine.adaptive.model import (
    CONFUSABLE,
    PREREQ_HARD,
    PREREQ_SOFT,
    Attempt,
    Edge,
    Graph,
    PointInfo,
    QuestionInfo,
    normalize_coverage,
)
from memory_anki.modules.study_engine.adaptive.replay import run
from memory_anki.modules.study_engine.adaptive.ripple import ripple_credits
from memory_anki.modules.study_engine.adaptive.selector import Selector

T0 = datetime(2026, 11, 1, 10, tzinfo=UTC)


def _graph(*edges: Edge, points: str = "abcde") -> Graph:
    return Graph([PointInfo(p, 1, f"u{p}", p) for p in points], edges)


def _q(qid: int, *weights: tuple[str, float], ladder: int | None = None, distractors=None) -> QuestionInfo:
    return QuestionInfo(
        id=qid, palace_id=1, coverage=normalize_coverage(weights), ladder=ladder, distractors=distractors or {}
    )


def _a(qid: int, at: datetime, correct: bool | None, **kw) -> Attempt:
    return Attempt(event_id=f"e{qid}-{at.isoformat()}", question_id=qid, at=at, correct=correct, **kw)


def test_grade_maps_signals_to_ratings():
    q = dict(subjective=False, baseline_ms=10_000)
    assert grade(_a(1, T0, False), previous_correct=None, **q).rating == AGAIN
    assert grade(_a(1, T0, True, honest="guess"), previous_correct=None, **q).evidence == "guess"
    assert grade(_a(1, T0, None, honest="unknown"), previous_correct=None, **q).evidence == "unknown"
    assert grade(_a(1, T0, True, duration_ms=20_000), previous_correct=None, **q).rating == HARD
    assert grade(_a(1, T0, True, duration_ms=4_000), previous_correct=True, **q).rating == EASY
    assert grade(_a(1, T0, True, duration_ms=9_000), previous_correct=None, **q).rating == GOOD
    assert grade(_a(1, T0, True, duration_ms=9_000, changes=1), previous_correct=None, **q).rating == HARD
    assert grade(_a(1, T0, False, duration_ms=3_000), previous_correct=None, **q).confident_error
    # 离开超过 45 秒：不算慢
    assert grade(_a(1, T0, True, duration_ms=300_000), previous_correct=None, **q).evidence == "untimed"


def test_implicit_credit_is_partial_and_skips_fresh_points():
    m = explicit_review(PointMemory(), GOOD, T0)
    fresh, given = implicit_credit(m, 0.5, T0 + timedelta(hours=1))
    assert not given and fresh == m
    later = T0 + timedelta(days=30)
    half, given = implicit_credit(m, 0.5, later)
    full = explicit_review(m, GOOD, later)
    assert given
    assert m.card.stability < half.card.stability < full.card.stability
    assert implicit_credit(PointMemory(), 1.0, later) == (PointMemory(), False)


def test_ripple_prefers_coverage_and_decays_along_prereqs():
    g = _graph(Edge("b", "a", PREREQ_HARD), Edge("c", "b", PREREQ_HARD), Edge("d", "a", CONFUSABLE))
    credits = {c.point_id: c for c in ripple_credits(_q(1, ("a", 0.7), ("e", 0.3)), g)}
    assert credits["e"].channel == "cover"
    assert credits["b"].weight == 0.3 and credits["b"].channel == "prereq"
    assert abs(credits["c"].weight - 0.045) < 1e-9
    assert "d" not in credits  # 易混不传信用
    assert "a" not in credits  # 主考点走显式复习


def test_soft_prereq_weighs_half():
    g = _graph(Edge("b", "a", PREREQ_SOFT))
    assert ripple_credits(_q(1, ("a", 1.0)), g)[0].weight == 0.15


def test_genes_trigger_decay_and_cure():
    gene = genes.trigger(genes.Gene("confusion", "a"), T0, confident=False)
    assert gene.active
    cured = False
    for i in range(6):
        gene, now_cured = genes.avoid(gene, T0 + timedelta(days=i + 1), f"2026-11-{i + 2:02d}")
        cured = cured or now_cured
    assert cured and not gene.active and gene.cured_at is not None


def test_fold_produces_moments_ripple_retests_and_retirement():
    g = _graph(Edge("b", "a", PREREQ_HARD))
    qs = {1: _q(1, ("b", 1.0)), 2: _q(2, ("a", 1.0)), 3: _q(3, ("a", 0.5), ("c", 0.5), distractors={"B": "confusion"})}
    attempts = [
        _a(1, T0, True, duration_ms=8_000),
        _a(2, T0 + timedelta(minutes=1), True, duration_ms=8_000),
        _a(2, T0 + timedelta(days=21), True, duration_ms=8_000),  # b 已 21 天没碰：吃到前置涟漪
        _a(3, T0 + timedelta(days=22), False, chosen=("B",), duration_ms=8_000),
    ]
    state, moments = fold(attempts, qs, g)
    assert moments[0].unlocked == ["b"]
    assert any(m["point_id"] == "b" and m["channel"] == "prereq" for m in moments[2].ripple)
    wrong = moments[3]
    assert wrong.diagnosis and wrong.diagnosis["error_type"] == "confusion"
    assert {s["point_id"] for s in wrong.diagnosis["suspects"]} == {"a", "c"}
    assert state.retests and state.retests[-1].stage == 1
    assert any(gene.error_type == "confusion" for gene in state.genes.values())


def test_three_fast_correct_in_a_row_retires_question():
    g = _graph()
    qs = {1: _q(1, ("a", 1.0))}
    state = EngineState()
    retired = []
    for i in range(4):
        m = apply_attempt(state, _a(1, T0 + timedelta(days=3 * i), True, duration_ms=6_000), qs[1], g)
        retired.append(m.retired)
    assert state.questions[1].retired and retired.count(True) == 1


def test_guess_does_not_ripple_and_schedules_check():
    g = _graph(Edge("b", "a", PREREQ_HARD))
    qs = {1: _q(1, ("b", 1.0)), 2: _q(2, ("a", 1.0))}
    state, _ = fold([_a(1, T0, True)], qs, g)
    m = apply_attempt(state, _a(2, T0 + timedelta(days=30), True, honest="guess"), qs[2], g)
    assert m.ripple == [] and m.rating == AGAIN
    assert state.retests[-1].reason == "guess"


def test_selector_tags_retest_and_blocks_new_point_without_prereqs():
    g = _graph(Edge("b", "a", PREREQ_HARD))
    qs = {1: _q(1, ("c", 1.0)), 2: _q(2, ("c", 1.0)), 3: _q(3, ("a", 1.0)), 4: _q(4, ("b", 1.0))}
    state, _ = fold([_a(1, T0, False, duration_ms=9_000)], qs, g)
    plan = Selector(state, g, now=T0 + timedelta(minutes=5)).plan(qs.values())
    by_id = {p.question_id: p for p in plan.picks}
    assert by_id[2].tag == "retest" and plan.picks[0].question_id == 2
    assert 3 not in by_id  # a 的硬前置 b 还没学：不进外缘
    assert by_id[4].tag == "new"


def test_graph_check_cycles_transitive_dangling():
    edges = [
        Edge("a", "b", PREREQ_HARD),
        Edge("b", "c", PREREQ_HARD),
        Edge("a", "c", PREREQ_HARD),  # 可推出
        Edge("c", "a", PREREQ_HARD),  # 成环 → 先降级，仍成环 → 删
        Edge("a", "zz", PREREQ_HARD),  # 悬空
        Edge("d", "c", CONFUSABLE),
        Edge("c", "d", CONFUSABLE),  # 对称重复
    ]
    report = check("abcd", edges)
    reasons = {(e.src, e.dst): r for e, r in report.dropped}
    assert reasons[("a", "c")] == "transitive"
    assert reasons[("c", "a")] == "cycle"
    assert reasons[("a", "zz")] == "dangling"
    assert sum(1 for e in report.accepted if e.kind == CONFUSABLE) == 1


def test_metrics_auc_and_calibration():
    pairs = [(0.9, True), (0.8, True), (0.3, False), (0.2, False)]
    assert metrics.auc(pairs) == 1.0
    assert metrics.calibration_error([(0.8, True)] * 8 + [(0.8, False)] * 2) < 1e-9


def test_replay_reports_all_four_gates():
    g = _graph()
    qs = {i: _q(i, ("abcde"[i % 5], 1.0)) for i in range(10)}
    attempts = [_a(i % 10, T0 + timedelta(days=i), i % 4 != 0, duration_ms=8_000) for i in range(60)]
    report = run(attempts, qs, g)
    assert set(report.gates) == {"log_loss", "calibration", "skip", "capture"}
    assert report.attempts == 60
