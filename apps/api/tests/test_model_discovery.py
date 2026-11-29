import io
import json
from unittest.mock import patch

import pytest

from memory_anki.infrastructure.llm.model_discovery import discover_models


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


def test_gemini_discovery_uses_native_header_and_strips_prefix():
    body = {"models": [{"name": "models/gemini-test", "displayName": "Gemini Test"}, {"name": "models/gemini-test"}, {"name": 3}]}
    with patch("urllib.request.OpenerDirector.open", return_value=Response(json.dumps(body).encode())) as call:
        assert discover_models(base_url="https://example.test", api_key="secret", protocol="gemini") == [{"id": "gemini-test", "display_name": "Gemini Test"}]
        request = call.call_args.args[0]
        assert request.full_url == "https://example.test/v1beta/models"
        assert request.get_header("X-goog-api-key") == "secret"
        assert request.get_header("Authorization") is None


def test_openai_discovery_uses_bearer_and_existing_version_path():
    with patch("urllib.request.OpenerDirector.open", return_value=Response(b'{"data":[{"id":"upstream-model"}]}')) as call:
        assert discover_models(base_url="https://example.test/v1/", api_key="secret", protocol="openai")[0]["id"] == "upstream-model"
        request = call.call_args.args[0]
        assert request.full_url == "https://example.test/v1/models"
        assert request.get_header("Authorization") == "Bearer secret"


def test_discovery_rejects_wrong_structure_and_does_not_echo_remote_data():
    with patch("urllib.request.OpenerDirector.open", return_value=Response(b'{"error":"secret remote body"}')):
        with pytest.raises(ValueError, match="有效模型列表") as error:
            discover_models(base_url="https://example.test/v1", api_key="secret", protocol="openai")
        assert "secret" not in str(error.value)
