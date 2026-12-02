"""刷题流新接口的冒烟测试：空库打开即建轮、事件幂等、非法事件拒绝、设置即时保存。"""

from __future__ import annotations

from memory_anki.modules.study.presentation import router as study_router


def test_quiz_flow_session_events_and_settings(make_client) -> None:
    client = make_client(study_router)
    opened = client.get("/api/v1/quiz-flow/session").json()
    rid = opened["round"]["round_id"]
    assert opened["progress"]["question_ids"] == []
    assert opened["map"]["subjects"] == []

    event = {"event_id": "e-1", "kind": "moved", "index": 0}
    first = client.post(f"/api/v1/quiz-flow/rounds/{rid}/events", json={"events": [event]}).json()
    again = client.post(f"/api/v1/quiz-flow/rounds/{rid}/events", json={"events": [event]}).json()
    assert first["applied"] == ["e-1"]
    assert again["applied"] == []

    bad = client.post(
        f"/api/v1/quiz-flow/rounds/{rid}/events",
        json={"events": [{"event_id": "x", "kind": "seeded"}]},
    )
    assert bad.status_code == 400

    saved = client.put(
        f"/api/v1/quiz-flow/rounds/{rid}/settings", json={"flow": {"wrong_first": True}}
    ).json()
    assert saved["settings"]["flow"]["wrong_first"] is True

    restarted = client.post("/api/v1/quiz-flow/rounds", json={}).json()
    assert restarted["round"]["round_id"] != rid
    history = client.get("/api/v1/quiz-flow/history").json()["items"]
    assert [item["round_id"] for item in history] == [rid]


def test_rating_rule_changes_resync_finished_units(make_client, monkeypatch) -> None:
    """改「严格评分」或打开「自动入排期」：已做完的单元立刻按新规则重评；其它设置不碰排期。"""
    from memory_anki.modules.study.application import quiz_flow_service

    calls: list[set[int]] = []

    def fake_auto_schedule(session, row, c, now, touched):
        calls.append(set(touched))
        return [{"unit_id": "u-1", "title": "单元", "rating": 1, "changed": True}]

    monkeypatch.setattr(quiz_flow_service, "_auto_schedule", fake_auto_schedule)
    client = make_client(study_router)
    rid = client.get("/api/v1/quiz-flow/session").json()["round"]["round_id"]
    put = lambda flow: client.put(  # noqa: E731
        f"/api/v1/quiz-flow/rounds/{rid}/settings", json={"flow": flow}
    ).json()

    assert put({"strict": True})["unit_ratings"] == []  # 自动入排期没开：不写排期
    assert calls == []
    turned_on = put({"auto_schedule": True})
    assert turned_on["unit_ratings"][0]["unit_id"] == "u-1"
    assert len(calls) == 1
    put({"wrong_first": True})
    assert len(calls) == 1
    put({"strict": False})
    assert len(calls) == 2
    put({"auto_schedule": False})
    assert len(calls) == 2


def test_quiz_settings_survive_new_rounds_and_new_databases(make_client, session_factory) -> None:
    """做题配置跟着人走：结算开新轮沿用；连上一轮都没有（新设备）也用最后一次的配置。
    本轮专属的章节勾选、手动评分不带进下一轮。"""
    from memory_anki.infrastructure.db._tables.study import StudyRound

    client = make_client(study_router)
    rid = client.get("/api/v1/quiz-flow/session").json()["round"]["round_id"]
    client.put(
        f"/api/v1/quiz-flow/rounds/{rid}/settings",
        json={
            "quiz": {"quiz_scope": "single_palace_random", "type_order": "objective_then_subjective"},
            "flow": {"wrong_first": True, "batch_unit_ids": ["u-1"]},
        },
    )
    next_round = client.post("/api/v1/quiz-flow/rounds", json={}).json()
    assert next_round["settings"]["quiz"]["quiz_scope"] == "single_palace_random"
    assert next_round["settings"]["quiz"]["type_order"] == "objective_then_subjective"
    assert next_round["settings"]["flow"]["wrong_first"] is True
    assert next_round["settings"]["flow"]["batch_unit_ids"] == []

    session = session_factory()
    try:
        session.query(StudyRound).delete()
        session.commit()
    finally:
        session.close()
    fresh = client.get("/api/v1/quiz-flow/session").json()
    assert fresh["settings"]["quiz"]["quiz_scope"] == "single_palace_random"
    assert fresh["settings"]["flow"]["wrong_first"] is True
