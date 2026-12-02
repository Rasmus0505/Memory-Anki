"""API tests for cross-device freestyle AI remediation session persistence."""

from __future__ import annotations

from memory_anki.modules.practice.presentation import router as freestyle_router


def test_get_missing_remediation_session_returns_empty_defaults(make_client):
    client = make_client(freestyle_router)
    resp = client.get("/api/v1/freestyle/rounds/round-r1/remediation")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["round_id"] == "round-r1"
    assert body["exists"] is False
    assert body["version"] == 0
    assert body["payload"] == {"rounds": [], "activeRoundNumber": 1, "activeIndex": 0}


def test_put_then_get_remediation_session_persists_and_bumps_version(make_client):
    client = make_client(freestyle_router)
    payload = {
        "rounds": [
            {
                "roundNumber": 1,
                "items": [{"id": -1, "stem": "迁移题 1"}],
                "states": {"-1": {"resolved": True, "correct": True}},
                "createdAt": 1700000000000,
            }
        ],
        "activeRoundNumber": 1,
        "activeIndex": 0,
        "unitDispositions": {"unit-1": "skipped_done"},
        "attackBatch": {"questionIds": [101], "exportedIds": [101], "activeSourceIds": [101]},
    }
    first = client.put("/api/v1/freestyle/rounds/round-r1/remediation", json={"payload": payload})
    assert first.status_code == 200, first.text
    assert first.json()["exists"] is True
    assert first.json()["version"] == 1

    # Identical payload should not bump version.
    same = client.put("/api/v1/freestyle/rounds/round-r1/remediation", json={"payload": payload})
    assert same.status_code == 200, same.text
    assert same.json()["version"] == 1

    # Updated progress bumps version and is readable from another device.
    updated_payload = {**payload, "activeIndex": 14}
    second = client.put(
        "/api/v1/freestyle/rounds/round-r1/remediation",
        json={"payload": updated_payload},
    )
    assert second.status_code == 200, second.text
    assert second.json()["version"] == 2

    fetched = client.get("/api/v1/freestyle/rounds/round-r1/remediation")
    assert fetched.status_code == 200, fetched.text
    fetched_body = fetched.json()
    assert fetched_body["exists"] is True
    assert fetched_body["version"] == 2
    assert fetched_body["payload"]["activeIndex"] == 14
    assert len(fetched_body["payload"]["rounds"]) == 1
    assert fetched_body["payload"]["rounds"][0]["items"][0]["stem"] == "迁移题 1"
    assert fetched_body["payload"]["unitDispositions"] == {"unit-1": "skipped_done"}


def test_remediation_sessions_are_scoped_per_round_and_support_archive_ids(make_client):
    client = make_client(freestyle_router)
    archive_id = "archive-practice:session-42"
    saved = client.put(
        f"/api/v1/freestyle/rounds/{archive_id}/remediation",
        json={"payload": {"rounds": [{"roundNumber": 1, "items": [{"id": -9}], "states": {}}]}},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["round_id"] == archive_id

    other = client.get("/api/v1/freestyle/rounds/other-round/remediation").json()
    assert other["exists"] is False
    assert other["payload"]["rounds"] == []


def test_archive_aliases_share_the_same_remediation_session_across_devices(make_client):
    client = make_client(freestyle_router)
    # Device A (desktop) merged the history record from server -> id = "srv-<uuid>"
    saved = client.put(
        "/api/v1/freestyle/rounds/archive:srv-192ca952-7a9b-4a69-a9df-67ef3c06fa77/remediation",
        json={"payload": {"rounds": [{"roundNumber": 1, "items": [{"id": -1, "stem": "R1题"}], "states": {}}]}},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["round_id"] == "archive:192ca952-7a9b-4a69-a9df-67ef3c06fa77"

    # Device B (mobile) settled the same round locally -> id = "<uuid>-<timestamp>"
    fetched = client.get(
        "/api/v1/freestyle/rounds/archive:192ca952-7a9b-4a69-a9df-67ef3c06fa77-1795965123456/remediation",
    )
    assert fetched.status_code == 200, fetched.text
    body = fetched.json()
    assert body["exists"] is True
    assert body["payload"]["rounds"][0]["items"][0]["stem"] == "R1题"

    # Canonical archive:<uuid> also reads the exact same session.
    canonical = client.get(
        "/api/v1/freestyle/rounds/archive:192ca952-7a9b-4a69-a9df-67ef3c06fa77/remediation",
    )
    assert canonical.status_code == 200, canonical.text
    assert canonical.json()["exists"] is True
    assert canonical.json()["payload"]["rounds"][0]["items"][0]["stem"] == "R1题"


def test_persists_diagnosis_entries_and_preview_session_across_devices(make_client):
    client = make_client(freestyle_router)
    payload = {
        "rounds": [],
        "activeRoundNumber": 1,
        "activeIndex": 0,
        "activeTrack": "preview",
        "diagnosisEntries": [
            {
                "id": "diag:u1",
                "unitId": "u1",
                "unitTitle": "朱子读书法",
                "rootCause": "confuse",
                "stuckPoints": ["混淆居敬持志与循序渐进"],
                "fixedPoints": ["区分六法名称"],
                "nextAngle": "用课堂反例辨析边界",
                "updatedRound": 2,
            }
        ],
        "previewSession": {
            "items": [{"id": -101, "stem": "预习连线题"}],
            "states": {"-101": {"resolved": True, "correct": True}},
            "activeIndex": 0,
            "selectedUnitIds": ["u1"],
            "unitNodes": {"u1": ["循序渐进", "熟读精思", "居敬持志"]},
            "coveredByUnit": {"u1": ["循序渐进", "熟读精思"]},
            "returnAnchorQuestionId": 501,
        },
    }
    saved = client.put("/api/v1/freestyle/rounds/round-preview/remediation", json={"payload": payload})
    assert saved.status_code == 200, saved.text
    fetched = client.get("/api/v1/freestyle/rounds/round-preview/remediation").json()
    assert fetched["exists"] is True
    assert fetched["payload"]["activeTrack"] == "preview"
    assert fetched["payload"]["diagnosisEntries"][0]["stuckPoints"] == ["混淆居敬持志与循序渐进"]
    assert fetched["payload"]["previewSession"]["coveredByUnit"] == {"u1": ["循序渐进", "熟读精思"]}
    assert fetched["payload"]["previewSession"]["returnAnchorQuestionId"] == 501

    # Cross-device archive-practice IDs collapse onto one shared session.
    saved_ap = client.put(
        "/api/v1/freestyle/rounds/archive-practice:r99-1764400000000/remediation",
        json={"payload": {"rounds": [{"roundNumber": 1}], "activeTrack": "remediation"}},
    )
    assert saved_ap.status_code == 200
    fetched_ap = client.get("/api/v1/freestyle/rounds/archive-practice:srv-r99/remediation").json()
    assert fetched_ap["exists"] is True
    assert fetched_ap["payload"]["activeTrack"] == "remediation"


def test_local_config_unplugged_usb_moves_to_local_disk(tmp_path, monkeypatch):
    """A config that points at the USB no longer opens the USB at all (2026-12-01):
    the live database moves to the local disk and the USB becomes the courier.
    It must still never fall back to the stale %LOCALAPPDATA% copy."""
    from memory_anki.core import local_config, runtime_paths, usb_courier

    cfg = tmp_path / "local-config" / "memory-anki.local.json"
    cfg.parent.mkdir(parents=True, exist_ok=True)
    cfg.write_text('{"local_app_home": "vol:__NONEXISTENT_USB_VOL__/data"}', encoding="utf-8")
    monkeypatch.delenv("MEMORY_ANKI_HOME", raising=False)
    monkeypatch.setattr(local_config, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(usb_courier, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(local_config, "_windows_volume_root_by_label", lambda _label: None)
    target = tmp_path / "local-home"
    monkeypatch.setattr(usb_courier, "local_home_for_removable_config", lambda: target)
    resolution = runtime_paths.resolve_app_home()
    assert resolution.app_home.resolve() == target.resolve()
    assert resolution.app_home != runtime_paths.default_app_home()
    assert (target / usb_courier.SEED_MARKER_NAME).exists()
