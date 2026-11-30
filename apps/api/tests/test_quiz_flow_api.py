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
