"""The one AI model the app uses (刷题流：补漏/预习出题 + AI 问).

There is deliberately no model registry, no per-feature model choice and no
prompt catalog: settings hold a single relay endpoint + key + model name, and
every AI call resolves to that.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(frozen=True, slots=True)
class ResolvedAiRuntime:
    model: str
    # "gemini" (generateContent format) or "openai" (chat/completions format)
    protocol: str
    api_key: str
    base_url: str
    thinking_enabled: bool = False
    supports_temperature: bool = True
    extra_payload: dict[str, Any] | None = None
    prompt_override: str | None = None


class AiRuntimeProvider(Protocol):
    """Resolve the configured AI runtime without exposing settings internals."""

    def resolve(self) -> ResolvedAiRuntime: ...
