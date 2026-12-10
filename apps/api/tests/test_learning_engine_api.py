"""学习引擎接口冒烟：空库可用、接管开关受回放门槛保护、标错可撤销、刷题流带引擎信息。"""

from __future__ import annotations

from memory_anki.modules.learning_engine.presentation import router as engine_router
from memory_anki.modules.study.presentation import router as study_router


def test_engine_endpoints_on_empty_database(make_client) -> None:
    client = make_client(engine_router)
    settings = client.get("/api/v1/learning-engine/settings").json()
    assert settings["settings"]["mode"] == "shadow"
    assert settings["can_take_over"] is False

    refused = client.put("/api/v1/learning-engine/settings", json={"mode": "adaptive"})
    assert refused.status_code == 409
    saved = client.put("/api/v1/learning-engine/settings", json={"daily_budget_yuan": 3}).json()
    assert saved["settings"]["daily_budget_yuan"] == 3

    health = client.get("/api/v1/learning-engine/health").json()
    assert health["mode"] == "shadow" and health["graph"]["points"] == 0
    growth = client.get("/api/v1/learning-engine/growth?days=7").json()
    assert len(growth["days"]) == 7 and growth["totals"]["answers"] == 0

    replay = client.post("/api/v1/learning-engine/replay", json={}).json()
    assert replay["passed"] is False and set(replay["gates"]) == {"log_loss", "calibration", "skip", "capture"}

    assert client.post("/api/v1/learning-engine/questions/42/flag", json={"reason": "答案有误"}).json()["flagged"]
    assert client.delete("/api/v1/learning-engine/questions/42/flag").json()["flagged"] is False

    bad_job = client.post("/api/v1/learning-engine/jobs", json={"kind": "nope", "palace_id": 1})
    assert bad_job.status_code == 400
    assert client.get("/api/v1/learning-engine/jobs").json()["jobs"] == []


def test_quiz_flow_carries_engine_payload(make_client) -> None:
    client = make_client(study_router)
    opened = client.get("/api/v1/quiz-flow/session").json()
    assert opened["engine"]["mode"] == "shadow"
    assert opened["engine"]["tags"] == {}
    assert {"total", "done", "reached"} <= set(opened["engine"]["goal"])
