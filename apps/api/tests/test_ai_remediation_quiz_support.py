from __future__ import annotations

import json

from fastapi.testclient import TestClient

from memory_anki.infrastructure.db._tables.palaces import Palace
from memory_anki.modules.practice.application.overlay_quiz_service import (
    build_overlay_question_pack,
)
from memory_anki.modules.quiz.application.questions.commands import create_question
from memory_anki.modules.quiz.application.questions.source_meta import (
    EXTERNAL_AI_REMEDIATION_SOURCE_KIND,
    normalize_source_meta,
)
from memory_anki.modules.quiz.presentation import router as quiz_router


def _create_palace(db_session, title: str = "教育学宫殿") -> Palace:
    doc = json.dumps(
        {
            "root": {
                "data": {"uid": f"root-{title}", "text": title},
                "children": [],
            }
        },
        ensure_ascii=False,
    )
    palace = Palace(title=title, description="", editor_doc=doc)
    db_session.add(palace)
    db_session.commit()
    db_session.refresh(palace)
    return palace


def _mcq_payload(*, stem: str, source_meta: dict | None = None) -> dict:
    return {
        "question_type": "multiple_choice",
        "stem": stem,
        "options": [
            {"id": "A", "text": "选项A"},
            {"id": "B", "text": "选项B"},
            {"id": "C", "text": "选项C"},
            {"id": "D", "text": "选项D"},
        ],
        "answer_payload": {"correct_option_id": "A"},
        "analysis": "解析内容",
        "source_meta": source_meta or {"source_kind": "manual"},
    }


def test_normalize_source_meta_preserves_remediation_fields():
    meta = normalize_source_meta(
        {
            "source_kind": EXTERNAL_AI_REMEDIATION_SOURCE_KIND,
            "remediation_tier": "L2_discriminate",
            "remediation_round": 2,
            "derived_from_question_id": 1042,
            "trap_note": "容易混淆赫尔巴特与杜威",
            "prompt_strategy": "adaptive_tiered",
        }
    )
    assert meta["source_kind"] == EXTERNAL_AI_REMEDIATION_SOURCE_KIND
    assert meta["remediation_tier"] == "L2_discriminate"
    assert meta["remediation_round"] == 2
    assert meta["derived_from_question_id"] == 1042
    assert meta["trap_note"] == "容易混淆赫尔巴特与杜威"
    assert meta["prompt_strategy"] == "adaptive_tiered"


def test_overlay_pack_excludes_ai_questions_by_default_and_includes_when_enabled(db_session):
    palace = _create_palace(db_session)
    normal_q = create_question(db_session, palace.id, _mcq_payload(stem="普通真题"))
    ai_q = create_question(
        db_session,
        palace.id,
        _mcq_payload(
            stem="外部 AI 补漏题",
            source_meta={
                "source_kind": EXTERNAL_AI_REMEDIATION_SOURCE_KIND,
                "remediation_tier": "L1_anchor",
                "remediation_round": 1,
            },
        ),
    )

    default_pack = build_overlay_question_pack(
        db_session,
        {"overlay_question_range": "whole_palace"},
        palace_ids=[palace.id],
    )
    assert default_pack["ai_question_count"] == 1
    assert default_pack["question_ids"] == [normal_q["id"]]

    included_pack = build_overlay_question_pack(
        db_session,
        {"overlay_question_range": "whole_palace", "overlay_include_ai_questions": True},
        palace_ids=[palace.id],
    )
    assert included_pack["ai_question_count"] == 1
    assert set(included_pack["question_ids"]) == {normal_q["id"], ai_q["id"]}
    assert default_pack["scope_signature"] != included_pack["scope_signature"]

    from memory_anki.modules.practice.domain.overlay_quiz import merge_overlay_quiz

    merged_default = merge_overlay_quiz(None, **default_pack)
    assert merged_default["ai_question_count"] == 1
    merged_same_session = merge_overlay_quiz(merged_default, **default_pack)
    assert merged_same_session["ai_question_count"] == 1


def test_ai_remediation_summary_and_clear_routes(
    make_client,
    db_session,
):
    client: TestClient = make_client(quiz_router)
    palace_a = _create_palace(db_session, "宫殿A")
    palace_b = _create_palace(db_session, "宫殿B")
    normal_q = create_question(db_session, palace_a.id, _mcq_payload(stem="保留真题"))
    ai_a = create_question(
        db_session,
        palace_a.id,
        _mcq_payload(
            stem="A宫殿AI题",
            source_meta={"source_kind": EXTERNAL_AI_REMEDIATION_SOURCE_KIND},
        ),
    )
    ai_b = create_question(
        db_session,
        palace_b.id,
        _mcq_payload(
            stem="B宫殿AI题",
            source_meta={"source_kind": EXTERNAL_AI_REMEDIATION_SOURCE_KIND},
        ),
    )

    summary_resp = client.get(
        f"/api/v1/palace-quiz-questions/ai-remediation/summary?palace_ids={palace_a.id}"
    )
    assert summary_resp.status_code == 200
    summary = summary_resp.json()
    assert summary["total_count"] == 2
    assert summary["scoped_count"] == 1
    assert summary["palace_counts"] == {str(palace_a.id): 1, str(palace_b.id): 1}

    clear_a = client.post(
        "/api/v1/palace-quiz-questions/ai-remediation/clear",
        json={"scope": "palaces", "palace_ids": [palace_a.id]},
    )
    assert clear_a.status_code == 200
    assert clear_a.json()["deleted_count"] == 1
    assert clear_a.json()["deleted_ids"] == [ai_a["id"]]

    after_a = client.get("/api/v1/palace-quiz-questions/ai-remediation/summary").json()
    assert after_a["total_count"] == 1

    clear_all = client.post(
        "/api/v1/palace-quiz-questions/ai-remediation/clear",
        json={"scope": "all"},
    )
    assert clear_all.status_code == 200
    assert clear_all.json()["deleted_ids"] == [ai_b["id"]]

    # Regular question must remain untouched; deleted AI questions move to trash.
    palace_a_qs = client.get(f"/api/v1/palaces/{palace_a.id}/quiz-questions").json()["items"]
    assert [item["id"] for item in palace_a_qs] == [normal_q["id"]]

    trash_ids = [
        item["id"]
        for item in client.get("/api/v1/palace-quiz-questions/trash").json()["items"]
    ]
    assert ai_a["id"] in trash_ids
    assert ai_b["id"] in trash_ids


def test_rich_interactive_question_types_roundtrip(db_session):
    palace = _create_palace(db_session, "富题型宫殿")
    stmt_q = create_question(
        db_session,
        palace.id,
        {
            "question_type": "statement_set",
            "stem": "关于壬戌学制，判断下列陈述：",
            "options": [],
            "answer_payload": {
                "statements": [
                    {"id": "s1", "text": "采用六三三学制", "is_true": True, "correction": ""},
                    {"id": "s2", "text": "颁布于1904年", "is_true": False, "correction": "颁布于1922年"},
                ]
            },
            "analysis": "1922年壬戌学制。",
            "source_meta": {"source_kind": EXTERNAL_AI_REMEDIATION_SOURCE_KIND},
        },
    )
    assert stmt_q["question_type"] == "statement_set"
    assert len(stmt_q["answer_payload"]["statements"]) == 2

    cloze_q = create_question(
        db_session,
        palace.id,
        {
            "question_type": "cloze_choice",
            "stem": "补全赫尔巴特教学阶段：",
            "options": [],
            "answer_payload": {
                "template": "赫尔巴特提出{{1}}、联想、{{2}}、方法四阶段。",
                "blanks": [
                    {"id": "1", "answer": "明了"},
                    {"id": "2", "answer": "系统"},
                ],
                "word_bank": ["明了", "系统", "模仿", "练习"],
            },
            "analysis": "明了、联想、系统、方法。",
            "source_meta": {"source_kind": EXTERNAL_AI_REMEDIATION_SOURCE_KIND},
        },
    )
    assert cloze_q["question_type"] == "cloze_choice"
    assert cloze_q["answer_payload"]["word_bank"] == ["明了", "系统", "模仿", "练习"]


def test_freestyle_round_quiz_history_endpoint(make_client, db_session):
    import json

    from memory_anki.infrastructure.db._tables.misc import FreestyleRoundState
    from memory_anki.modules.practice.presentation import router as practice_router_module

    palace = _create_palace(db_session, "历史接口宫殿")
    wrong_q = create_question(db_session, palace.id, _mcq_payload(stem="历史错题干"))
    ok_q = create_question(db_session, palace.id, _mcq_payload(stem="历史对题干"))

    db_session.add(
        FreestyleRoundState(
            round_id="hist-round-1",
            workspace="primary",
            scope_key="all",
            status="completed",
            version=5,
            config_json="{}",
            plan_json=json.dumps(
                {
                    "overlay_quiz": {
                        "question_ids": [wrong_q["id"], ok_q["id"]],
                        "completed_ids": [wrong_q["id"], ok_q["id"]],
                        "states": {
                            str(wrong_q["id"]): {
                                "resolved": True,
                                "correct": False,
                                "selectedOptionId": "B",
                            },
                            str(ok_q["id"]): {
                                "resolved": True,
                                "correct": True,
                                "selectedOptionId": "A",
                            },
                        },
                        "question_palace_ids": {
                            str(wrong_q["id"]): palace.id,
                            str(ok_q["id"]): palace.id,
                        },
                    }
                }
            ),
        )
    )
    db_session.commit()

    client: TestClient = make_client(practice_router_module)
    res = client.get("/api/v1/freestyle/rounds/history")
    assert res.status_code == 200
    items = res.json()["items"]
    assert len(items) == 1
    assert items[0]["round_id"] == "hist-round-1"
    assert items[0]["main_total"] == 2
    assert items[0]["main_answered"] == 2
    assert len(items[0]["wrong_items"]) == 1
    assert items[0]["wrong_items"][0]["question"]["id"] == wrong_q["id"]
    assert items[0]["wrong_items"][0]["selected_answer_text"] == "B"

