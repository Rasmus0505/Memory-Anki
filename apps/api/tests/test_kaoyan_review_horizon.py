"""考研冲刺的复习收尾：12-18 收尾、12-11 起纯复习期间隔减半、12-10 后不再新学。"""

from __future__ import annotations

from datetime import date

from memory_anki.modules.study_engine.horizon import resolve_horizon


def _horizon(today: date):
    return resolve_horizon(
        exam_date="2026-12-20",
        sprint_mode=True,
        today=today,
        review_end="2026-12-18",
        intensive_from="2026-12-11",
    )


def test_review_end_earlier_than_exam_eve_wins():
    assert _horizon(date(2026, 12, 5)).last_due == date(2026, 12, 18)


def test_no_review_end_keeps_exam_eve():
    h = resolve_horizon(exam_date="2026-12-20", sprint_mode=True, today=date(2026, 12, 5))
    assert h.last_due == date(2026, 12, 19)


def test_intervals_unchanged_before_intensive_phase():
    assert _horizon(date(2026, 12, 5)).schedule(4, today=date(2026, 12, 5)) == date(2026, 12, 9)


def test_intensive_phase_halves_intervals_and_never_passes_review_end():
    h = _horizon(date(2026, 12, 11))
    assert h.schedule(4, today=date(2026, 12, 11)) == date(2026, 12, 13)
    assert h.schedule(1, today=date(2026, 12, 11)) == date(2026, 12, 12)
    for seed in ("a", "b", "c", "d"):
        assert h.schedule(30, today=date(2026, 12, 11), seed=seed) <= date(2026, 12, 18)


def test_exam_settings_keep_review_fields(db_session):
    from memory_anki.modules.settings.application.exam_settings import (
        get_exam_settings,
        save_exam_settings,
    )

    save_exam_settings(
        db_session,
        {
            "exam_date": "2026-12-20",
            "sprint_mode": True,
            "review_end_date": "2026-12-18",
            "intensive_from": "2026-12-11",
        },
    )
    save_exam_settings(db_session, {"exam_name": "考研"})  # 改别的字段不会冲掉收尾设置
    saved = get_exam_settings(db_session)
    assert saved["review_end_date"] == "2026-12-18"
    assert saved["intensive_from"] == "2026-12-11"
