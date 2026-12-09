from __future__ import annotations

from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceTemplate
from memory_anki.modules.content.presentation import router as palaces_router
from memory_anki.platform.application import MUTATION_ID_HEADER


def test_create_palace_replay_returns_cached_response_without_duplicate_row(
    make_client,
    session_factory,
):
    client = make_client(palaces_router)
    headers = {MUTATION_ID_HEADER: "palace-create-0001"}
    payload = {"title": "Idempotent Palace", "description": "", "pegs": []}

    first = client.post("/api/v1/palaces", json=payload, headers=headers)
    second = client.post(
        "/api/v1/palaces",
        json={**payload, "title": "Should Not Be Created"},
        headers=headers,
    )

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json() == first.json()
    with session_factory() as session:
        assert session.query(Palace).count() == 1


def _seed_palace_template(session_factory, name: str = "Atomic Template") -> int:
    with session_factory() as session:
        template = PalaceTemplate(
            name=name,
            description="",
            editor_doc='{"root":{"data":{"text":"Template"},"children":[]}}',
            editor_config="",
        )
        session.add(template)
        session.commit()
        return template.id


def test_template_instantiation_replay_does_not_duplicate_palace(
    make_client,
    session_factory,
):
    template_id = _seed_palace_template(session_factory)
    client = make_client(palaces_router)
    headers = {MUTATION_ID_HEADER: "template-instantiate-replay"}

    first = client.post(
        f"/api/v1/palace-templates/{template_id}/instantiate",
        json={"title": "First Title"},
        headers=headers,
    )
    second = client.post(
        f"/api/v1/palace-templates/{template_id}/instantiate",
        json={"title": "Ignored Title"},
        headers=headers,
    )

    assert first.status_code == 200
    assert second.json() == first.json()
    with session_factory() as session:
        assert session.query(Palace).count() == 1
