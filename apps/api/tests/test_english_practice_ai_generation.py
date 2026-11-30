from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from memory_anki.modules.english.application import practice_ai_generation as generation
from memory_anki.modules.english.application import practice_flow_service as flow
from memory_anki.modules.english.domain.errors import EnglishCourseError


@pytest.fixture
def store(tmp_path: Path, monkeypatch):
    store_path = tmp_path / "practice.json"
    corpus_path = tmp_path / "corpus.json"
    corpus_path.write_text('{"years": []}', encoding="utf-8")
    monkeypatch.setattr(flow, "practice_store_path", lambda: store_path)
    monkeypatch.setattr(flow, "load_cloze_corpus", lambda path=None: {"years": []})
    flow.save_passage_state("demo-reading-1", {"answers": {"demo-r1-q1": "A"}})
    return store_path


def result_json():
    return json.dumps({
        "roundNumber": 99,
        "drills": [{"id": "new", "type": "single_choice", "payload": {
            "options": [{"id": "A", "text": "one"}, {"id": "B", "text": "two"}], "answer": "A",
        }}],
    })


def provider(protocol="openai"):
    runtime = SimpleNamespace(
        protocol=protocol, base_url="https://example.invalid", api_key="test-key",
        model="test-model", extra_payload={}, prompt_override=None,
        thinking_enabled=True, supports_temperature=True,
    )
    return SimpleNamespace(normalize_options=Mock(return_value=None), resolve=Mock(return_value=runtime))


@pytest.mark.parametrize("protocol", ["openai", "gemini"])
def test_generation_releases_db_before_ai_and_pins_import_round(store, monkeypatch, protocol):
    released = []
    calls = []

    def generate(**kwargs):
        assert released == [True]
        calls.append(kwargs)
        return result_json()

    monkeypatch.setattr(generation, "call_chat_completion_text", generate)
    monkeypatch.setattr(generation, "call_gemini_text", generate)
    generated = generation.generate_english_practice_ai(
        provider(protocol), passage_id="demo-reading-1", release_db=lambda: released.append(True),
        reasoning_effort="high",
    )
    assert generated["attempt"]["remediationRounds"][0]["roundNumber"] == 1
    assert generated["imported"]["drillCount"] == 1
    assert len(calls) == 1
    if protocol == "openai":
        assert calls[0]["config"].max_retries == 0
        assert calls[0]["extra_payload"] == {"reasoning_effort": "high"}
    else:
        assert calls[0]["effort"] == "high"


def test_empty_evidence_does_not_call_ai(store, monkeypatch):
    flow.save_passage_state("demo-reading-1", {"answers": {}})
    runtime = provider()
    call = Mock()
    monkeypatch.setattr(generation, "call_chat_completion_text", call)
    with pytest.raises(ValueError, match="暂无"):
        generation.generate_english_practice_ai(runtime, passage_id="demo-reading-1")
    call.assert_not_called()
    runtime.resolve.assert_not_called()


def test_reset_during_generation_cannot_import_into_new_attempt(store, monkeypatch):
    def generate(**_kwargs):
        flow.reset_passage_for_second_run("demo-reading-1")
        return result_json()

    monkeypatch.setattr(generation, "call_chat_completion_text", generate)
    with pytest.raises(EnglishCourseError, match="已重置"):
        generation.generate_english_practice_ai(provider(), passage_id="demo-reading-1")
    assert flow.get_passage_detail("demo-reading-1")["attempt"]["remediationRounds"] == []


def test_next_round_uses_only_failed_drills_and_new_question_starts_at_r1(store):
    first = flow.import_passage_ai_response("demo-reading-1", result_json(), round_number=1)
    round_id = first["imported"]["roundId"]
    flow.update_remediation_round("demo-reading-1", round_id, results={"new": False})
    next_pack = flow.export_passage_ai_pack("demo-reading-1", source_round_id=round_id, initial_round=True)
    assert next_pack["roundNumber"] == 2
    assert [item["id"] for item in next_pack["evidence"]["priorWrongDrills"]] == ["new"]
    assert flow.export_passage_ai_pack("demo-reading-1", initial_round=True)["roundNumber"] == 1
    flow.update_remediation_round("demo-reading-1", round_id, results={"new": True})
    with pytest.raises(EnglishCourseError, match="没有待续练"):
        flow.export_passage_ai_pack("demo-reading-1", source_round_id=round_id)


def test_concurrent_import_invalidates_generated_result(store):
    pack = flow.export_passage_ai_pack("demo-reading-1", initial_round=True)
    flow.import_passage_ai_response("demo-reading-1", result_json())
    with pytest.raises(EnglishCourseError, match="回合已更新"):
        flow.import_passage_ai_response(
            "demo-reading-1", result_json(), generation_context=pack["generationContext"], round_number=1,
        )
    assert len(flow.get_passage_detail("demo-reading-1")["attempt"]["remediationRounds"]) == 1


def test_request_validation_and_unknown_explanations(store):
    for kwargs in ({"mode": "bad"}, {"max_drills": 99}, {"reasoning_effort": "bad"}):
        with pytest.raises(ValueError):
            generation.generate_english_practice_ai(provider(), passage_id="demo-reading-1", **kwargs)
    result = flow.import_passage_ai_response("demo-reading-1", json.dumps({
        "explanations": {"questions": [{"questionId": "invented", "summary": "wrong"}]},
    }))
    assert result["imported"]["attachedQuestionExplanations"] == 0
    assert "invented" not in result["attempt"]["questionMarks"]
