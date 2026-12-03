"""The AI runtime the app uses (刷题流：补漏/预习出题 + AI 问).

Settings hold an ordered list of relays (中转站); each relay is one endpoint +
key + model. The first healthy relay answers; when it fails the next one takes
over automatically. There is still no per-feature model choice and no prompt
catalog — every AI call resolves to the same ordered chain.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Protocol

logger = logging.getLogger(__name__)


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
    # Which provider/key this runtime came from (shown in call logs / fallback notes).
    relay_id: str = ""
    relay_name: str = ""
    # Thinking level: off | low | medium | high (``thinking_enabled`` == effort != off).
    effort: str = "off"


class AiRuntimeProvider(Protocol):
    """Resolve the configured AI runtime without exposing settings internals.

    Providers may also implement ``resolve_all()`` (ordered fallback chain) and
    ``record_call(entry)`` (call log); callers go through :func:`runtime_chain`
    and :func:`record_call` so simple test fakes with only ``resolve`` still work.
    """

    def resolve(self) -> ResolvedAiRuntime: ...


class AiAllRelaysFailed(Exception):
    """Every relay in the chain failed; ``errors`` keeps (relay name, exception) in order."""

    def __init__(self, errors: list[tuple[str, BaseException]]):
        self.errors = errors
        names = "、".join(name or "中转站" for name, _ in errors)
        last = errors[-1][1] if errors else None
        super().__init__(f"已依次尝试 {len(errors)} 个中转站（{names}）都失败了。最后一个的原因：{last}")


def runtime_chain(
    provider: Any, *, route: dict[str, Any] | None = None, effort: str | None = None
) -> list[ResolvedAiRuntime]:
    """Ordered runtimes to try. ``route``/``effort`` = what the user picked for this call
    (provider / key / model, thinking level); providers that can't honour them ignore them."""
    resolve_all = getattr(provider, "resolve_all", None)
    if callable(resolve_all):
        chain = list(resolve_all(route=route, effort=effort) if (route or effort) else resolve_all())
        if chain:
            return chain
    return [provider.resolve()]


def record_call(provider: Any, **entry: Any) -> None:
    record = getattr(provider, "record_call", None)
    if not callable(record):
        return
    try:
        record(entry)
    except Exception:  # noqa: BLE001 - logging must never break an AI call
        logger.debug("ai call log write failed", exc_info=True)


def relay_label(runtime: Any) -> str:
    return str(getattr(runtime, "relay_name", "") or getattr(runtime, "relay_id", "") or "中转站")
