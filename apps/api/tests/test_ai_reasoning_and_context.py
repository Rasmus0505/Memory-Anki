"""Unit tests for model-aware reasoning effort mapping and cross-palace/cross-question chat context."""

from __future__ import annotations

import json

from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.infrastructure.llm import (
    OpenAICompatibleHttpError,
    build_gemini_request,
    build_openai_reasoning_payload,
    is_unsupported_param_error,
    strip_reasoning_params,
)
from memory_anki.modules.quiz.application.ai_chat_context import (
    extract_keywords,
    resolve_extra_attachments,
    search_context_picker,
)


def test_openai_reasoning_payload_disables_thinking_per_model_family():
    # GLM / DeepSeek disable via reasoning_effort="none" + thinking={"type": "disabled"} + enable_thinking=False
    assert build_openai_reasoning_payload(model="glm-5.3-flashx", effort="off") == {
        "reasoning_effort": "none",
        "thinking": {"type": "disabled"},
        "enable_thinking": False,
    }
    assert build_openai_reasoning_payload(model="glm-5.3-flashx", effort="high") == {
        "reasoning_effort": "high"
    }
    # GPT-6 / OpenAI reasoning models disable via reasoning_effort="none"
    assert build_openai_reasoning_payload(model="gpt-6.1-sol", effort="off") == {
        "reasoning_effort": "none"
    }
    assert build_openai_reasoning_payload(model="gpt-6.1-sol", effort="low") == {
        "reasoning_effort": "low"
    }
    # Qwen disables via enable_thinking=False without reasoning_effort
    qwen_off = build_openai_reasoning_payload(model="qwen-plus", effort="off", base_extra={"enable_thinking": True})
    assert qwen_off == {"enable_thinking": False}
    assert "reasoning_effort" not in qwen_off


def test_unsupported_param_error_detection_and_stripping():
    err = OpenAICompatibleHttpError(
        status_code=400,
        request_url="https://relay.example/v1/chat/completions",
        response_body='{"error":{"message":"unknown parameter reasoning_effort"}}',
    )
    assert is_unsupported_param_error(err) is True
    cleaned = strip_reasoning_params({"reasoning_effort": "high", "stream_options": {"include_usage": True}, "foo": 1})
    assert cleaned == {"foo": 1}


def test_gemini_request_supports_include_thoughts_and_gemini4():
    req = build_gemini_request(
        base_url="https://relay.example",
        api_key="k",
        model="gemini-4-pro",
        instruction="sys",
        prompt="hi",
        thinking=True,
        effort="high",
        include_thoughts=True,
    )
    payload = json.loads(req.data)
    assert payload["generationConfig"]["thinkingConfig"] == {
        "thinkingLevel": "high",
        "includeThoughts": True,
    }


def test_extract_keywords_isolates_domain_terms():
    kws = extract_keywords("京师同文馆是什么时候的")
    assert "京师同文馆" in kws
    kws2 = extract_keywords("之前有个题也说的是根本东西那时候选的愚，怎么这个时候不是文艺教育而是公民教育呢")
    assert "文艺教育" in kws2 and "公民教育" in kws2


def test_cross_palace_picker_and_auto_recall(db_session):
    subj = Subject(name="中国教育史")
    db_session.add(subj)
    db_session.flush()
    ch = Chapter(subject_id=subj.id, name="近代教育")
    db_session.add(ch)
    db_session.flush()

    p1 = Palace(
        title="第三节 清末新政时期的教育",
        primary_chapter_id=ch.id,
        editor_doc=json.dumps({"root": {"data": {"text": "清末新政"}, "children": [{"data": {"text": "壬寅学制"}}]}}),
    )
    p2 = Palace(
        title="第二节 洋务运动时期的教育",
        primary_chapter_id=ch.id,
        editor_doc=json.dumps(
            {
                "root": {
                    "data": {"text": "洋务运动"},
                    "children": [{"data": {"text": "京师同文馆"}, "children": [{"data": {"text": "1862年创立"}}]}],
                }
            }
        ),
    )
    db_session.add_all([p1, p2])
    db_session.flush()

    q1 = PalaceQuizQuestion(
        palace_id=p1.id,
        question_type="multiple_choice",
        stem="下列不属于百日维新教育改革的是",
        options_json=json.dumps([{"id": "A", "text": "设立京师大学堂"}, {"id": "B", "text": "颁布近代学制"}]),
        answer_payload_json=json.dumps({"correct_option_id": "B"}),
        analysis="近代学制颁布于清末新政。",
    )
    q2 = PalaceQuizQuestion(
        palace_id=p2.id,
        question_type="multiple_choice",
        stem="近代中国第一所实施班级授课制的官办新式学堂是",
        options_json=json.dumps([{"id": "A", "text": "京师同文馆"}, {"id": "B", "text": "福建船政学堂"}]),
        answer_payload_json=json.dumps({"correct_option_id": "A"}),
        analysis="京师同文馆于1862年创办。",
    )
    db_session.add_all([q1, q2])
    db_session.commit()

    # Picker recommends sibling palace when query is empty
    rec = search_context_picker(db_session, palace_id=p1.id, question_id=q1.id, query="")
    assert rec["mode"] == "recommended"
    assert [item["id"] for item in rec["palaces"]] == [p2.id]

    # Auto recall pulls cross-palace mindmap branch and related question for 京师同文馆
    atts = resolve_extra_attachments(
        db_session,
        current_palace_id=p1.id,
        current_question_id=q1.id,
        user_message="京师同文馆是什么时候的",
        question_stem=q1.stem,
        auto_recall=True,
    )
    assert len(atts) == 1
    assert atts[0]["kind"] == "auto_recall"
    assert "1862年创立" in atts[0]["text"]
    assert "第一所实施班级授课制" in atts[0]["text"]

    # Manual extra palace + extra question + custom note
    manual = resolve_extra_attachments(
        db_session,
        current_palace_id=p1.id,
        current_question_id=q1.id,
        palace_ids=[p2.id],
        question_ids=[q2.id],
        custom_note="课堂笔记：1862 同文馆，1898 大学堂",
        auto_recall=False,
    )
    assert [a["kind"] for a in manual] == ["extra_mindmap", "extra_question", "note"]
