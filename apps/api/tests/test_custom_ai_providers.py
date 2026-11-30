from unittest.mock import patch

from memory_anki.modules.settings.application.ai_model_registry import resolve_scenario_runtime
from memory_anki.modules.settings.presentation import router as settings_router
from memory_anki.platform.application import AiRuntimeOptions
from support import RouterTestCase


class CustomAiProviderTests(RouterTestCase):
    ROUTER_MODULES = (settings_router,)

    def create_provider(self, key="custom_relay", protocol="gemini"):
        response = self.client.put("/api/v1/settings/ai-models", json={"provider_updates": {
            key: {"label": "Relay", "protocol": protocol,
                  "base_url": "https://relay.example/v1beta", "api_key": "secret-test-key-12345"}
        }})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def create_model(self, provider="custom_relay", key="relay-local"):
        response = self.client.post("/api/v1/settings/ai-models/models", json={
            "key": key, "api_model": "gemini-upstream", "provider": provider,
            "display_name": "Relay Model", "model_type": "llm", "has_vision": True,
            "supports_thinking": True, "supports_temperature": True,
        })
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_secrets_are_private_and_model_routes_protocol(self):
        payload = self.create_provider()
        self.assertNotIn("secret-test-key-12345", str(payload))
        for route in ("/api/v1/settings", "/api/v1/settings/review"):
            self.assertNotIn("secret-test-key-12345", self.client.get(route).text)
        payload = self.create_model()
        model = next(m for m in payload["models"] if m["key"] == "relay-local")
        self.assertEqual(model["api_model"], "gemini-upstream")
        self.assertEqual(model["protocol"], "gemini")
        with self.SessionLocal() as session:
            runtime = resolve_scenario_runtime(session, "quiz_remediation", ai_options=AiRuntimeOptions(model="relay-local"))
            self.assertEqual((runtime.provider, runtime.protocol, runtime.model), ("custom_relay", "gemini", "gemini-upstream"))
            self.assertEqual(runtime.api_key, "secret-test-key-12345")
            self.assertIsNone(runtime.extra_payload)
        with patch("memory_anki.modules.settings.application.ai_model_registry_admin.call_gemini_text", return_value="OK") as call:
            response = self.client.post("/api/v1/settings/ai-models/providers/custom_relay/test")
            self.assertTrue(response.json()["ok"], response.text)
            self.assertEqual(call.call_args.kwargs["model"], "gemini-upstream")

    def test_delete_guard_then_clear_and_delete(self):
        self.create_provider()
        self.create_model()
        response = self.client.put("/api/v1/settings/ai-models", json={"provider_updates": {"custom_relay": {"delete": True}}})
        self.assertEqual(response.status_code, 400)
        cleared = self.client.put("/api/v1/settings/ai-models", json={"clear_all_api_keys": True}).json()
        self.assertFalse(next(p for p in cleared["providers"] if p["key"] == "custom_relay")["has_api_key"])
        self.assertEqual(self.client.delete("/api/v1/settings/ai-models/models/relay-local").status_code, 200)
        response = self.client.put("/api/v1/settings/ai-models", json={"provider_updates": {"custom_relay": {"delete": True}}})
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("custom_relay", [p["key"] for p in response.json()["providers"]])

    def test_independent_relays_allow_same_upstream_model(self):
        self.create_provider()
        self.create_provider("custom_second", "openai")
        self.create_model()
        payload = self.create_model("custom_second", "second-local")
        self.assertEqual(len([m for m in payload["models"] if m.get("api_model") == "gemini-upstream"]), 2)

    def test_invalid_url_is_rejected(self):
        response = self.client.put("/api/v1/settings/ai-models", json={"provider_updates": {
            "custom_bad": {"label": "Bad", "base_url": "https://relay.example/?key=secret", "protocol": "gemini"}
        }})
        self.assertEqual(response.status_code, 400)

    def test_native_gemini_is_only_eligible_for_remediation(self):
        self.create_provider()
        payload = self.create_model()
        for scene in payload["scenes"]:
            candidates = [model["key"] for model in scene["available_models"]]
            self.assertEqual("relay-local" in candidates, scene["key"] == "quiz_remediation")
        for category in payload["categories"]:
            self.assertNotIn("relay-local", [model["key"] for model in category["available_models"]])
        rejected = self.client.put("/api/v1/settings/ai-models", json={"scene_updates": {
            "peg_association_suggestions": {"default_model": "relay-local"}
        }})
        self.assertEqual(rejected.status_code, 400)
        accepted = self.client.put("/api/v1/settings/ai-models", json={"scene_updates": {
            "quiz_remediation": {"default_model": "relay-local", "reasoning_effort": "high"}
        }})
        self.assertEqual(accepted.status_code, 200)
        quiz_scene = next(s for s in accepted.json()["scenes"] if s["key"] == "quiz_remediation")
        self.assertEqual(quiz_scene["reasoning_effort"], "high")
        invalid = self.client.put("/api/v1/settings/ai-models", json={"scene_updates": {
            "quiz_remediation": {"reasoning_effort": "ultra"}
        }})
        self.assertEqual(invalid.status_code, 400)
