from __future__ import annotations

import json
import random
import time
import urllib.error
import urllib.request
from collections.abc import Generator
from dataclasses import dataclass
from typing import Any

DEFAULT_PROTOCOL_ERROR_MESSAGE = "模型返回内容格式异常。"
DEFAULT_EMPTY_RESPONSE_MESSAGE = "模型返回内容为空。"


@dataclass(frozen=True, slots=True)
class OpenAICompatibleChatConfig:
    api_key: str
    base_url: str
    model: str
    temperature: float | None = 0.0
    timeout_seconds: float = 90.0
    max_retries: int = 2
    retry_backoff_seconds: float = 1.0


class OpenAICompatibleError(RuntimeError):
    pass


class OpenAICompatibleProtocolError(OpenAICompatibleError):
    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        request_id: str | None = None,
        raw_frame: str | None = None,
        partial_response: str = "",
    ) -> None:
        self.code = code
        self.request_id = request_id
        self.raw_frame = raw_frame
        self.partial_response = partial_response
        super().__init__(message)


class OpenAICompatibleHttpError(OpenAICompatibleError):
    def __init__(
        self,
        *,
        status_code: int,
        request_url: str,
        response_body: str,
        retry_after_seconds: float | None = None,
    ):
        self.status_code = status_code
        self.request_url = request_url
        self.response_body = response_body
        self.retry_after_seconds = retry_after_seconds
        super().__init__(f"HTTP {status_code}")

    @property
    def is_auth_error(self) -> bool:
        return self.status_code in {401, 403}

    @property
    def is_rate_limited(self) -> bool:
        return self.status_code == 429


class OpenAICompatibleNetworkError(OpenAICompatibleError):
    def __init__(self, *, request_url: str, reason: str):
        self.request_url = request_url
        self.reason = reason
        super().__init__(reason)


def build_chat_completions_url(base_url: str) -> str:
    return f"{base_url.rstrip('/')}/chat/completions"


def _open_chat_completion(
    *,
    config: OpenAICompatibleChatConfig,
    payload: dict[str, Any],
    accept_sse: bool = False,
) -> Any:
    """POST the payload once. Raises the client's own error types.

    Extracted so the streaming and non-streaming paths share one definition of
    "which status codes retry": they previously carried two copies of this call and
    its two error translations, which is the kind of pair that drifts apart.
    """
    request_url = build_chat_completions_url(config.base_url)
    request = urllib.request.Request(
        request_url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=_build_headers(config.api_key, accept_sse=accept_sse),
        method="POST",
    )
    try:
        return urllib.request.urlopen(request, timeout=config.timeout_seconds)
    except urllib.error.HTTPError as exc:
        raise _build_http_error(exc, request_url) from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise _build_network_error(exc, request_url) from exc


def _run_with_retries(
    *,
    config: OpenAICompatibleChatConfig,
    payload: dict[str, Any],
    accept_sse: bool = False,
) -> Generator[Any, None, None]:
    """Yield the first successful attempt's open response, sleeping between failures.

    A generator so the streaming caller can keep its response open across the
    yielded frames (`yield from`) while the non-streaming caller just takes the
    first one. Each attempt is yielded at most once, so nothing is retried after
    its body has started being consumed — which is what makes
    "retry before the stream starts, never after" hold for both callers.

    Retryable failures are the transport errors and the retryable HTTP statuses;
    anything else (auth, 4xx contract errors) propagates immediately.
    """
    max_retries = max(0, config.max_retries)
    for attempt in range(max_retries + 1):
        retry_after_seconds: float | None = None
        try:
            yield _open_chat_completion(
                config=config, payload=payload, accept_sse=accept_sse
            )
            return
        except OpenAICompatibleHttpError as error:
            if attempt >= max_retries or not _should_retry_http_status(error.status_code):
                raise
            retry_after_seconds = error.retry_after_seconds
        except OpenAICompatibleError:
            if attempt >= max_retries:
                raise
        _sleep_before_retry(
            attempt,
            config.retry_backoff_seconds,
            retry_after_seconds=retry_after_seconds,
        )
    raise AssertionError("unreachable retry loop state")


def extract_message_content_text(content: Any, *, strip: bool = True) -> str:
    """Text of a message ``content``. Streaming chunks must pass ``strip=False``:
    a chunk that is just a newline (or ends with one) is real answer formatting."""
    if isinstance(content, list):
        text_parts: list[str] = []
        for item in content:
            if not isinstance(item, dict):
                continue
            item_type = item.get("type")
            if item_type in {"text", "output_text"} and isinstance(item.get("text"), str):
                text_parts.append(item["text"])
                continue
            if item_type == "text_delta" and isinstance(item.get("text"), str):
                text_parts.append(item["text"])
        joined = "\n".join(part for part in text_parts if part)
        return joined.strip() if strip else joined
    if isinstance(content, str):
        return content.strip() if strip else content
    return ""


def extract_message_reasoning_text(message: Any) -> str:
    if not isinstance(message, dict):
        return ""
    reasoning_content = message.get("reasoning_content")
    if isinstance(reasoning_content, str):
        return reasoning_content.strip()
    return ""


def extract_chat_completion_stream_delta(
    payload_text: str,
    *,
    protocol_error_message: str = DEFAULT_PROTOCOL_ERROR_MESSAGE,
) -> str:
    try:
        payload = json.loads(payload_text)
    except json.JSONDecodeError as exc:
        raise OpenAICompatibleProtocolError(protocol_error_message) from exc

    try:
        choice = payload["choices"][0]
    except (KeyError, IndexError, TypeError) as exc:
        raise OpenAICompatibleProtocolError(protocol_error_message) from exc

    delta = choice.get("delta")
    if isinstance(delta, dict):
        text = extract_message_content_text(delta.get("content"), strip=False)
        if text:
            return text

    message = choice.get("message")
    if isinstance(message, dict):
        content_text = extract_message_content_text(message.get("content"))
        if content_text:
            return content_text
        return extract_message_reasoning_text(message)

    return ""


def extract_chat_completion_text_from_body(
    response_body: str,
    *,
    protocol_error_message: str = DEFAULT_PROTOCOL_ERROR_MESSAGE,
    empty_response_message: str = DEFAULT_EMPTY_RESPONSE_MESSAGE,
) -> str:
    try:
        parsed = json.loads(response_body)
        message = parsed["choices"][0]["message"]
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise OpenAICompatibleProtocolError(protocol_error_message) from exc

    content_text = extract_message_content_text(message.get("content"))
    if not content_text:
        content_text = extract_message_reasoning_text(message)
    if not content_text:
        raise OpenAICompatibleProtocolError(empty_response_message)
    return content_text.strip()


def parse_chat_completion_stream(
    response: Any,
    *,
    protocol_error_message: str = DEFAULT_PROTOCOL_ERROR_MESSAGE,
    empty_response_message: str = DEFAULT_EMPTY_RESPONSE_MESSAGE,
    metadata: dict[str, Any] | None = None,
) -> Generator[str, None, str]:
    saw_stream_payload = False
    accumulated_text = ""
    fallback_chunks: list[str] = []
    for raw_line in response:
        if isinstance(raw_line, bytes):
            line = raw_line.decode("utf-8", errors="ignore")
        else:
            line = str(raw_line)
        stripped = line.strip()
        if not stripped:
            continue
        if not stripped.startswith("data:"):
            fallback_chunks.append(line)
            continue
        payload_text = stripped[5:].strip()
        if not payload_text:
            continue
        saw_stream_payload = True
        if payload_text == "[DONE]":
            break
        if metadata is not None:
            metadata["last_raw_frame"] = payload_text
        try:
            payload = json.loads(payload_text)
        except json.JSONDecodeError as exc:
            raise OpenAICompatibleProtocolError(
                protocol_error_message,
                raw_frame=payload_text,
                partial_response=accumulated_text,
            ) from exc
        if not isinstance(payload, dict):
            raise OpenAICompatibleProtocolError(
                protocol_error_message,
                raw_frame=payload_text,
                partial_response=accumulated_text,
            )
        error_payload = payload.get("error")
        if isinstance(error_payload, dict):
            code = str(error_payload.get("code") or payload.get("code") or "").strip() or None
            request_id = str(
                error_payload.get("request_id")
                or payload.get("request_id")
                or payload.get("id")
                or ""
            ).strip() or None
            message = str(error_payload.get("message") or payload.get("message") or protocol_error_message).strip()
            raise OpenAICompatibleProtocolError(
                message,
                code=code,
                request_id=request_id,
                raw_frame=payload_text,
                partial_response=accumulated_text,
            )
        if metadata is not None:
            usage = payload.get("usage")
            if isinstance(usage, dict):
                metadata["usage"] = dict(usage)
            request_id = str(payload.get("request_id") or payload.get("id") or "").strip()
            if request_id:
                metadata["request_id"] = request_id
        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            continue
        choice = choices[0]
        if not isinstance(choice, dict):
            continue
        finish_reason = choice.get("finish_reason")
        if finish_reason and metadata is not None:
            metadata["finish_reason"] = str(finish_reason)
        on_reasoning = metadata.get("on_reasoning") if metadata is not None else None
        if callable(on_reasoning):
            delta = choice.get("delta")
            if isinstance(delta, dict):
                reasoning = (
                    delta.get("reasoning_content")
                    or delta.get("reasoning")
                    or delta.get("thinking")
                    or delta.get("reasoning_text")
                )
                if isinstance(reasoning, str) and reasoning:
                    on_reasoning(reasoning)
        delta_text = extract_chat_completion_stream_delta(
            payload_text,
            protocol_error_message=protocol_error_message,
        )
        if not delta_text:
            continue
        accumulated_text += delta_text
        yield delta_text

    if not saw_stream_payload:
        fallback_body = "".join(fallback_chunks)
        if hasattr(response, "read"):
            try:
                trailing = response.read()
            except Exception:
                trailing = b""
            if isinstance(trailing, bytes):
                fallback_body += trailing.decode("utf-8", errors="ignore")
            elif trailing:
                fallback_body += str(trailing)
        if not fallback_body.strip():
            raise OpenAICompatibleProtocolError(empty_response_message)
        return extract_chat_completion_text_from_body(
            fallback_body,
            protocol_error_message=protocol_error_message,
            empty_response_message=empty_response_message,
        )

    if not accumulated_text.strip():
        raise OpenAICompatibleProtocolError(empty_response_message)
    if metadata is not None:
        metadata["partial_response"] = accumulated_text
    if metadata is not None and metadata.get("finish_reason") == "length":
        raise OpenAICompatibleProtocolError(
            "模型输出因长度限制被截断。",
            code="output_truncated",
            request_id=str(metadata.get("request_id") or "") or None,
            raw_frame=str(metadata.get("last_raw_frame") or "") or None,
            partial_response=accumulated_text,
        )
    return accumulated_text.strip()


def call_chat_completion_text(
    *,
    config: OpenAICompatibleChatConfig,
    messages: list[dict[str, Any]],
    response_format: dict[str, Any] | None = None,
    extra_payload: dict[str, Any] | None = None,
    stream: bool = False,
) -> str:
    if stream:
        generator = stream_chat_completion_text(
            config=config,
            messages=messages,
            response_format=response_format,
            extra_payload=extra_payload,
        )
        while True:
            try:
                next(generator)
            except StopIteration as exc:
                return exc.value

    payload = _build_payload(
        config=config,
        messages=messages,
        response_format=response_format,
        extra_payload=extra_payload,
        stream=False,
    )
    for response in _run_with_retries(config=config, payload=payload):
        with response:
            response_body = response.read().decode("utf-8", errors="ignore")
        return extract_chat_completion_text_from_body(response_body)
    raise AssertionError("unreachable retry loop state")


def stream_chat_completion_text(
    *,
    config: OpenAICompatibleChatConfig,
    messages: list[dict[str, Any]],
    response_format: dict[str, Any] | None = None,
    extra_payload: dict[str, Any] | None = None,
    stream_metadata: dict[str, Any] | None = None,
) -> Generator[str, None, str]:
    payload = _build_payload(
        config=config,
        messages=messages,
        response_format=response_format,
        extra_payload=extra_payload,
        stream=True,
    )
    for response in _run_with_retries(config=config, payload=payload, accept_sse=True):
        try:
            return (yield from parse_chat_completion_stream(response, metadata=stream_metadata))
        finally:
            response.close()
    raise AssertionError("unreachable retry loop state")


def _build_payload(
    *,
    config: OpenAICompatibleChatConfig,
    messages: list[dict[str, Any]],
    response_format: dict[str, Any] | None,
    extra_payload: dict[str, Any] | None,
    stream: bool,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "model": config.model,
        "messages": messages,
    }
    if config.temperature is not None:
        payload["temperature"] = config.temperature
    if stream:
        payload["stream"] = True
    if response_format is not None:
        payload["response_format"] = response_format
    if extra_payload:
        payload.update(extra_payload)
    return payload


def _build_headers(api_key: str, *, accept_sse: bool = False) -> dict[str, str]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if accept_sse:
        headers["Accept"] = "text/event-stream"
    return headers


def _build_http_error(exc: urllib.error.HTTPError, request_url: str) -> OpenAICompatibleHttpError:
    retry_after_seconds: float | None = None
    retry_after = exc.headers.get("Retry-After") if exc.headers else None
    if retry_after:
        try:
            retry_after_seconds = max(0.0, float(retry_after))
        except (TypeError, ValueError):
            retry_after_seconds = None
    return OpenAICompatibleHttpError(
        status_code=exc.code,
        request_url=request_url,
        response_body=exc.read().decode("utf-8", errors="ignore"),
        retry_after_seconds=retry_after_seconds,
    )


def _build_network_error(exc: BaseException, request_url: str) -> OpenAICompatibleNetworkError:
    return OpenAICompatibleNetworkError(
        request_url=request_url,
        reason=str(getattr(exc, "reason", exc)) or exc.__class__.__name__,
    )


def _should_retry_http_status(status_code: int) -> bool:
    return status_code in {408, 409, 429} or 500 <= status_code <= 599


def _sleep_before_retry(
    attempt: int,
    base_seconds: float,
    *,
    retry_after_seconds: float | None = None,
) -> None:
    if retry_after_seconds is not None:
        delay = retry_after_seconds
    else:
        exponential = max(0.0, base_seconds) * (2**attempt)
        delay = exponential + random.uniform(0.0, max(0.05, exponential * 0.25))
    if delay > 0:
        time.sleep(delay)
