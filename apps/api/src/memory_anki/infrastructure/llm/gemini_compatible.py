"""Native Gemini generateContent adapter for configured relay endpoints."""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request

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
                         response_mime_type: str | None = 'application/json') -> urllib.request.Request:
    base = base_url.rstrip('/')
    if not base.endswith(('/v1beta', '/v1')):
        base += '/v1beta'
    model = model.removeprefix('models/')
    generation: dict = {}
    if response_mime_type:
        generation['responseMimeType'] = response_mime_type
    if model.startswith('gemini-3'):
        if effort == 'medium' and 'pro' in model:
            raise ValueError('Gemini 3 Pro 只支持低或高思考强度。')
        if thinking:
            generation['thinkingConfig'] = {'thinkingLevel': effort or 'high'}
        elif 'flash' in model:
            generation['thinkingConfig'] = {'thinkingLevel': 'minimal'}
        else:
            # Gemini 3 Pro cannot disable thinking.
            generation['thinkingConfig'] = {'thinkingLevel': 'low'}
    elif model.startswith('gemini-2.5'):
        generation['thinkingConfig'] = {'thinkingBudget': (
            {'low': 1024, 'medium': 8192, 'high': 24576}.get(effort or '', -1)
            if thinking else (128 if 'pro' in model else 0)
        )}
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
    except (urllib.error.URLError, TimeoutError, UnicodeDecodeError, json.JSONDecodeError, OSError) as exc:
        raise OpenAICompatibleError('Gemini 请求失败，请检查中转站与模型配置。') from exc
    if not isinstance(body, dict):
        raise OpenAICompatibleProtocolError('Gemini 响应格式异常。')
    candidates = body.get('candidates') or []
    parts = (candidates[0].get('content') or {}).get('parts', []) if candidates else []
    text = ''.join(str(part.get('text') or '') for part in parts if not part.get('thought'))
    if not text.strip():
        raise OpenAICompatibleProtocolError('Gemini 没有返回题目，可能触发安全拦截或响应格式异常。')
    return text
