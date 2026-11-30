"""API tests for backend-authoritative freestyle round plans."""

from __future__ import annotations

import json
from datetime import datetime, timedelta

from memory_anki.core.time import local_day, utc_now_naive
from memory_anki.infrastructure.db._tables.misc import FreestyleRoundState
from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState
from memory_anki.infrastructure.db.deps import session_dep
from memory_anki.modules.practice.presentation import router as freestyle_router


def _cards(*ids: str) -> list[dict]:
    return [
        {
            "id": card_id,
            "type": "quiz_question" if card_id.startswith("quiz") else "mindmap_branch",
            "label": card_id,
            "palace_id": 1,
            "palace_title": "Palace",
        }
        for card_id in ids
    ]


def _client(make_client):
    freestyle_router.session_dep = session_dep
    return make_client(freestyle_router)


def _create(
    client,
    *,
    operation_id: str,
    cards: list[dict],
    round_id: str = "",
    scope_key: str = "scope-a",
    config: dict | None = None,
):
    response = client.post(
        "/api/v1/freestyle/rounds/active",
        json={
            "operation_id": operation_id,
            "scope_key": scope_key,
            "config": config or {"queue_length": 20},
            "cards": cards,
            "round_id": round_id,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_manual_reorder_conflict_retry_persists_latest_order_and_is_idempotent(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="create-order", cards=_cards("a", "b", "c"))
    url = f"/api/v1/freestyle/rounds/{created['round_id']}/actions"
    first_body = {"operation_id": "order-1", "expected_version": created["version"],
                  "action": "reorder", "order_ids": ["c", "a", "b"]}
    first = client.post(url, json=first_body)
    assert first.status_code == 200, first.text
    assert first.json()["plan"]["presented_ids"] == ["c", "a", "b"]
    assert first.json()["current_card_id"] == "a"
    second_body = {"operation_id": "order-2", "expected_version": created["version"],
                   "action": "reorder", "order_ids": ["b", "c", "a"]}
    conflict = client.post(url, json=second_body).json()
    assert conflict["conflict"] is True
    assert conflict["plan"]["presented_ids"] == ["c", "a", "b"]
    second_body["expected_version"] = conflict["version"]
    second = client.post(url, json=second_body).json()
    assert second["conflict"] is False
    assert second["plan"]["presented_ids"] == ["b", "c", "a"]
    replay = client.post(url, json=first_body).json()
    assert replay["duplicate"] is True
    assert replay["plan"]["presented_ids"] == ["b", "c", "a"]
    fetched = client.get(f"/api/v1/freestyle/rounds/{created['round_id']}").json()
    assert fetched["plan"]["presented_ids"] == ["b", "c", "a"]
    hydrated = _create(client, operation_id="hydrate-order", cards=_cards("a", "b", "c"))
    assert hydrated["plan"]["presented_ids"] == ["b", "c", "a"]
    assert hydrated["plan"]["completed_ids"] == []
    assert hydrated["plan"]["encounters"] == {}


def test_restore_after_exclude_conflict_survives_round_hydration(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="create-restore", cards=_cards("a", "b", "c"))
    url = f"/api/v1/freestyle/rounds/{created['round_id']}/actions"
    excluded = client.post(url, json={"operation_id": "exclude-b", "expected_version": created["version"],
                                      "action": "exclude", "card_id": "b"}).json()
    restore_body = {"operation_id": "restore-b", "expected_version": created["version"],
                    "action": "restore", "card_id": "b"}
    conflict = client.post(url, json=restore_body).json()
    assert conflict["conflict"] is True
    assert conflict["plan"]["excluded_ids"] == ["b"]
    restore_body["expected_version"] = excluded["version"]
    restored = client.post(url, json=restore_body).json()
    assert restored["conflict"] is False
    assert restored["plan"]["excluded_ids"] == []
    assert restored["plan"]["completed_ids"] == []
    assert restored["current_card_id"] == "a"
    assert client.post(url, json=restore_body).json()["duplicate"] is True
    hydrated = _create(client, operation_id="hydrate-restore", cards=_cards("a", "b", "c"))
    assert hydrated["plan"]["excluded_ids"] == []
    assert hydrated["plan"]["presented_ids"] == ["a", "b", "c"]
    assert hydrated["plan"]["encounters"] == {}


def test_reorder_rejects_oversized_payload(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="create-limit", cards=_cards("a", "b"))
    response = client.post(f"/api/v1/freestyle/rounds/{created['round_id']}/actions", json={
        "operation_id": "oversized-order", "expected_version": created["version"],
        "action": "reorder", "order_ids": ["a"] * 2001,
    })
    assert response.status_code == 422
    assert client.get(f"/api/v1/freestyle/rounds/{created['round_id']}").json()["version"] == created["version"]


def test_active_round_reorders_unstarted_when_palace_order_changes(make_client):
    client = _client(make_client)
    sequential = {
        "training_mode": "memory_palace",
        "streams": {
            "memory_palace": {
                "palace_order": "finish_palace_then_next",
                "unit_order": "structured",
                "due_policy": "due_only",
            }
        },
    }
    interleaved = {
        "training_mode": "memory_palace",
        "streams": {
            "memory_palace": {
                "palace_order": "interleave_palaces",
                "unit_order": "random",
                "due_policy": "due_only",
            }
        },
    }
    created = _create(
        client,
        operation_id="op-seq",
        cards=_cards("a1", "a2", "b1", "b2"),
        config=sequential,
    )
    assert created["plan"]["presented_ids"] == ["a1", "a2", "b1", "b2"]

    same_settings = _create(
        client,
        operation_id="op-same",
        cards=_cards("b2", "b1", "a2", "a1"),
        config=sequential,
    )
    assert same_settings["plan"]["presented_ids"] == ["a1", "a2", "b1", "b2"]

    changed = _create(
        client,
        operation_id="op-interleave",
        cards=_cards("a1", "b1", "a2", "b2"),
        config=interleaved,
    )
    assert changed["plan"]["presented_ids"] == ["a1", "b1", "a2", "b2"]


def test_create_and_get_active_round(make_client):
    client = _client(make_client)
    cards = _cards("a", "b", "c")
    created = _create(client, operation_id="op-create", cards=cards, round_id="round-keep")
    assert created["round_id"] == "round-keep"
    assert created["scope_key"] == "scope-a"
    assert created["status"] == "active"
    assert created["version"] == 1
    assert created["plan_version"] == 1
    assert created["conflict"] is False
    assert created["duplicate"] is False
    assert created["current_card_id"] == "a"
    assert created["plan"]["presented_ids"] == ["a", "b", "c"]
    assert created["last_operation_id"] == "op-create"

    again = _create(client, operation_id="op-create-2", cards=cards, round_id="round-other")
    assert again["round_id"] == "round-keep"
    assert again["duplicate"] is False

    fetched = client.get("/api/v1/freestyle/rounds/round-keep")
    assert fetched.status_code == 200, fetched.text
    payload = fetched.json()
    assert payload["round_id"] == "round-keep"
    assert payload["current_card_id"] == "a"
    assert payload["plan"]["current_card_id"] == "a"


def test_version_conflict_returns_latest_and_does_not_overwrite(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="op-create", cards=_cards("a", "b", "c"))
    round_id = created["round_id"]

    moved = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-cursor-b",
            "expected_version": created["version"],
            "action": "set_cursor",
            "card_id": "b",
        },
    )
    assert moved.status_code == 200, moved.text
    latest = moved.json()
    assert latest["current_card_id"] == "b"
    assert latest["version"] == created["version"] + 1
    assert latest["conflict"] is False

    stale = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-cursor-c",
            "expected_version": created["version"],
            "action": "set_cursor",
            "card_id": "c",
        },
    )
    assert stale.status_code == 200, stale.text
    conflicted = stale.json()
    assert conflicted["conflict"] is True
    assert conflicted["duplicate"] is False
    assert conflicted["version"] == latest["version"]
    assert conflicted["current_card_id"] == "b"
    assert conflicted["plan"]["current_card_id"] == "b"

    fetched = client.get(f"/api/v1/freestyle/rounds/{round_id}")
    assert fetched.json()["current_card_id"] == "b"


def test_operation_id_is_idempotent(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="op-create", cards=_cards("a", "b", "c"))
    round_id = created["round_id"]
    body = {
        "operation_id": "op-skip-once",
        "expected_version": created["version"],
        "action": "set_cursor",
        "card_id": "c",
    }
    first = client.post(f"/api/v1/freestyle/rounds/{round_id}/actions", json=body)
    assert first.status_code == 200, first.text
    second = client.post(f"/api/v1/freestyle/rounds/{round_id}/actions", json=body)
    assert second.status_code == 200, second.text
    assert first.json()["version"] == second.json()["version"]
    assert second.json()["duplicate"] is True
    assert second.json()["conflict"] is False
    assert second.json()["current_card_id"] == "c"


def test_operation_receipt_survives_a_later_action(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="op-create", cards=_cards("a", "b", "c"))
    round_id = created["round_id"]
    first_body = {
        "operation_id": "op-cursor-b",
        "expected_version": created["version"],
        "action": "set_cursor",
        "card_id": "b",
    }
    first = client.post(f"/api/v1/freestyle/rounds/{round_id}/actions", json=first_body)
    assert first.status_code == 200, first.text
    second = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-cursor-c",
            "expected_version": first.json()["version"],
            "action": "set_cursor",
            "card_id": "c",
        },
    )
    assert second.status_code == 200, second.text
    replay = client.post(f"/api/v1/freestyle/rounds/{round_id}/actions", json=first_body)
    assert replay.status_code == 200, replay.text
    assert replay.json()["duplicate"] is True
    assert replay.json()["current_card_id"] == "c"


def test_start_new_round_completes_previous(make_client):
    client = _client(make_client)
    first = _create(client, operation_id="op-first", cards=_cards("a", "b"), round_id="round-old")
    started = client.post(
        "/api/v1/freestyle/rounds/start",
        json={
            "operation_id": "op-start",
            "scope_key": "scope-a",
            "config": {"queue_length": 10},
            "cards": _cards("x", "y"),
            "round_id": "round-new",
        },
    )
    assert started.status_code == 200, started.text
    payload = started.json()
    assert payload["round_id"] == "round-new"
    assert payload["status"] == "active"
    assert payload["current_card_id"] == "x"
    assert payload["duplicate"] is False

    previous = client.get(f"/api/v1/freestyle/rounds/{first['round_id']}")
    assert previous.status_code == 200, previous.text
    assert previous.json()["status"] == "completed"
    assert previous.json()["round_id"] == "round-old"
    assert payload["round_id"] != first["round_id"]


def test_started_round_carries_summary_of_unfinished_cards(make_client):
    client = _client(make_client)
    started = client.post(
        "/api/v1/freestyle/rounds/start",
        json={
            "operation_id": "op-summary",
            "scope_key": "scope-summary",
            "config": {"queue_length": 10},
            "cards": _cards("x", "y"),
            "round_id": "round-summary",
        },
    )
    assert started.status_code == 200, started.text
    summary = started.json()["summary"]
    assert summary["skipped_count"] == 0
    assert summary["new_count"] + summary["review_count"] == 2
    assert [item["card_id"] for item in summary["order"]] == ["x", "y"]


def test_active_round_freezes_when_fully_handled_with_leftover_due(make_client):
    """Silent get_or_create must keep settlement; leftover due must not mint/append."""
    client = _client(make_client)
    created = _create(client, operation_id="op-first", cards=_cards("a"), round_id="round-done")
    completed = client.post(
        f"/api/v1/freestyle/rounds/{created['round_id']}/actions",
        json={
            "operation_id": "op-complete-a",
            "expected_version": created["version"],
            "action": "complete",
            "card_id": "a",
        },
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["plan"]["completed_ids"] == ["a"]

    frozen = _create(
        client,
        operation_id="op-leftover-due",
        cards=_cards("a", "b"),
        round_id="round-should-ignore",
    )
    assert frozen["round_id"] == created["round_id"]
    assert frozen["status"] == "active"
    assert frozen["plan"]["completed_ids"] == ["a"]
    assert frozen["plan"]["presented_ids"] == ["a"]
    assert "b" not in frozen["plan"]["presented_ids"]

    started = client.post(
        "/api/v1/freestyle/rounds/start",
        json={
            "operation_id": "op-start-next",
            "scope_key": "scope-a",
            "config": {"queue_length": 20},
            "cards": _cards("b"),
            "round_id": "round-next",
        },
    )
    assert started.status_code == 200, started.text
    payload = started.json()
    assert payload["round_id"] == "round-next"
    assert payload["current_card_id"] == "b"
    previous = client.get(f"/api/v1/freestyle/rounds/{created['round_id']}")
    assert previous.json()["status"] == "completed"


def test_active_round_adopts_workspace_round_across_scope_key(make_client):
    client = _client(make_client)
    created = _create(
        client,
        operation_id="op-create",
        cards=_cards("a", "b", "c"),
        round_id="round-keep",
        scope_key="scope-a",
    )
    round_id = created["round_id"]
    completed = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-complete-a",
            "expected_version": created["version"],
            "action": "complete",
            "card_id": "a",
        },
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["plan"]["completed_ids"] == ["a"]
    assert completed.json()["status"] == "active"

    adopted = _create(
        client,
        operation_id="op-adopt-scope-b",
        cards=_cards("b", "c", "d"),
        scope_key="scope-b",
        round_id="round-other",
    )
    assert adopted["round_id"] == round_id
    assert adopted["scope_key"] == "scope-b"
    assert adopted["status"] == "active"
    assert adopted["plan"]["completed_ids"] == ["a"]
    assert adopted["plan"]["presented_ids"] == ["a", "b", "c", "d"]
    fetched = client.get(f"/api/v1/freestyle/rounds/{round_id}")
    assert fetched.status_code == 200, fetched.text
    payload = fetched.json()
    assert payload["round_id"] == "round-keep"
    assert payload["scope_key"] == "scope-b"
    assert payload["status"] == "active"
    assert payload["plan"]["completed_ids"] == ["a"]


def test_uncomplete_action_clears_completed_ids(make_client):
    client = _client(make_client)
    created = _create(
        client,
        operation_id="op-create-uncomplete",
        cards=_cards("a", "b"),
        round_id="round-uncomplete",
    )
    round_id = created["round_id"]
    completed = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-complete-a",
            "expected_version": created["version"],
            "action": "complete",
            "card_id": "a",
        },
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["plan"]["completed_ids"] == ["a"]

    undone = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-uncomplete-a",
            "expected_version": completed.json()["version"],
            "action": "uncomplete",
            "card_id": "a",
        },
    )
    assert undone.status_code == 200, undone.text
    assert undone.json()["plan"]["completed_ids"] == []


def test_rating_then_leave_publishes_the_retry_at_the_cursor(make_client):
    client = _client(make_client)
    created = _create(
        client,
        operation_id="op-create",
        cards=_cards("a", "quiz-1", "b", "c", "d"),
        round_id="round-rate",
    )
    round_id = created["round_id"]
    rated = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/ratings",
        json={
            "operation_id": "op-rate-fail",
            "expected_version": created["version"],
            "card_id": "a",
            "occurrence_id": "",
            "encounter_id": "enc-1",
            "rating": 1,
            "study_session_id": "",
            "unit_id": "",
            "unit_revision": 0,
        },
    )
    assert rated.status_code == 200, rated.text
    rated_payload = rated.json()
    assert "round" in rated_payload
    plan = rated_payload["round"]["plan"]
    assert plan["occurrences"]
    occ_id = plan["occurrences"][0]["occurrence_id"]
    assert plan["occurrences"][0]["status"] == "inserted"
    assert plan["presented_ids"] == ["a", occ_id, "quiz-1", "b", "c", "d"]
    assert plan["presented_ids"].index(occ_id) == 1
    assert plan["current_card_id"] == "a"

    left = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-leave-a",
            "expected_version": rated_payload["round"]["version"],
            "action": "leave_card",
            "card_id": "a",
        },
    )
    assert left.status_code == 200, left.text
    after = left.json()
    assert after["plan"]["occurrences"][0]["occurrence_id"] == occ_id
    assert after["plan"]["occurrences"][0]["status"] == "inserted"
    assert after["plan"]["presented_ids"] == ["a", occ_id, "quiz-1", "b", "c", "d"]
    assert after["plan"]["current_card_id"] == "a"


def test_stale_rating_overwrites_instead_of_conflict(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="op-create", cards=_cards("a", "b", "c"))
    round_id = created["round_id"]
    first = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/ratings",
        json={
            "operation_id": "op-rate-first",
            "expected_version": created["version"],
            "card_id": "a",
            "occurrence_id": "",
            "encounter_id": "enc-1",
            "rating": 1,
            "study_session_id": "",
            "unit_id": "",
            "unit_revision": 0,
        },
    )
    assert first.status_code == 200, first.text
    first_round = first.json()["round"]
    stale = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/ratings",
        json={
            "operation_id": "op-rate-latest",
            "expected_version": created["version"],
            "card_id": "a",
            "occurrence_id": "",
            "encounter_id": "enc-1",
            "rating": 3,
            "study_session_id": "",
            "unit_id": "",
            "unit_revision": 0,
        },
    )
    assert stale.status_code == 200, stale.text
    payload = stale.json()
    assert payload["round"]["conflict"] is False
    assert payload["round"]["version"] > first_round["version"]
    assert payload["round"]["plan"]["encounters"]["a"]["status"] == "passed"


def test_get_restores_same_current_card(make_client):
    client = _client(make_client)
    created = _create(client, operation_id="op-create", cards=_cards("a", "b", "c"))
    round_id = created["round_id"]
    moved = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/actions",
        json={
            "operation_id": "op-cursor-c",
            "expected_version": created["version"],
            "action": "set_cursor",
            "card_id": "c",
        },
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["current_card_id"] == "c"

    fetched = client.get(f"/api/v1/freestyle/rounds/{round_id}")
    assert fetched.status_code == 200, fetched.text
    payload = fetched.json()
    assert payload["current_card_id"] == "c"
    assert payload["plan"]["current_card_id"] == "c"
    assert payload["plan"]["current_index"] == 2
    assert payload["version"] == moved.json()["version"]


def _review_state(palace_id: int, unit_id: str, *, active: bool = True) -> ReviewUnitState:
    return ReviewUnitState(
        id=unit_id,
        palace_id=palace_id,
        anchor_uid=unit_id,
        unit_kind="mark",
        node_uids_json="[]",
        membership_hash=f"membership-{unit_id}",
        content_hash=f"content-{unit_id}",
        revision=1,
        stage_index=0,
        has_passed=False,
        due_date=local_day(),
        active=active,
    )


def _unit_card(card_id: str, unit_id: str, palace_id: int) -> dict:
    return {
        "id": card_id,
        "type": "mindmap_branch",
        "unit_id": unit_id,
        "unit_revision": 1,
        "palace_id": palace_id,
        "palace_title": "Palace",
        "label": card_id,
    }


def test_get_or_create_drops_vanished_unstarted_and_keeps_live_quiz(
    session_factory, make_client
):
    session = session_factory()
    palace = Palace(title="Live palace", editor_doc="{}", archived=False)
    session.add(palace)
    session.flush()
    session.add(_review_state(palace.id, "live-unit"))
    session.add(_review_state(palace.id, "inactive-unit", active=False))
    session.commit()
    palace_id = palace.id
    session.close()

    client = _client(make_client)
    ghost = _unit_card("review_unit:ghost:r1", "ghost-unit", palace_id)
    inactive = _unit_card("review_unit:inactive:r1", "inactive-unit", palace_id)
    live = _unit_card("review_unit:live-unit:r1", "live-unit", palace_id)
    quiz = {
        "id": "quiz-keep",
        "type": "quiz_question",
        "label": "quiz",
        "palace_id": palace_id,
        "palace_title": "Palace",
    }
    created = _create(
        client,
        operation_id="op-ghost-create",
        cards=[ghost, inactive, live, quiz],
        round_id="round-ghost-drop",
    )
    assert created["current_card_id"] == "review_unit:ghost:r1"

    again = _create(
        client,
        operation_id="op-ghost-drop",
        cards=[live, quiz],
        round_id="round-ignored",
    )
    assert again["round_id"] == "round-ghost-drop"
    original_ids = [item["card_id"] for item in again["plan"]["original_cards"]]
    assert original_ids == ["review_unit:live-unit:r1", "quiz-keep"]
    assert again["current_card_id"] == "review_unit:live-unit:r1"
    assert "review_unit:ghost:r1" not in again["plan"]["presented_ids"]
    assert "review_unit:inactive:r1" not in again["plan"]["presented_ids"]


def _region_state(
    palace_id: int,
    unit_id: str,
    *,
    anchor_uid: str,
    node_uids: list[str],
    active: bool = True,
    unit_kind: str = "mark",
) -> ReviewUnitState:
    return ReviewUnitState(
        id=unit_id,
        palace_id=palace_id,
        anchor_uid=anchor_uid,
        unit_kind=unit_kind,
        node_uids_json=json.dumps(node_uids),
        membership_hash=f"membership-{unit_id}",
        content_hash=f"content-{unit_id}",
        revision=1,
        stage_index=0,
        has_passed=False,
        due_date=local_day(),
        active=active,
    )


def test_get_or_create_repoints_a_retired_mark_card_at_its_successor(
    session_factory, make_client
):
    """Unmarking B1 folds B1 into the residual unit. The learner's current card
    must follow that content in the same slot instead of jumping elsewhere."""
    session = session_factory()
    palace = Palace(title="Merge palace", editor_doc="{}", archived=False)
    session.add(palace)
    session.flush()
    session.add(
        _region_state(
            palace.id,
            "residual-unit",
            anchor_uid="palace-root",
            node_uids=["b1", "b2"],
            unit_kind="residual",
        )
    )
    session.add(
        _region_state(
            palace.id,
            "b1-unit",
            anchor_uid="b1",
            node_uids=["b1"],
            active=False,
        )
    )
    session.commit()
    palace_id = palace.id
    session.close()

    client = _client(make_client)
    retired = _unit_card("review_unit:b1-unit:r1", "b1-unit", palace_id)
    quiz = {
        "id": "quiz-keep",
        "type": "quiz_question",
        "label": "quiz",
        "palace_id": palace_id,
        "palace_title": "Palace",
    }
    created = _create(
        client,
        operation_id="op-merge-create",
        cards=[retired, quiz],
        round_id="round-merge",
    )
    assert created["current_card_id"] == "review_unit:b1-unit:r1"

    residual = _unit_card("review_unit:residual-unit:r1", "residual-unit", palace_id)
    again = _create(
        client,
        operation_id="op-merge-update",
        cards=[residual, quiz],
        round_id="round-ignored",
    )
    assert again["round_id"] == "round-merge"
    # Same slot: the retired card was re-pointed at the residual, then the
    # rebuilt queue rebound it to the residual unit's own card id.
    assert again["current_card_id"] == "review_unit:residual-unit:r1"
    assert [item["card_id"] for item in again["plan"]["original_cards"]] == [
        "review_unit:residual-unit:r1",
        "quiz-keep",
    ]
    assert again["plan"]["presented_ids"][0] == "review_unit:residual-unit:r1"
    assert "review_unit:b1-unit:r1" not in again["plan"]["presented_ids"]


def test_get_or_create_drops_active_units_of_a_deleted_palace(
    session_factory, make_client
):
    session = session_factory()
    gone = Palace(title="Deleted palace", editor_doc="{}", archived=False)
    live = Palace(title="Live palace", editor_doc="{}", archived=False)
    session.add_all([gone, live])
    session.flush()
    session.add(_review_state(gone.id, "deleted-palace-unit"))
    session.add(_review_state(live.id, "live-unit"))
    session.commit()
    gone_id = gone.id
    live_id = live.id
    session.close()

    client = _client(make_client)
    dead = _unit_card("review_unit:deleted-palace-unit:r1", "deleted-palace-unit", gone_id)
    kept = _unit_card("review_unit:live-unit:r1", "live-unit", live_id)
    created = _create(
        client,
        operation_id="op-deleted-palace-create",
        cards=[dead, kept],
        round_id="round-deleted-palace",
    )
    assert created["current_card_id"] == "review_unit:deleted-palace-unit:r1"

    session = session_factory()
    palace = session.get(Palace, gone_id)
    palace.deleted_at = datetime(2026, 10, 4, 8, 35, 31)
    session.commit()
    session.close()

    again = _create(
        client,
        operation_id="op-deleted-palace-drop",
        cards=[kept],
        round_id="round-ignored",
    )
    assert again["round_id"] == "round-deleted-palace"
    original_ids = [item["card_id"] for item in again["plan"]["original_cards"]]
    assert original_ids == ["review_unit:live-unit:r1"]
    assert again["current_card_id"] == "review_unit:live-unit:r1"
    assert "review_unit:deleted-palace-unit:r1" not in again["plan"]["presented_ids"]


def test_vanished_drop_that_finishes_the_round_does_not_append(session_factory, make_client):
    session = session_factory()
    palace = Palace(title="Empty after drop", editor_doc="{}", archived=False)
    session.add(palace)
    session.commit()
    palace_id = palace.id
    session.close()

    client = _client(make_client)
    ghost = _unit_card("review_unit:only-ghost:r1", "missing-unit", palace_id)
    created = _create(
        client,
        operation_id="op-only-ghost",
        cards=[ghost],
        round_id="round-freeze-drop",
    )
    assert created["current_card_id"] == "review_unit:only-ghost:r1"

    live = _unit_card("review_unit:new-due:r1", "new-due", palace_id)
    frozen = _create(
        client,
        operation_id="op-should-not-append",
        cards=[live],
        round_id="round-should-not-append",
    )
    assert frozen["round_id"] == "round-freeze-drop"
    assert frozen["plan"]["original_cards"] == []
    assert frozen["plan"]["presented_ids"] == []
    assert frozen["current_card_id"] in {None, ""}
    fetched = client.get("/api/v1/freestyle/rounds/round-freeze-drop")
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["plan"]["original_cards"] == []


def test_exclude_leaves_the_review_schedule_unchanged(session_factory, make_client):
    session = session_factory()
    palace = Palace(title="Remove from queue", editor_doc="{}", archived=False)
    session.add(palace)
    session.flush()
    unit = _review_state(palace.id, "removed-unit")
    unit.stage_index = 3
    unit.has_passed = True
    unit.due_date = local_day()
    session.add(unit)
    session.commit()
    palace_id = palace.id
    session.close()

    client = _client(make_client)
    card_id = "review_unit:removed-unit:r1"
    created = _create(
        client,
        operation_id="op-remove-create",
        cards=[_unit_card(card_id, "removed-unit", palace_id)],
        scope_key="scope-remove",
        round_id="round-remove",
    )
    excluded = client.post(
        f"/api/v1/freestyle/rounds/{created['round_id']}/actions",
        json={
            "operation_id": "op-remove",
            "expected_version": created["version"],
            "action": "exclude",
            "card_id": card_id,
        },
    )
    assert excluded.status_code == 200, excluded.text
    assert card_id in excluded.json()["plan"]["excluded_ids"]

    check = session_factory()
    stored = check.get(ReviewUnitState, "removed-unit")
    assert stored is not None
    assert stored.due_date == local_day()
    assert stored.stage_index == 3
    assert stored.has_passed is True
    check.close()


def test_get_active_round_reads_without_creating_or_appending(make_client):
    client = _client(make_client)
    missing = client.get("/api/v1/freestyle/rounds/active")
    assert missing.status_code == 404

    created = _create(
        client,
        operation_id="op-sync-read",
        cards=_cards("a", "b"),
        round_id="round-sync-read",
    )
    fetched = client.get("/api/v1/freestyle/rounds/active", params={"workspace": "primary"})
    assert fetched.status_code == 200, fetched.text
    body = fetched.json()
    assert body["round_id"] == created["round_id"]
    assert body["plan"]["presented_ids"] == ["a", "b"]
    again = client.get("/api/v1/freestyle/rounds/active")
    assert again.status_code == 200, again.text
    assert again.json()["version"] == body["version"]
    assert again.json()["plan"]["presented_ids"] == ["a", "b"]
    assert again.json()["plan"]["original_cards"] == body["plan"]["original_cards"]


def test_served_wait_instants_carry_a_utc_offset(session_factory, make_client):
    """Waits are stored naive UTC; the browser must receive an explicit offset.

    The feed parsed a naive ``next_ready_at`` as local wall time, so in UTC+8 a
    10-minute wait counted down from eight hours in the past and the banner
    claimed the card was already due while the server still withheld it.
    """
    client = _client(make_client)
    created = _create(
        client,
        operation_id="op-wait-offset",
        cards=_cards("a", "b"),
        round_id="round-wait-offset",
    )

    ready_at = utc_now_naive() + timedelta(minutes=10)
    session = session_factory()
    row = (
        session.query(FreestyleRoundState)
        .filter_by(round_id=created["round_id"])
        .one()
    )
    plan = json.loads(row.plan_json)
    plan["occurrences"].append(
        {
            "occurrence_id": "retry:round-wait-offset:a:1",
            "source_card_id": "a",
            "retry_attempt": 1,
            "status": "pending",
            "available_at": ready_at.isoformat(),
            "kind": "retry",
        }
    )
    row.plan_json = json.dumps(plan)
    session.commit()
    session.close()

    body = client.get("/api/v1/freestyle/rounds/active").json()
    assert body["waiting"]["count"] == 1
    assert body["waiting"]["next_ready_at"].endswith("+00:00")
    occurrence = body["plan"]["occurrences"][0]
    assert occurrence["status"] == "pending"
    assert occurrence["available_at"].endswith("+00:00")


def test_active_round_persists_extra_palaces_without_reordering(make_client):
    """加入本轮 only widens the set; the next hydration must not drop it."""
    client = _client(make_client)
    base = {
        "training_mode": "memory_palace",
        "streams": {"memory_palace": {"specific_palace_ids": [1]}},
    }
    created = _create(client, operation_id="op-extra-1", cards=_cards("a", "b"), config=base)
    assert created["config"]["streams"]["memory_palace"]["extra_palace_ids"] == []

    joined = {
        "training_mode": "memory_palace",
        "streams": {
            "memory_palace": {
                "specific_palace_ids": [1],
                "extra_palace_ids": [2],
            }
        },
    }
    added = _create(
        client,
        operation_id="op-extra-2",
        cards=_cards("a", "b", "c"),
        config=joined,
    )
    assert added["config"]["streams"]["memory_palace"]["extra_palace_ids"] == [2]
    # Adding a palace appends its cards; the existing order is not rebuilt.
    assert added["plan"]["presented_ids"] == ["a", "b", "c"]

    fetched = client.get(f"/api/v1/freestyle/rounds/{created['round_id']}").json()
    assert fetched["config"]["streams"]["memory_palace"]["extra_palace_ids"] == [2]


def _palace_card(card_id: str, palace_id: int) -> dict:
    card = _cards(card_id)[0]
    card["palace_id"] = palace_id
    return card


def test_fully_handled_round_appends_an_explicitly_joined_palace(make_client):
    """A closed round must not be reopened by a rebuild — only by 加入本轮."""
    client = _client(make_client)
    base = {
        "training_mode": "memory_palace",
        "streams": {"memory_palace": {"specific_palace_ids": [1]}},
    }
    created = _create(
        client,
        operation_id="op-join-first",
        cards=[_palace_card("a", 1)],
        config=base,
    )
    completed = client.post(
        f"/api/v1/freestyle/rounds/{created['round_id']}/actions",
        json={
            "operation_id": "op-join-complete",
            "expected_version": created["version"],
            "action": "complete",
            "card_id": "a",
        },
    )
    assert completed.status_code == 200, completed.text

    joined = {
        "training_mode": "memory_palace",
        "streams": {
            "memory_palace": {
                "specific_palace_ids": [1],
                "extra_palace_ids": [2],
            }
        },
    }
    reopened = _create(
        client,
        operation_id="op-join-second",
        cards=[_palace_card("a", 1), _palace_card("b", 2)],
        config=joined,
    )

    assert reopened["round_id"] == created["round_id"]
    assert reopened["plan"]["completed_ids"] == ["a"]
    assert reopened["plan"]["presented_ids"] == ["a", "b"]
    assert reopened["config"]["streams"]["memory_palace"]["extra_palace_ids"] == [2]


def test_batch_round_rating_saves_many_units_isolates_failure_and_is_idempotent(
    session_factory, make_client
):
    """Batch sync saves 72 real units in one transaction, isolates bad items, and replays cleanly."""
    from memory_anki.modules.memory.application.unit_review_service import reconcile_palace_units

    editor_doc = json.dumps(
        {
            "root": {
                "data": {"uid": "root", "text": "Batch Root"},
                "children": [
                    {
                        "data": {
                            "uid": f"node-{i}",
                            "text": f"Unit {i}",
                            "permanentSplitMark": True,
                        },
                        "children": [],
                    }
                    for i in range(72)
                ],
            }
        },
        ensure_ascii=False,
    )
    session = session_factory()
    palace = Palace(title="Batch palace", editor_doc=editor_doc, archived=False)
    session.add(palace)
    session.commit()
    palace_id = palace.id
    reconcile_palace_units(session, palace_id)
    session.commit()
    units = (
        session.query(ReviewUnitState)
        .filter(ReviewUnitState.palace_id == palace_id, ReviewUnitState.active.is_(True))
        .order_by(ReviewUnitState.id.asc())
        .all()
    )
    assert len(units) == 72
    unit_specs = [(u.id, u.revision) for u in units]
    session.close()

    client = _client(make_client)
    cards = [
        {
            **_unit_card(f"review_unit:{uid}:r{rev}", uid, palace_id),
            "unit_revision": rev,
        }
        for uid, rev in unit_specs
    ]
    created = _create(client, operation_id="op-batch-create", cards=cards)
    round_id = created["round_id"]

    batch_items = [
        {
            "operation_id": f"op-batch-{i}",
            "card_id": f"review_unit:{uid}:r{rev}",
            "occurrence_id": "",
            "encounter_id": f"enc-batch-{i}",
            "rating": (i % 3) + 1,
            "study_session_id": "",
            "unit_id": uid,
            "unit_revision": rev,
            "close_after": True,
        }
        for i, (uid, rev) in enumerate(unit_specs)
    ]
    # Add one invalid item whose unit_id does not belong to the round.
    batch_items.append(
        {
            "operation_id": "op-batch-bad",
            "card_id": "review_unit:nonexistent:r1",
            "occurrence_id": "",
            "encounter_id": "enc-batch-bad",
            "rating": 3,
            "study_session_id": "",
            "unit_id": "nonexistent",
            "unit_revision": 1,
            "close_after": True,
        }
    )

    resp = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/ratings/batch",
        json={"expected_version": created["version"], "items": batch_items},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    results = body["results"]
    assert len(results) == 73
    assert [r["status"] for r in results[:72]] == ["saved"] * 72
    assert results[72]["status"] == "failed"
    assert results[72]["error"]

    # Round plan reflects all 72 saved ratings in a single returned round snapshot.
    encounters = body["round"]["plan"]["encounters"]
    for i, (uid, rev) in enumerate(unit_specs):
        card_id = f"review_unit:{uid}:r{rev}"
        assert encounters[card_id]["rating"] == (i % 3) + 1

    # Replaying the same valid items is idempotent.
    replay = client.post(
        f"/api/v1/freestyle/rounds/{round_id}/ratings/batch",
        json={"expected_version": body["round"]["version"], "items": batch_items[:72]},
    )
    assert replay.status_code == 200, replay.text
    assert [r["status"] for r in replay.json()["results"]] == ["replayed"] * 72
