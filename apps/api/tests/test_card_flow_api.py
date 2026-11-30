"""随心刷卡新接口：空库可打开、概览可读、聚焦参数不报错；本轮小结的计数口径。"""

from __future__ import annotations

from memory_anki.modules.study.application.card_overview import round_summary
from memory_anki.modules.study.presentation import router as study_router


def test_card_flow_empty_db_session_overview_and_focus(make_client) -> None:
    client = make_client(study_router)
    opened = client.get("/api/v1/card-flow/session").json()
    assert opened["queue"] == []
    assert opened["focus"] is None

    focused = client.get("/api/v1/card-flow/session?palace_ids=1,2").json()
    assert focused["focus"]["palace_ids"] == [1, 2]
    assert focused["focus"]["outside_count"] == 0

    rid = opened["round"]["round_id"]
    early = client.post(f"/api/v1/card-flow/rounds/{rid}/early", json={"palace_ids": [1]}).json()
    assert early["added"] == 0

    overview = client.get("/api/v1/card-flow/overview?tz=Asia/Shanghai").json()
    assert overview["round"]["counts"]["units"] == 0
    assert "yesterday" in overview and "today" in overview


def _item(unit, occurrence, status, rating=None, kind="source", at=None):
    return {
        "unit_id": unit,
        "occurrence": occurrence,
        "kind": kind,
        "status": status,
        "rating": rating,
        "available_at": at,
    }


def test_round_summary_counts_waiting_and_cleared_palaces() -> None:
    units = {
        "a": {"palace_id": 1, "subject_name": "教育学", "is_new": True},
        "b": {"palace_id": 1, "subject_name": "教育学", "is_new": False},
        "c": {"palace_id": 2, "subject_name": "政治", "is_new": False},
    }
    queue = [
        _item("a", 0, "rated", 3),
        _item("b", 0, "rated", 1),
        _item("c", 0, "rated", 4),
        _item("b", 1, "waiting", kind="retry", at="2026-11-30T12:00:00+00:00"),
    ]
    summary = round_summary({"round": {"round_id": "r"}, "units": units, "queue": queue})
    counts = summary["counts"]
    assert counts["units"] == 3 and counts["new"] == 1 and counts["review"] == 2
    # b 的重练还没做：b 不算做完，宫殿 1 不算已清；宫殿 2 已清
    assert counts["done"] == 2
    assert counts["waiting"] == 1
    assert counts["cleared_palaces"] == 1
    assert counts["passed"] == 2 and counts["forgot"] == 1
    assert summary["next_waiting_at"] == "2026-11-30T12:00:00+00:00"
    assert {s["name"]: (s["done"], s["total"]) for s in summary["by_subject"]} == {
        "教育学": (1, 2),
        "政治": (1, 1),
    }


def test_badge_and_wrong_question_endpoints_read_the_new_round(make_client) -> None:
    client = make_client(study_router)
    rid = client.get("/api/v1/card-flow/session").json()["round"]["round_id"]
    badges = client.get(f"/api/v1/card-flow/rounds/{rid}/question-ratings").json()
    assert badges == {"round_id": rid, "question_node_ratings": {}, "question_pending_ids": []}
    unknown = client.get("/api/v1/card-flow/rounds/nope/question-ratings").json()
    assert unknown["question_node_ratings"] == {}
    wrong = client.get("/api/v1/quiz-flow/wrong-questions").json()
    assert wrong["wrong_question_ids"] == [] and wrong["workspace"] == "primary"
