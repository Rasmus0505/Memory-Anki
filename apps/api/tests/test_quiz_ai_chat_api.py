"""刷题流「AI 问」：流式提问、追问去重背景、停止/失败保存、历史增删、追加解析。"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from memory_anki.infrastructure.db._tables.palaces import Palace, PalaceQuizQuestion
from memory_anki.infrastructure.llm import OpenAICompatibleHttpError
from memory_anki.modules.quiz.application import ai_chat_jobs as jobs
from memory_anki.modules.quiz.application import ai_question_chat as chat
from memory_anki.modules.quiz.presentation import ai_chat_router

PROGRESS_EVENTS = {"status", "thinking", "ping"}


def _events(text: str, *, progress: bool = False) -> list[tuple[str, dict]]:
    out: list[tuple[str, dict]] = []
    for block in text.split("\n\n"):
        lines = [line for line in block.splitlines() if line]
        if not lines:
            continue
        event = lines[0].removeprefix("event: ")
        data = json.loads(lines[1].removeprefix("data: "))
        if progress or event not in PROGRESS_EVENTS:
            out.append((event, data))
    return out


@pytest.fixture(autouse=True)
def _enforce_foreign_keys(test_engine):
    # Production SQLite runs with foreign_keys=ON; the shared test engine does not.
    with test_engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")


@pytest.fixture(autouse=True)
def _inline_jobs(monkeypatch):
    monkeypatch.setattr(ai_chat_router, "RUN_JOBS_INLINE", True)


@pytest.fixture()
def fake_ai(monkeypatch):
    calls: list[list[dict]] = []
    runtime = SimpleNamespace(
        protocol="openai",
        base_url="http://x",
        api_key="k",
        model="fake-model",
        supports_temperature=True,
        thinking_enabled=False,
        extra_payload={},
        prompt_override="",
    )

    class Provider:
        def __init__(self, session):
            pass

        def resolve(self):
            return runtime

    def fake_stream(*, config, messages, extra_payload=None, **_):
        calls.append(messages)
        yield "第一段"
        yield "第二段"
        return "第一段第二段"

    monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", Provider)
    monkeypatch.setattr(chat, "stream_chat_completion_text", fake_stream)
    return calls


def test_ask_streams_saves_and_dedupes_context(make_client, fake_ai) -> None:
    client = make_client(ai_chat_router)
    question_block = "1. 单选题：1+1=?\nA. 1\nB. 2\n答案：B"
    first = client.post(
        "/api/v1/quiz-ai-chat/ask",
        json={
            "message": "为什么选 B？",
            "question_id": 7,
            "palace_id": 3,
            "palace_title": "算术",
            "question_stem": "1+1=?",
            "attachments": [
                {"kind": "question", "text": question_block},
                {"kind": "mindmap", "label": "宫殿导图：算术", "text": "算术\n- 加法"},
            ],
        },
    )
    assert first.status_code == 200
    events = _events(first.text)
    assert [name for name, _ in events] == ["meta", "delta", "delta", "done"]
    thread_id = events[0][1]["thread"]["id"]
    assert events[-1][1]["message"]["content"] == "第一段第二段"
    sent = fake_ai[0]
    assert sent[0]["role"] == "system"
    assert "1+1=?" in sent[1]["content"] and "宫殿导图：算术" in sent[1]["content"]
    assert "【我的问题】\n为什么选 B？" in sent[1]["content"]

    # 追问：同样的题目块不再重复发送，但历史里的第一轮仍然带着它。
    second = client.post(
        "/api/v1/quiz-ai-chat/ask",
        json={
            "thread_id": thread_id,
            "message": "A 错在哪？",
            "attachments": [{"kind": "question", "text": question_block}],
        },
    )
    meta = _events(second.text)[0][1]
    assert meta["user_message"]["attachments"][0]["repeated"] is True
    follow = fake_ai[1]
    assert [m["role"] for m in follow] == ["system", "user", "assistant", "user"]
    assert follow[-1]["content"] == "A 错在哪？"

    detail = client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant", "user", "assistant"]
    assert detail["title"] == "为什么选 B？"
    assert detail["palace_title"] == "算术"

    listed = client.get("/api/v1/quiz-ai-chat/threads", params={"question_id": 7}).json()
    assert listed["total"] == 1 and listed["items"][0]["message_count"] == 4
    assert client.get("/api/v1/quiz-ai-chat/threads", params={"q": "A 错在"}).json()["total"] == 1
    assert client.get("/api/v1/quiz-ai-chat/threads", params={"q": "不存在的词"}).json()["total"] == 0


def test_failed_reply_is_saved_and_retry_replaces_it(make_client, fake_ai, monkeypatch) -> None:
    client = make_client(ai_chat_router)

    def broken(**_):
        yield "半截"
        raise OpenAICompatibleHttpError(status_code=500, request_url="http://x", response_body="secret")

    monkeypatch.setattr(chat, "stream_chat_completion_text", broken)
    res = client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲", "question_id": 1})
    events = _events(res.text)
    assert events[-1][0] == "error"
    assert "secret" not in events[-1][1]["detail"]
    thread_id = events[0][1]["thread"]["id"]
    messages = client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()["messages"]
    assert messages[-1]["status"] == "error" and messages[-1]["content"] == "半截"

    monkeypatch.setattr(chat, "stream_chat_completion_text", lambda **_: iter(["好了"]))
    retried = client.post("/api/v1/quiz-ai-chat/ask", json={"thread_id": thread_id, "retry": True})
    assert _events(retried.text)[-1][0] == "done"
    messages = client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()["messages"]
    assert [(m["role"], m["status"]) for m in messages] == [("user", "done"), ("assistant", "done")]
    assert messages[-1]["content"] == "好了"


def test_validation_and_delete(make_client, fake_ai) -> None:
    client = make_client(ai_chat_router)
    assert client.post("/api/v1/quiz-ai-chat/ask", json={"message": "  "}).status_code == 400
    assert client.post("/api/v1/quiz-ai-chat/ask", json={"message": "x", "thread_id": "missing"}).status_code == 404

    ids = []
    for qid in (1, 1, 2):
        res = client.post("/api/v1/quiz-ai-chat/ask", json={"message": "问", "question_id": qid})
        ids.append(_events(res.text)[0][1]["thread"]["id"])
    assert client.delete(f"/api/v1/quiz-ai-chat/threads/{ids[0]}").json()["deleted"] == 1
    assert client.post("/api/v1/quiz-ai-chat/threads/delete", json={"question_id": 1}).json()["deleted"] == 1
    assert client.post("/api/v1/quiz-ai-chat/threads/delete", json={}).status_code == 400
    assert client.post("/api/v1/quiz-ai-chat/threads/delete", json={"all": True}).json()["deleted"] == 1
    assert client.get("/api/v1/quiz-ai-chat/threads").json()["total"] == 0


def test_stop_keeps_partial_and_only_stop_stops(session_factory, fake_ai, monkeypatch) -> None:
    """后台生成：浏览器断开不影响；点停止立刻以「已停止」保存已生成的部分。"""
    import threading

    gate = threading.Event()

    def slow(**_):
        yield "第一段"
        gate.wait(5)
        yield "不该出现"

    monkeypatch.setattr(chat, "stream_chat_completion_text", slow)
    session = session_factory()
    plan = chat.prepare_ask(session, ai_chat_router.SettingsAiRuntimeProvider(session), {"message": "停一下"})
    session.close()
    job = jobs.start(plan, session_factory, friendly_error=str)
    listener = job.iter_events(heartbeat=0.05)
    seen = []
    for event, _payload in listener:
        seen.append(event)
        if event == "delta":
            break
    listener.close()  # browser went away: the job must keep running
    assert jobs.is_live(plan.assistant_message_id)
    assert jobs.live_job_for_thread(plan.thread_id) is job

    message = jobs.stop(plan.assistant_message_id, session_factory)
    gate.set()
    assert message is not None and message["status"] == "stopped" and message["content"] == "第一段"
    assert not jobs.is_live(plan.assistant_message_id)
    # A reattach after stopping replays to the end and finishes with the stopped message.
    replay = list(job.iter_events(heartbeat=0.05))
    assert replay[-1][0] == "done" and replay[-1][1]["message"]["status"] == "stopped"
    assert all(payload.get("text") != "不该出现" for _, payload in replay)
    check = session_factory()
    detail = chat.get_thread(check, plan.thread_id)
    assert detail["messages"][-1]["status"] == "stopped"
    assert detail["messages"][-1]["content"] == "第一段"
    check.close()
    assert jobs.stop(plan.assistant_message_id, session_factory) is None


def test_reattach_stop_endpoint_and_busy_thread(make_client, fake_ai, monkeypatch) -> None:
    client = make_client(ai_chat_router)
    events = _events(client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"}).text)
    meta = events[0][1]
    message_id = meta["assistant_message_id"]
    # Finished jobs stay replayable for a while, so a late reattach still gets the answer.
    replay = _events(client.get(f"/api/v1/quiz-ai-chat/replies/{message_id}/stream").text)
    assert replay[-1][0] == "done" and replay[-1][1]["message"]["content"] == "第一段第二段"
    assert client.get("/api/v1/quiz-ai-chat/replies/999999/stream").status_code == 404
    assert client.post(f"/api/v1/quiz-ai-chat/replies/{message_id}/stop").json()["stopped"] is False
    detail = client.get(f"/api/v1/quiz-ai-chat/threads/{meta['thread']['id']}").json()
    assert detail["messages"][-1]["live"] is False

    monkeypatch.setattr(jobs, "live_job_for_thread", lambda thread_id: object())
    busy = client.post("/api/v1/quiz-ai-chat/ask", json={"thread_id": meta["thread"]["id"], "message": "再问"})
    assert busy.status_code == 409 and "停止" in busy.json()["detail"]


def test_progress_events_and_reasoning(make_client, fake_ai, monkeypatch) -> None:
    def thinking_stream(*, stream_metadata=None, **_):
        stream_metadata["on_reasoning"]("先想一想")
        yield "答案"

    monkeypatch.setattr(chat, "stream_chat_completion_text", thinking_stream)
    client = make_client(ai_chat_router)
    events = _events(client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"}).text, progress=True)
    names = [name for name, _ in events]
    assert names[0] == "meta" and names[-1] == "done"
    stages = [payload["stage"] for name, payload in events if name == "status"]
    assert stages == ["connecting", "thinking", "writing"]
    assert ("thinking", {"text": "先想一想"}) in events


def test_empty_reply_is_an_error(make_client, fake_ai, monkeypatch) -> None:
    monkeypatch.setattr(chat, "stream_chat_completion_text", lambda **_: iter([]))
    client = make_client(ai_chat_router)
    events = _events(client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"}).text)
    assert events[-1][0] == "error" and "没有返回任何内容" in events[-1][1]["detail"]


def test_friendly_errors_explain_the_reason() -> None:
    from memory_anki.infrastructure.llm import OpenAICompatibleNetworkError

    body = json.dumps({"error": {"message": "model gpt-x not found for key sk-abcdef123456"}})
    detail = ai_chat_router._friendly_error(
        OpenAICompatibleHttpError(status_code=404, request_url="http://x", response_body=body)
    )
    assert "HTTP 404" in detail and "模型名" in detail and "gpt-x not found" in detail
    assert "sk-abcdef123456" not in detail
    timeout = ai_chat_router._friendly_error(OpenAICompatibleNetworkError(request_url="u", reason="timed out"))
    assert "超时" in timeout
    secret = ai_chat_router._friendly_error(
        OpenAICompatibleHttpError(status_code=401, request_url="u", response_body='{"message":"bad key k3y"}'),
        secret="k3y",
    )
    assert "k3y" not in secret and "密钥" in secret


def test_append_to_analysis(make_client, session_factory) -> None:
    session = session_factory()
    palace = Palace(title="宫殿")
    session.add(palace)
    session.flush()
    question = PalaceQuizQuestion(palace_id=palace.id, question_type="short_answer", analysis="原解析")
    session.add(question)
    session.commit()
    qid = question.id
    session.close()

    client = make_client(ai_chat_router)
    res = client.post("/api/v1/quiz-ai-chat/append-analysis", json={"question_id": qid, "text": "补充点"})
    assert res.json()["analysis"] == "原解析\n\n【AI 问答补充】\n补充点"
    assert (
        client.post("/api/v1/quiz-ai-chat/append-analysis", json={"question_id": 99999, "text": "x"}).status_code
        == 404
    )
    assert (
        client.post("/api/v1/quiz-ai-chat/append-analysis", json={"question_id": qid, "text": " "}).status_code == 400
    )


def test_gemini_protocol_streams_plain_text(make_client, fake_ai, monkeypatch) -> None:
    """Gemini 协议（gpt-6.1-sol 所在中转站）按纯文本流式返回，不要求 JSON。"""
    runtime = SimpleNamespace(
        protocol="gemini",
        base_url="http://x",
        api_key="k",
        model="gpt-6.1-sol",
        supports_temperature=True,
        thinking_enabled=False,
        extra_payload={},
        prompt_override="",
    )

    class Provider:
        def __init__(self, session):
            pass

        def resolve(self):
            return runtime

    seen: dict = {}

    def fake_gemini(**kwargs):
        seen.update(kwargs)
        yield "流"
        yield "式"

    monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", Provider)
    monkeypatch.setattr(chat, "stream_gemini_text", fake_gemini)
    client = make_client(ai_chat_router)
    events = _events(client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"}).text)
    assert [name for name, _ in events] == ["meta", "delta", "delta", "done"]
    assert events[-1][1]["message"]["model"] == "gpt-6.1-sol"
    assert events[-1][1]["message"]["content"] == "流式"
    assert seen["response_mime_type"] is None  # chat answers are prose, not JSON
    assert "讲讲" in seen["prompt"]


def test_unconfigured_ai_is_a_clear_400(make_client, session_factory) -> None:
    client = make_client(ai_chat_router)
    res = client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"})
    assert res.status_code == 400
    assert "设置" in res.json()["detail"]


def test_stream_gemini_text_parses_sse_and_falls_back(monkeypatch) -> None:
    import io
    import urllib.error

    from memory_anki.infrastructure.llm import gemini_compatible as gem

    frames = [
        b'data: {"candidates":[{"content":{"parts":[{"text":"think","thought":true},{"text":"A"}]}}]}\n',
        b"\n",
        b'data: {"candidates":[{"content":{"parts":[{"text":"B"}]}}]}\n',
    ]

    class FakeResponse(io.BytesIO):
        def __iter__(self):
            return iter(frames)

    urls: list[str] = []

    def fake_open(request, timeout=0):
        urls.append(request.full_url)
        return FakeResponse(b"")

    monkeypatch.setattr(gem.urllib.request, "urlopen", fake_open)
    kwargs = dict(
        base_url="http://relay",
        api_key="k",
        model="m",
        instruction="i",
        prompt="p",
        thinking=False,
        response_mime_type=None,
    )
    assert list(gem.stream_gemini_text(**kwargs)) == ["A", "B"]
    assert urls[0].endswith(":streamGenerateContent?alt=sse")

    def no_stream(request, timeout=0):
        raise urllib.error.HTTPError(request.full_url, 404, "nf", {}, None)

    monkeypatch.setattr(gem.urllib.request, "urlopen", no_stream)
    monkeypatch.setattr(gem, "call_gemini_text", lambda **_: "整段")
    assert list(gem.stream_gemini_text(**kwargs)) == ["整段"]
