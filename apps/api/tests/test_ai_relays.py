"""AI 设置：多个中转站（有先后顺序、失败自动换备用）、拉取模型列表、调用记录，以及 AI 问的风格/学习位置。"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.infrastructure.llm import OpenAICompatibleHttpError
from memory_anki.modules.quiz.application import ai_question_chat as chat
from memory_anki.modules.quiz.application import ai_remediation_generation as generation
from memory_anki.modules.quiz.presentation import ai_chat_router
from memory_anki.modules.settings.application import ai_settings
from memory_anki.modules.settings.infrastructure import ai_call_log
from memory_anki.modules.settings.presentation import router as settings_router
from memory_anki.platform.application import AiAllRelaysFailed, ResolvedAiRuntime


@pytest.fixture(autouse=True)
def _fresh_log():
    ai_call_log.clear()
    yield
    ai_call_log.clear()


@pytest.fixture()
def client(make_client):
    return make_client(settings_router)


def _runtime(name: str, model: str = "m", protocol: str = "openai") -> ResolvedAiRuntime:
    return ResolvedAiRuntime(
        model=model,
        protocol=protocol,
        api_key=f"key-{name}",
        base_url=f"https://{name}.example",
        relay_id=name,
        relay_name=name,
    )


class ChainProvider:
    def __init__(self, *names: str):
        self.chain = [_runtime(name) for name in names]
        self.records: list[dict] = []

    def resolve(self):
        return self.chain[0]

    def resolve_all(self):
        return list(self.chain)

    def record_call(self, entry):
        self.records.append(entry)


def _provider(pid, keys, **extra):
    return {"id": pid, "name": pid, "base_url": f"https://{pid}.example", "protocol": "openai", "keys": keys, **extra}


def _key(kid, secret, models, **extra):
    return {"id": kid, "name": kid, "api_key": secret, "models": models, **extra}


class TestProviderSettings:
    def test_legacy_single_relay_becomes_first_provider_key(self, client, db_session):
        for key, value in {
            "ai.base_url": "https://old.example/v1beta",
            "ai.api_key": "sk-old-secret-9999",
            "ai.model": "gpt-6.1-sol",
            "ai.protocol": "gemini",
        }.items():
            db_session.add(Config(key=key, value=value))
        db_session.commit()
        body = client.get("/api/v1/settings/ai").json()
        assert len(body["providers"]) == 1
        key = body["providers"][0]["keys"][0]
        assert key["api_key_hint"] == "9999" and key["models"] == ["gpt-6.1-sol"]
        assert body["configured"] is True and body["default_route"]["model"] == "gpt-6.1-sol"
        assert "sk-old-secret" not in json.dumps(body)

    def test_keys_of_one_provider_serve_different_models(self, client, db_session):
        saved = client.put(
            "/api/v1/settings/ai",
            json={
                "providers": [
                    _provider(
                        "p",
                        [
                            _key("k1", "sk-aaaa-1111", ["fast", "shared"]),
                            _key("k2", "sk-bbbb-2222", ["deep", "shared"]),
                        ],
                    )
                ],
                "default_effort": "low",
            },
        ).json()
        assert saved["default_effort"] == "low"
        models = [(r["key_id"], r["model"]) for r in saved["routes"]]
        assert models == [("k1", "fast"), ("k1", "shared"), ("k2", "deep"), ("k2", "shared")]
        assert all(r["key_name"] for r in saved["routes"])  # several keys: picker shows which one
        # Resaving without resending secrets keeps them attached to their key.
        resaved = client.put(
            "/api/v1/settings/ai",
            json={
                "providers": [
                    _provider(
                        "p",
                        [
                            {"id": "k2", "models": ["deep"]},
                            {"id": "k1", "models": ["fast"]},
                        ],
                    )
                ]
            },
        ).json()
        assert [k["api_key_hint"] for k in resaved["providers"][0]["keys"]] == ["2222", "1111"]

    def test_default_route_and_chain_prefers_same_model_elsewhere(self, client, db_session):
        client.put(
            "/api/v1/settings/ai",
            json={
                "providers": [
                    _provider("a", [_key("k1", "sk-aaaa-1111", ["shared", "solo"])]),
                    _provider("b", [_key("k1", "sk-bbbb-2222", ["shared"]), _key("k2", "sk-cccc-3333", ["other"])]),
                ],
                "default_route": {"provider_id": "b", "key_id": "k2", "model": "other"},
            },
        )
        pick = {"provider_id": "a", "key_id": "k1", "model": "shared"}
        chain = ai_settings.resolve_ai_runtime_chain(db_session, pick, "high")
        assert [(r.relay_id, r.model) for r in chain] == [("a:k1", "shared"), ("b:k1", "shared"), ("b:k2", "other")]
        assert {r.effort for r in chain} == {"high"} and chain[0].thinking_enabled is True
        # An unknown pick falls back to the default route; default effort applies.
        chain = ai_settings.resolve_ai_runtime_chain(db_session, {"provider_id": "x", "key_id": "y", "model": "z"})
        assert chain[0].relay_id == "b:k2" and chain[0].effort == "off" and chain[0].thinking_enabled is False

    def test_disabled_provider_key_or_missing_secret_are_skipped(self, client, db_session):
        saved = client.put(
            "/api/v1/settings/ai",
            json={
                "providers": [
                    _provider("a", [_key("k1", "sk-aaaa-1111", ["m"])], enabled=False),
                    _provider("b", [_key("k1", "sk-bbbb-2222", ["m"], enabled=False), _key("k2", "", ["m"])]),
                ]
            },
        ).json()
        assert saved["configured"] is False and saved["routes"] == []
        with pytest.raises(ai_settings.AiSettingsError):
            ai_settings.resolve_ai_runtime_chain(db_session)

    def test_rejects_bad_values(self, client):
        put = lambda body: client.put("/api/v1/settings/ai", json=body).status_code  # noqa: E731
        assert put({"providers": [{"base_url": "nope"}]}) == 400
        assert put({"providers": [{"protocol": "anthropic"}]}) == 400
        assert put({"providers": [{"keys": [{"models": "x"}]}]}) == 400
        assert put({"providers": [{}] * 9}) == 400
        assert put({"providers": [{"keys": [{}] * 9}]}) == 400
        assert put({"default_effort": "extreme"}) == 400

    def test_model_list_uses_saved_key_for_draft(self, client, monkeypatch):
        client.put("/api/v1/settings/ai", json={"providers": [_provider("a", [_key("k1", "sk-aaaa-1111", [])])]})
        seen = {}

        def fake_discover(*, base_url, api_key, protocol):
            seen.update(base_url=base_url, api_key=api_key, protocol=protocol)
            return [{"id": "zeta", "display_name": "zeta"}, {"id": "Alpha", "display_name": "Alpha"}]

        monkeypatch.setattr(ai_settings, "discover_models", fake_discover)
        body = client.post(
            "/api/v1/settings/ai/models",
            json={
                "provider_id": "a",
                "key_id": "k1",
                "base_url": "https://draft.example",
            },
        ).json()
        assert [item["id"] for item in body["items"]] == ["Alpha", "zeta"]
        assert seen == {"base_url": "https://draft.example", "api_key": "sk-aaaa-1111", "protocol": "openai"}

    def test_model_list_without_key_explains(self, client):
        res = client.post("/api/v1/settings/ai/models", json={"base_url": "https://x.example"})
        assert res.status_code == 400 and "密钥" in res.json()["detail"]

    def test_connection_test_per_key_is_logged(self, client, monkeypatch):
        client.put("/api/v1/settings/ai", json={"providers": [_provider("a", [_key("k1", "sk-aaaa-1111", ["m"])])]})
        monkeypatch.setattr(ai_settings, "call_chat_completion_text", lambda **_: "你好")
        body = client.post("/api/v1/settings/ai/test", json={"provider_id": "a", "key_id": "k1", "model": "m"}).json()
        assert body["ok"] is True
        logs = client.get("/api/v1/settings/ai/logs").json()
        assert logs["items"][0]["scene"] == "test" and logs["items"][0]["relay"] == "a"
        assert client.delete("/api/v1/settings/ai/logs").json()["deleted"] == 1
        assert client.get("/api/v1/settings/ai/logs").json()["total"] == 0


class TestRemediationFallback:
    def test_next_relay_answers_when_first_fails(self, monkeypatch):
        calls = []

        def fake_call(*, config, messages, extra_payload=None):
            calls.append(config.base_url)
            if "first" in config.base_url:
                raise OpenAICompatibleHttpError(503, "busy")
            return '{"q": []}'

        monkeypatch.setattr(generation, "call_chat_completion_text", fake_call)
        provider = ChainProvider("first", "second")
        assert (
            generation.generate_remediation(provider, prompt="palace", scene="preview", label="预习 · 宫")
            == '{"q": []}'
        )
        assert calls == ["https://first.example", "https://second.example"]
        assert [(r["relay"], r["ok"], r["attempt"]) for r in provider.records] == [
            ("first", False, 1),
            ("second", True, 2),
        ]
        assert provider.records[1]["scene"] == "preview" and provider.records[1]["label"] == "预习 · 宫"

    def test_all_relays_failing_reports_each(self, monkeypatch):
        def fake_call(**_):
            raise OpenAICompatibleHttpError(502, "down")

        monkeypatch.setattr(generation, "call_chat_completion_text", fake_call)
        with pytest.raises(AiAllRelaysFailed) as caught:
            generation.generate_remediation(ChainProvider("a", "b"), prompt="palace")
        assert [name for name, _ in caught.value.errors] == ["a", "b"]

    def test_empty_reply_counts_as_failure(self, monkeypatch):
        replies = iter(["", '{"q": [1]}'])
        monkeypatch.setattr(generation, "call_chat_completion_text", lambda **_: next(replies))
        assert generation.generate_remediation(ChainProvider("a", "b"), prompt="palace") == '{"q": [1]}'


def _events(text: str) -> list[tuple[str, dict]]:
    out = []
    for block in text.split("\n\n"):
        lines = [line for line in block.splitlines() if line]
        if lines:
            out.append((lines[0].removeprefix("event: "), json.loads(lines[1].removeprefix("data: "))))
    return out


@pytest.fixture()
def chat_client(make_client, monkeypatch, test_engine):
    with test_engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
    monkeypatch.setattr(ai_chat_router, "RUN_JOBS_INLINE", True)
    return make_client(ai_chat_router)


class TestAskFallbackAndStyle:
    def test_switches_relay_before_any_text_and_logs(self, chat_client, monkeypatch):
        provider = ChainProvider("first", "second")
        monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", lambda session: provider)
        systems = []

        def fake_stream(*, config, messages, **_):
            systems.append(messages[0]["content"])
            if "first" in config.base_url:
                raise OpenAICompatibleHttpError(429, "quota")
            yield "备用答案"

        monkeypatch.setattr(chat, "stream_chat_completion_text", fake_stream)
        res = chat_client.post(
            "/api/v1/quiz-ai-chat/ask",
            json={
                "message": "为什么选B",
                "style": "detailed",
                "location": {"subject": "教育学", "chapter": "教育与社会", "palace": "教育的社会制约"},
            },
        )
        events = _events(res.text)
        assert ("status", "switching") in [(name, data.get("stage")) for name, data in events]
        assert events[-1][0] == "done" and events[-1][1]["message"]["content"] == "备用答案"
        assert "教育学考研辅导老师" in systems[0]
        assert "教育学 › 教育与社会 › 教育的社会制约" in systems[0]
        assert "讲透" in systems[0]
        assert "::: 块名" not in systems[0]
        assert [(r["relay"], r["ok"]) for r in provider.records] == [("first", False), ("second", True)]

    def test_all_relays_failing_lists_reasons_without_keys(self, chat_client, monkeypatch):
        provider = ChainProvider("first", "second")
        monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", lambda session: provider)

        def fake_stream(*, config, **_):
            raise OpenAICompatibleHttpError(401, json.dumps({"error": {"message": f"bad {config.api_key}"}}))
            yield ""  # pragma: no cover

        monkeypatch.setattr(chat, "stream_chat_completion_text", fake_stream)
        events = _events(chat_client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"}).text)
        name, data = events[-1]
        assert name == "error"
        assert "试了 2 个中转站" in data["detail"] and "first" in data["detail"] and "second" in data["detail"]
        assert "key-first" not in data["detail"] and "key-second" not in data["detail"]

    def test_balanced_is_default_style(self):
        prompt = chat.build_system_prompt()
        assert "自然" in prompt and "考研辅导老师" in prompt
        assert "当前所在位置" not in prompt
        assert "简洁" in chat.build_system_prompt(style="concise")

    def test_single_relay_fake_provider_still_works(self, chat_client, monkeypatch):
        runtime = SimpleNamespace(
            protocol="openai",
            base_url="http://x",
            api_key="k",
            model="fake",
            supports_temperature=True,
            thinking_enabled=False,
            extra_payload={},
            prompt_override="",
        )
        monkeypatch.setattr(
            ai_chat_router, "SettingsAiRuntimeProvider", lambda session: SimpleNamespace(resolve=lambda: runtime)
        )
        monkeypatch.setattr(chat, "stream_chat_completion_text", lambda **_: iter(["好"]))
        events = _events(chat_client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲"}).text)
        assert events[-1][0] == "done"


def test_ask_passes_picked_route_and_effort(chat_client, monkeypatch):
    seen = {}

    class Provider:
        def resolve_all(self, route=None, effort=None):
            seen.update(route=route, effort=effort)
            return [_runtime("a")]

        def resolve(self):
            return _runtime("a")

    monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", lambda session: Provider())
    monkeypatch.setattr(chat, "stream_chat_completion_text", lambda **_: iter(["好"]))
    pick = {"provider_id": "a", "key_id": "k1", "model": "m"}
    events = _events(
        chat_client.post("/api/v1/quiz-ai-chat/ask", json={"message": "讲讲", "route": pick, "effort": "high"}).text
    )
    assert events[-1][0] == "done" and seen == {"route": pick, "effort": "high"}


def test_ask_looks_up_subject_and_chapter_from_palace(chat_client, monkeypatch, db_session):
    from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject
    from memory_anki.infrastructure.db._tables.palaces import Palace

    subject = Subject(name="教育心理学")
    db_session.add(subject)
    db_session.flush()
    chapter = Chapter(subject_id=subject.id, name="学习理论")
    db_session.add(chapter)
    db_session.flush()
    palace = Palace(title="建构主义", primary_chapter_id=chapter.id)
    db_session.add(palace)
    db_session.commit()
    seen = {}
    provider = ChainProvider("a")
    monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", lambda session: provider)

    def fake_stream(*, config, messages, **_):
        seen["system"] = messages[0]["content"]
        yield "好"

    monkeypatch.setattr(chat, "stream_chat_completion_text", fake_stream)
    chat_client.post(
        "/api/v1/quiz-ai-chat/ask", json={"message": "讲讲", "palace_id": palace.id, "palace_title": "建构主义"}
    )
    assert "教育心理学 › 学习理论 › 建构主义" in seen["system"]


def test_streamed_chunks_keep_newlines_and_spaces():
    """每个流式片段都不能被 strip：只有换行的片段、以换行结尾的片段都是排版的一部分。"""
    from memory_anki.infrastructure.llm import parse_chat_completion_stream

    chunks = ["## 标题", "\n", "- 一", "\n\n", "- 二 ", "**粗**"]
    frames = [
        ("data: " + json.dumps({"choices": [{"delta": {"content": text}}]}, ensure_ascii=False) + "\n").encode()
        for text in chunks
    ]
    stream = parse_chat_completion_stream(iter([*frames, b"data: [DONE]\n"]))
    got = []
    try:
        while True:
            got.append(next(stream))
    except StopIteration as done:
        final = done.value
    assert "".join(got) == "".join(chunks) == "## 标题\n- 一\n\n- 二 **粗**"
    assert final == "".join(chunks).strip()


class TestMessageActions:
    def _ask(self, client, monkeypatch, **body):
        provider = ChainProvider("a")
        monkeypatch.setattr(ai_chat_router, "SettingsAiRuntimeProvider", lambda session: provider)
        seen = body.pop("_seen", None)

        def fake_stream(*, config, messages, **_):
            if seen is not None:
                seen.append(messages)
            yield f"答{len(messages)}"

        monkeypatch.setattr(chat, "stream_chat_completion_text", fake_stream)
        return _events(client.post("/api/v1/quiz-ai-chat/ask", json=body).text)

    def test_edit_rewinds_and_resends_keeping_context(self, chat_client, monkeypatch):
        first = self._ask(
            chat_client,
            monkeypatch,
            message="问一",
            attachments=[{"kind": "question", "label": "题目+选项", "text": "1+1=?"}],
        )
        thread_id = first[0][1]["thread"]["id"]
        self._ask(chat_client, monkeypatch, thread_id=thread_id, message="问二")
        detail = chat_client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()
        assert [m["role"] for m in detail["messages"]] == ["user", "assistant", "user", "assistant"]
        first_user_id = detail["messages"][0]["id"]
        seen: list = []
        events = self._ask(
            chat_client,
            monkeypatch,
            thread_id=thread_id,
            message="改写的问一",
            edit_message_id=first_user_id,
            _seen=seen,
        )
        assert events[-1][0] == "done"
        detail = chat_client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()
        assert [m["content"] for m in detail["messages"] if m["role"] == "user"] == ["改写的问一"]
        assert len(detail["messages"]) == 2  # 后面的「问二」和两条旧回答都撤掉了
        assert "1+1=?" in seen[0][1]["content"]  # 沿用原来的题目背景

    def test_edit_rejects_assistant_or_unknown_message(self, chat_client, monkeypatch):
        first = self._ask(chat_client, monkeypatch, message="问一")
        thread_id = first[0][1]["thread"]["id"]
        assistant_id = chat_client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()["messages"][1]["id"]
        res = chat_client.post(
            "/api/v1/quiz-ai-chat/ask", json={"thread_id": thread_id, "message": "x", "edit_message_id": assistant_id}
        )
        assert res.status_code == 400
        res = chat_client.post(
            "/api/v1/quiz-ai-chat/ask", json={"thread_id": thread_id, "message": "x", "edit_message_id": 999999}
        )
        assert res.status_code == 400

    def test_withdraw_removes_message_and_everything_after(self, chat_client, monkeypatch):
        first = self._ask(chat_client, monkeypatch, message="问一")
        thread_id = first[0][1]["thread"]["id"]
        self._ask(chat_client, monkeypatch, thread_id=thread_id, message="问二")
        messages = chat_client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()["messages"]
        res = chat_client.delete(f"/api/v1/quiz-ai-chat/messages/{messages[2]['id']}").json()
        assert res == {"thread_id": thread_id, "deleted": 2, "thread_deleted": False}
        assert len(chat_client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").json()["messages"]) == 2
        # 撤回第一条：对话里什么都不剩，整段对话一起删除
        res = chat_client.delete(f"/api/v1/quiz-ai-chat/messages/{messages[0]['id']}").json()
        assert res["thread_deleted"] is True
        assert chat_client.get(f"/api/v1/quiz-ai-chat/threads/{thread_id}").status_code == 404
        assert chat_client.delete(f"/api/v1/quiz-ai-chat/messages/{messages[0]['id']}").status_code == 404
