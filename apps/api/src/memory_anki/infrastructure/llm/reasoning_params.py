"""Model-aware thinking / reasoning effort parameter mapping for OpenAI-compatible relays.

Different model families on OpenAI-compatible relays use different fields to
control (and especially to *disable*) chain-of-thought reasoning:
- Omitting ``reasoning_effort`` when the user selects ``off`` causes hybrid
  reasoning models (e.g. ``glm-5.3-flashx``, ``gpt-6.1-sol``, ``qwen3``) to
  fall back to their heavy default thinking mode instead of turning it off.
- Sending an unsupported value (such as ``reasoning_effort="none"`` on a model
  that does not recognize it) can return HTTP 400; callers can inspect
  :func:`is_unsupported_param_error` and retry with :func:`strip_reasoning_params`.
"""

from __future__ import annotations

from typing import Any

from .openai_compatible import OpenAICompatibleHttpError

REASONING_PAYLOAD_KEYS = ("reasoning_effort", "thinking", "enable_thinking", "reasoning")
_PARAM_ERROR_HINTS = (
    "reasoning_effort",
    "reasoning effort",
    "enable_thinking",
    "thinking",
    "stream_options",
    "unsupported parameter",
    "unknown parameter",
    "extra_forbidden",
)


def _model_family(model: str) -> str:
    lower = (model or "").strip().lower()
    if "/" in lower:
        lower = lower.rsplit("/", 1)[-1]
    if lower.startswith(("glm-", "glm4", "glm5", "chatglm")):
        return "glm"
    if lower.startswith(("qwen", "qwq")):
        return "qwen"
    if lower.startswith("deepseek"):
        return "deepseek"
    if lower.startswith(("gpt-5", "gpt-6", "o1", "o3", "o4")):
        return "openai_reasoning"
    if lower.startswith("claude"):
        return "claude"
    return "generic"


def build_openai_reasoning_payload(
    *,
    model: str,
    effort: str,
    base_extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build OpenAI-compatible extra payload fields for ``effort`` (off|low|medium|high)."""
    payload = dict(base_extra or {})
    level = effort if effort in ("off", "low", "medium", "high") else "off"
    family = _model_family(model)

    if level == "off":
        payload.pop("reasoning_effort", None)
        payload.pop("reasoning", None)
        if family in ("glm", "deepseek"):
            # Unified OpenAI relays honour reasoning_effort="none"; native GLM/DeepSeek relays honour thinking/enable_thinking.
            payload["reasoning_effort"] = "none"
            payload["thinking"] = {"type": "disabled"}
            payload["enable_thinking"] = False
        elif family == "qwen":
            payload["enable_thinking"] = False
        elif family == "openai_reasoning":
            payload["reasoning_effort"] = "none"
        elif family == "claude":
            payload["thinking"] = {"type": "disabled"}
        else:
            if "enable_thinking" in payload:
                payload["enable_thinking"] = False
        return payload

    payload["reasoning_effort"] = level
    if family == "qwen":
        payload["enable_thinking"] = True
    elif family == "claude":
        budget = {"low": 2048, "medium": 8192, "high": 20480}[level]
        payload["thinking"] = {"type": "enabled", "budget_tokens": budget}
    else:
        payload.pop("thinking", None)
    return payload


def strip_reasoning_params(payload: dict[str, Any] | None) -> dict[str, Any] | None:
    """Remove reasoning control fields for graceful 400 fallback on strict relays."""
    if not payload:
        return None
    cleaned = {k: v for k, v in payload.items() if k not in REASONING_PAYLOAD_KEYS and k != "stream_options"}
    return cleaned or None


def is_unsupported_param_error(exc: BaseException) -> bool:
    """True when an OpenAI-compatible HTTP 400 looks like a rejected reasoning/stream parameter."""
    if not isinstance(exc, OpenAICompatibleHttpError) or exc.status_code != 400:
        return False
    body = (exc.response_body or "").lower()
    return any(hint in body for hint in _PARAM_ERROR_HINTS)


def supports_temperature_for_model(model: str, *, default: bool = True) -> bool:
    if not default:
        return False
    lower = (model or "").strip().lower()
    if "/" in lower:
        lower = lower.rsplit("/", 1)[-1]
    return not lower.startswith(("o1", "o3", "o4"))


def extract_usage_tokens(usage: Any) -> dict[str, int]:
    """Normalize prompt / completion / reasoning token counts from OpenAI usage dicts."""
    if not isinstance(usage, dict):
        return {}
    out: dict[str, int] = {}
    for key in ("prompt_tokens", "completion_tokens", "total_tokens"):
        val = usage.get(key)
        if isinstance(val, int) and val >= 0:
            out[key] = val
    details = usage.get("completion_tokens_details")
    if isinstance(details, dict):
        rtok = details.get("reasoning_tokens")
        if isinstance(rtok, int) and rtok >= 0:
            out["reasoning_tokens"] = rtok
    return out
