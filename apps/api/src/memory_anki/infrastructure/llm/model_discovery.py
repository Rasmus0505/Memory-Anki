"""Single-request discovery using the provider's documented model-list protocol."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any


def discover_models(*, base_url: str, api_key: str, protocol: str) -> list[dict[str, str]]:
    base = base_url.rstrip("/")
    if protocol == "gemini" and not base.endswith(("/v1beta", "/v1")):
        base += "/v1beta"
    headers = {"Accept": "application/json"}
    if protocol == "gemini":
        headers["x-goog-api-key"] = api_key
    else:
        headers["Authorization"] = f"Bearer {api_key}"
    request = urllib.request.Request(f"{base}/models", headers=headers, method="GET")
    try:
        # Never follow an upstream redirect with credential headers.
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl):
                return None

        opener = urllib.request.build_opener(NoRedirect())
        with opener.open(request, timeout=20) as response:
            raw = response.read(2_000_001)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise ValueError("获取模型列表失败，请检查协议、地址与密钥。") from exc
    if len(raw) > 2_000_000:
        raise ValueError("模型列表响应过大。")
    try:
        payload: Any = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise ValueError("获取模型列表失败，请检查协议、地址与密钥。") from exc
    rows = payload.get("models" if protocol == "gemini" else "data") if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        raise ValueError("服务商未返回有效模型列表。")
    result = []
    seen = set()
    for row in rows[:2000]:
        if not isinstance(row, dict):
            continue
        model_id = row.get("name" if protocol == "gemini" else "id")
        if not isinstance(model_id, str) or not model_id.strip():
            continue
        model_id = model_id.removeprefix("models/").strip()
        if len(model_id) > 300 or model_id in seen:
            continue
        seen.add(model_id)
        label = row.get("displayName") if protocol == "gemini" else model_id
        result.append({"id": model_id, "display_name": str(label or model_id)[:300]})
    return result
