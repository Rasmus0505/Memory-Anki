import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from memory_anki.infrastructure.llm.gemini_compatible import build_gemini_request
from memory_anki.modules.quiz.application import ai_remediation_generation as generation


def provider(model="qwen-plus"):
    runtime = SimpleNamespace(
        model=model,
        provider="qwen",
        api_key="test-key",
        base_url="https://relay.example",
        extra_payload={"enable_thinking": True},
        prompt_override=None,
        supports_temperature=True,
        thinking_enabled=True,
        protocol="gemini" if model.startswith("gemini") else "openai",
    )
    return SimpleNamespace(normalize_options=lambda value: value, resolve=Mock(return_value=runtime))


def test_generation_reuses_config_and_has_no_history(monkeypatch):
    call = Mock(return_value="[]")
    monkeypatch.setattr(generation, "call_chat_completion_text", call)
    configured = provider()
    assert generation.generate_remediation(configured, prompt="first palace") == "[]"
    assert generation.generate_remediation(configured, prompt="next palace") == "[]"
    assert call.call_args.kwargs["messages"][-1]["content"] == "next palace"
    assert len(call.call_args.kwargs["messages"]) == 2
    assert call.call_args.kwargs["config"].api_key == "test-key"
    assert call.call_args.kwargs["extra_payload"] == {"enable_thinking": True, "reasoning_effort": "medium"}


@pytest.mark.parametrize("prompt", ["", "x" * 120001], ids=["empty", "oversized"])
def test_generation_bounds_context(prompt):
    configured = provider()
    with pytest.raises(ValueError):
        generation.generate_remediation(configured, prompt=prompt)
    configured.resolve.assert_not_called()


def test_gemini_routing_and_native_effort(monkeypatch):
    call = Mock(return_value="[]")
    monkeypatch.setattr(generation, "call_gemini_text", call)
    generation.generate_remediation(provider("gemini-3-pro-preview"), prompt="palace", reasoning_effort="high")
    assert call.call_args.kwargs["effort"] == "high"
    request = build_gemini_request(
        base_url="https://relay.example",
        api_key="test-key",
        model="gemini-3-pro-preview",
        instruction="system",
        prompt="palace",
        thinking=True,
        effort="high",
    )
    assert request.full_url == "https://relay.example/v1beta/models/gemini-3-pro-preview:generateContent"
    payload = json.loads(request.data)
    assert payload["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "high"}
    assert "reasoning_effort" not in payload


def test_openai_explicit_effort(monkeypatch):
    call = Mock(return_value="[]")
    monkeypatch.setattr(generation, "call_chat_completion_text", call)
    generation.generate_remediation(provider(), prompt="palace", reasoning_effort="high")
    assert call.call_args.kwargs["extra_payload"]["reasoning_effort"] == "high"


def test_gemini_25_budget():
    request = build_gemini_request(
        base_url="https://relay.example/v1beta",
        api_key="test-key",
        model="gemini-2.5-flash",
        instruction="system",
        prompt="palace",
        thinking=True,
        effort="medium",
    )
    assert json.loads(request.data)["generationConfig"]["thinkingConfig"] == {"thinkingBudget": 8192}


@pytest.mark.parametrize(
    "status, phrase",
    [(401, "认证失败"), (403, "拒绝访问"), (429, "请求受限"), (502, "上游不可用"), (500, "服务状态")],
)
def test_gemini_errors_are_safe_and_actionable(monkeypatch, status, phrase):
    import io
    import urllib.error

    from memory_anki.infrastructure.llm import gemini_compatible as gateway

    failure = urllib.error.HTTPError(
        "https://secret.example?key=secret", status, "private upstream body", {}, io.BytesIO(b"credential secret")
    )
    call = Mock(side_effect=failure)
    monkeypatch.setattr(gateway.urllib.request, "urlopen", call)
    with pytest.raises(gateway.GeminiUpstreamError) as caught:
        gateway.call_gemini_text(
            base_url="https://relay.example",
            api_key="test-key",
            model="gemini-3-pro",
            instruction="system",
            prompt="tiny",
            thinking=False,
        )
    assert phrase in str(caught.value)
    assert str(status) in str(caught.value)
    assert "secret" not in str(caught.value)
    assert "https:" not in str(caught.value)
    call.assert_called_once()


def test_chosen_route_and_off_effort_reach_the_runtime(monkeypatch):
    """每次生成前在弹窗里选的线路和「不思考」要真的传到运行时，而不是被默认值顶掉。"""
    call = Mock(return_value="[]")
    monkeypatch.setattr(generation, "call_chat_completion_text", call)
    configured = provider()
    runtime = configured.resolve()
    configured.resolve_all = Mock(return_value=[runtime])
    route = {"provider_id": "p1", "key_id": "k1", "model": "qwen-plus"}
    generation.generate_remediation(configured, prompt="palace", reasoning_effort="off", route=route)
    assert configured.resolve_all.call_args.kwargs == {"route": route, "effort": None}
    assert "reasoning_effort" not in call.call_args.kwargs["extra_payload"]
    assert generation.clean_route({"provider_id": "p1", "key_id": "", "model": "m"}) is None
