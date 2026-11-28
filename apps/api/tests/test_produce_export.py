import json
from datetime import timedelta

import pytest
from sqlalchemy import event

from memory_anki.core.time import local_day
from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
from memory_anki.infrastructure.db._tables.palaces import (
    Palace,
    PalaceQuizQuestion,
    PalaceQuizQuestionNodeBinding,
    QuizAttemptEvent,
)
from memory_anki.infrastructure.db._tables.unit_reviews import ReviewUnitState
from memory_anki.modules.memory.api import reconcile_palace_units
from memory_anki.modules.produce.application.export_bundle import build_export_bundle
from memory_anki.modules.produce.domain.export_schemas import ExportBundleRequest
from memory_anki.modules.produce.presentation import export_router


def seed(session):
    subject = Subject(name="教育史")
    chapter = Chapter(name="先秦", subject=subject)
    child = Chapter(name="儒家", subject=subject, parent=chapter)
    document = {"root": {"data": {"uid": "root", "text": "孔子", "permanentSplitMark": True}, "children": [
        {"data": {"uid": "a", "text": '<span data-emphasis="highlight">有教无类</span>', "note": "完整备注"}},
        {"data": {"uid": "b", "text": "因材施教"}},
    ]}}
    palace = Palace(title="孔子", subjects=[subject], chapters=[child], editor_doc=json.dumps(document))
    other = Palace(title="其他", editor_doc=json.dumps(document))
    session.add_all([palace, other])
    session.flush()
    wrong = PalaceQuizQuestion(palace_id=palace.id, stem="错题", incorrect_count=2, attempt_count=2,
                              answer_payload_json='{"correct_option_ids":["A","B"]}', question_type="multiple_choice")
    unseen = PalaceQuizQuestion(palace_id=palace.id, stem="未做题", question_type="short_answer", marked=True)
    session.add_all([wrong, unseen])
    session.flush()
    session.add(PalaceQuizQuestionNodeBinding(question_id=wrong.id, palace_id=other.id, node_uid="a"))
    session.add(PalaceQuizQuestionNodeBinding(question_id=wrong.id, palace_id=palace.id, node_uid="a"))
    session.add(QuizAttemptEvent(question_id=wrong.id, palace_id=palace.id, is_correct=False, answer_payload_json='{"selected_option_id":"C"}'))
    session.commit()
    return palace.id, other.id, chapter.id


@pytest.mark.parametrize("output_format", ["markdown", "text", "json"])
def test_chapter_recursive_formats_and_read_only(db_session, output_format):
    pid, _, cid = seed(db_session)
    writes = []
    def observe(_conn, _cursor, statement, _parameters, _context, _executemany):
        if statement.lstrip().split()[0].upper() in {"INSERT", "UPDATE", "DELETE"}:
            writes.append(statement)
    engine = db_session.get_bind()
    event.listen(engine, "before_cursor_execute", observe)
    try:
        result = build_export_bundle(db_session, ExportBundleRequest.model_validate({
            "scope": {"chapter_ids": [cid], "palace_ids": [pid]}, "format": output_format,
            "content": {"mindmap": {"include_node_ids": True}},
        }))
    finally:
        event.remove(engine, "before_cursor_execute", observe)
    assert result.stats.palace_count == 1
    assert result.stats.question_count == 2
    assert "完整备注" in result.content and "有教无类" in result.content
    assert "a" in result.content
    assert not writes
    if output_format == "json":
        assert json.loads(result.content)["palaces"][0]["palace_id"] == pid


def test_filters_bindings_dedup_and_due(db_session):
    pid, other, _ = seed(db_session)
    reconcile_palace_units(db_session, pid)
    state = db_session.query(ReviewUnitState).filter_by(palace_id=pid).first()
    state.has_passed = True
    state.due_date = local_day() - timedelta(days=1)
    db_session.commit()
    request = ExportBundleRequest.model_validate({"scope": {"palace_ids": [pid, other]}, "filters": {
        "question_status": "wrong", "wrong_band": "latest_wrong", "question_types": ["multiple_choice"],
        "only_palaces_with_matching_questions": True,
    }})
    result = build_export_bundle(db_session, request)
    assert result.stats.palace_count == 2 and result.stats.question_count == 1
    assert result.content.count("1. 错题") == 1
    request.filters.review_states = ["due"]
    result = build_export_bundle(db_session, request)
    assert result.stats.palace_count == 1 and result.stats.unit_count > 0
    request.filters.question_status = "unanswered"
    result = build_export_bundle(db_session, request)
    assert result.stats.palace_count == 0


def test_empty_scope_preview_full_and_json_prompt(db_session):
    pid, _, _ = seed(db_session)
    assert build_export_bundle(db_session, ExportBundleRequest()).content == ""
    palace = db_session.get(Palace, pid)
    palace.editor_doc = json.dumps({"root": {"data": {"uid": "r", "text": "长文" * 20000}}})
    db_session.commit()
    request = ExportBundleRequest.model_validate({"scope": {"palace_ids": [pid]}, "format": "json", "prompt": "请讲解"})
    preview = build_export_bundle(db_session, request)
    request.response_mode = "full"
    full = build_export_bundle(db_session, request)
    assert preview.truncated and len(preview.content) == 30000
    assert not full.truncated and full.stats == preview.stats
    assert json.loads(full.content)["prompt"] == "请讲解"
    assert full.suggested_filename.endswith(".json")


def test_routes_validation_and_catalog(make_client, session_factory):
    with session_factory() as session:
        pid, _, _ = seed(session)
    client = make_client(export_router)
    assert client.get("/api/v1/produce/export-catalog").json()["palaces"]
    result = client.post("/api/v1/produce/export-bundle", json={"scope": {"palace_ids": [pid]}})
    assert result.status_code == 200 and result.json()["stats"]["question_count"] == 2
    assert client.post("/api/v1/produce/export-bundle", json={"content": {"mindmap": {"enabled": False}, "questions": {"enabled": False}}}).status_code == 422
