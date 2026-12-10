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


def test_today_weekly_and_coach_on_empty_database(make_client) -> None:
    client = make_client(engine_router)
    today = client.get("/api/v1/learning-engine/today").json()
    assert today["answers"] == 0 and today["lines"] == [] and today["coach"]
    weekly = client.get("/api/v1/learning-engine/weekly").json()
    assert weekly["answers"] == 0 and weekly["notes"] == [] and weekly["week"].count("-W") == 1
    growth = client.get("/api/v1/learning-engine/growth?days=7").json()
    assert growth["coach"] == []


def test_science_palace_and_relation_editing(make_client, session_factory) -> None:
    client = make_client(engine_router)
    assert client.get("/api/v1/learning-engine/science").json()["palace_id"] is None
    made = client.post("/api/v1/learning-engine/science").json()
    assert made["palace_id"] and made["questions"] == 32 and made["cards"] == 16
    # 再点一次不会重复建
    assert client.post("/api/v1/learning-engine/science").json()["palace_id"] == made["palace_id"]

    graph = client.get(f"/api/v1/learning-engine/palaces/{made['palace_id']}/graph").json()
    assert len(graph["points"]) == 16
    assert {p["status"] for p in graph["points"]} == {"fog"}
    a, b, c = (p["id"] for p in graph["points"][:3])

    edge = client.post("/api/v1/learning-engine/edges", json={"src": a, "dst": b, "kind": "confusable", "reason": "名字像"}).json()
    assert edge["source"] == "user" and edge["reason"] == "名字像"
    changed = client.patch(f"/api/v1/learning-engine/edges/{edge['id']}", json={"kind": "prereq_hard"}).json()
    assert changed["kind"] == "prereq_hard"
    # b → a 会和 a → b 绕成圈
    loop = client.post("/api/v1/learning-engine/edges", json={"src": changed["dst"], "dst": changed["src"], "kind": "prereq_soft"})
    assert loop.status_code == 400
    assert client.post("/api/v1/learning-engine/edges", json={"src": a, "dst": "nope", "kind": "causal"}).status_code == 400
    client.post("/api/v1/learning-engine/edges", json={"src": b, "dst": c, "kind": "causal", "reason": ""})
    kinds = {e["kind"] for e in client.get(f"/api/v1/learning-engine/palaces/{made['palace_id']}/graph").json()["edges"]}
    assert kinds == {"prereq_hard", "causal"}
    assert client.delete(f"/api/v1/learning-engine/edges/{changed['id']}").json()["deleted"]
    left = client.get(f"/api/v1/learning-engine/palaces/{made['palace_id']}/graph").json()["edges"]
    assert [e["kind"] for e in left] == ["causal"]

    # 关掉「科普卡进刷题流」：这些题像标错的题一样不再出
    client.put("/api/v1/learning-engine/settings", json={"science_cards": False})
    from memory_anki.modules.learning_engine.public.queries import flagged_ids

    with session_factory() as session:
        assert len(flagged_ids(session)) == 32


def test_science_cards_match_frontend() -> None:
    import re
    from pathlib import Path

    from memory_anki.modules.learning_engine.application.science_cards import CARDS

    web = Path(__file__).resolve().parents[2] / "web/src/modules/learning-engine/model/science.ts"
    ids = re.findall(r"^    id: '([^']+)'", web.read_text(encoding="utf-8"), re.M)
    assert ids == [c["id"] for c in CARDS]
