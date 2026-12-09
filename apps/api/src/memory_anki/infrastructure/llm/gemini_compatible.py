"""Native Gemini generateContent adapter for configured relay endpoints."""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterator

from .openai_compatible import OpenAICompatibleError, OpenAICompatibleProtocolError


class GeminiUpstreamError(OpenAICompatibleError):
    """Only fixed safe messages may cross the API boundary."""

    def __init__(self, status_code: int):
        self.status_code = status_code
        messages = {
            401: "Gemini 中转站认证失败（401），请在设置中检查 API 密钥。",
            403: "Gemini 中转站拒绝访问（403），请联系中转站管理员确认账户与模型权限；已停止请求。",
            429: "Gemini 中转站请求受限（429），请检查额度或稍后手动重试。",
            502: "Gemini 中转站上游不可用（502），请联系中转站管理员检查上游访问权限或服务状态；已停止请求。",
        }
        super().__init__(messages.get(status_code, f"Gemini 中转站请求失败（HTTP {status_code}），请检查模型与服务状态。"))


def build_gemini_request(*, base_url: str, api_key: str, model: str,
                         instruction: str, prompt: str, thinking: bool,
                         effort: str | None = None,
                         include_thoughts: bool = False,
                         response_mime_type: str | None = 'application/json') -> urllib.request.Request:
    base = base_url.rstrip('/')
    if not base.endswith(('/v1beta', '/v1')):
        base += '/v1beta'
    model = model.removeprefix('models/')
    generation: dict = {}
    if response_mime_type:
        generation['responseMimeType'] = response_mime_type
    if model.startswith(('gemini-3', 'gemini-4')):
        if effort == 'medium' and 'pro' in model and model.startswith('gemini-3'):
            raise ValueError('Gemini 3 Pro 只支持低或高思考强度。')
        if thinking:
            thinking_cfg: dict = {'thinkingLevel': effort or 'high'}
            if include_thoughts:
                thinking_cfg['includeThoughts'] = True
            generation['thinkingConfig'] = thinking_cfg
        elif 'flash' in model:
            generation['thinkingConfig'] = {'thinkingLevel': 'minimal'}
        else:
            # Gemini 3 Pro cannot disable thinking.
            generation['thinkingConfig'] = {'thinkingLevel': 'low'}
    elif model.startswith('gemini-2.5'):
        thinking_cfg = {'thinkingBudget': (
            {'low': 1024, 'medium': 8192, 'high': 24576}.get(effort or '', -1)
            if thinking else (128 if 'pro' in model else 0)
        )}
        if thinking and include_thoughts:
            thinking_cfg['includeThoughts'] = True
        generation['thinkingConfig'] = thinking_cfg
    elif effort:
        raise ValueError('这个 Gemini 模型不支持设置思考强度。')
    body = {'systemInstruction': {'parts': [{'text': instruction}]},
            'contents': [{'role': 'user', 'parts': [{'text': prompt}]}],
            'generationConfig': generation}
    return urllib.request.Request(
        f'{base}/models/{urllib.parse.quote(model, safe="-._")}:generateContent',
        data=json.dumps(body, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'x-goog-api-key': api_key}, method='POST',
    )


def call_gemini_text(*, timeout: int = 180, **kwargs) -> str:
    request = build_gemini_request(**kwargs)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(10_000_001)
            if len(raw) > 10_000_000:
                raise OpenAICompatibleProtocolError('Gemini 响应体过大。')
            body = json.loads(raw.decode('utf-8'))
    except urllib.error.HTTPError as exc:
        # Never read or forward provider bodies, request URLs, headers, or secrets.
        raise GeminiUpstreamError(exc.code) from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise OpenAICompatibleError(f'Gemini 请求失败：{_network_reason(exc, timeout)}。') from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise OpenAICompatibleError('Gemini 返回的内容不是合法 JSON，请检查中转站地址是否正确。') from exc
    if not isinstance(body, dict):
        raise OpenAICompatibleProtocolError('Gemini 响应格式异常。')
    candidates = body.get('candidates') or []
    parts = (candidates[0].get('content') or {}).get('parts', []) if candidates else []
    text = ''.join(str(part.get('text') or '') for part in parts if not part.get('thought'))
    if not text.strip():
        raise OpenAICompatibleProtocolError('Gemini 没有返回题目，可能触发安全拦截或响应格式异常。')
    return text


def _gemini_thought_parts(body: object) -> str:
    if not isinstance(body, dict):
        return ''
    candidates = body.get('candidates') or []
    parts = (candidates[0].get('content') or {}).get('parts', []) if candidates else []
    return ''.join(str(part.get('text') or '') for part in parts if part.get('thought'))


def _gemini_text_parts(body: object) -> str:
    if not isinstance(body, dict):
        return ''
    candidates = body.get('candidates') or []
    parts = (candidates[0].get('content') or {}).get('parts', []) if candidates else []
    return ''.join(str(part.get('text') or '') for part in parts if not part.get('thought'))


def _network_reason(exc: BaseException, timeout: int) -> str:
    if isinstance(exc, TimeoutError) or isinstance(getattr(exc, 'reason', None), TimeoutError):
        return f'等了 {timeout} 秒中转站都没有回应（超时）'
    reason = getattr(exc, 'reason', None) or exc
    text = str(reason).strip() or exc.__class__.__name__
    return f'连不上中转站（{text[:120]}）'


def stream_gemini_text(*, timeout: int = 180, on_thought: Callable[[str], None] | None = None,
                       on_status: Callable[[str], None] | None = None, **kwargs) -> Iterator[str]:
    """Stream plain text via ``streamGenerateContent?alt=sse``.

    Relays that do not offer the streaming endpoint (HTTP 400/404/405) fall back
    to one non-streaming call; a relay that answers with a whole JSON body
    instead of SSE frames is read as one chunk. ``on_thought`` receives thought
    parts when the model streams them; ``on_status('waiting_full')`` tells the
    caller the answer will arrive in one piece.
    """
    base_request = build_gemini_request(include_thoughts=on_thought is not None, **kwargs)
    request = urllib.request.Request(
        base_request.full_url.replace(':generateContent', ':streamGenerateContent') + '?alt=sse',
        data=base_request.data,
        headers=dict(base_request.header_items()),
        method='POST',
    )
    try:
        response = urllib.request.urlopen(request, timeout=timeout)
    except urllib.error.HTTPError as exc:
        if exc.code in {400, 404, 405, 501}:
            if on_status is not None:
                on_status('waiting_full')
            yield call_gemini_text(timeout=timeout, **kwargs)
            return
        raise GeminiUpstreamError(exc.code) from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise OpenAICompatibleError(f'Gemini 请求失败：{_network_reason(exc, timeout)}。') from exc
    produced = False
    fallback: list[str] = []
    try:
        with response:
            for raw_line in response:
                line = raw_line.decode('utf-8', errors='ignore').strip()
                if not line.startswith('data:'):
                    if line:
                        fallback.append(line)
                    continue
                payload = line[5:].strip()
                if not payload or payload == '[DONE]':
                    continue
                try:
                    body = json.loads(payload)
                except json.JSONDecodeError:
                    continue
                if on_thought is not None:
                    thought = _gemini_thought_parts(body)
                    if thought:
                        on_thought(thought)
                text = _gemini_text_parts(body)
                if text:
                    produced = True
                    yield text
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        if produced:
            raise OpenAICompatibleError('Gemini 回答到一半连接断了，已保存收到的部分，可以点重试。') from exc
        raise OpenAICompatibleError(f'Gemini 请求失败：{_network_reason(exc, timeout)}。') from exc
    if produced:
        return
    try:
        body = json.loads(''.join(fallback)) if fallback else None
    except json.JSONDecodeError:
        body = None
    chunks = body if isinstance(body, list) else [body]
    text = ''.join(_gemini_text_parts(chunk) for chunk in chunks)
    if not text.strip():
        raise OpenAICompatibleProtocolError('Gemini 没有返回内容，可能触发安全拦截或响应格式异常。')
    yield text
