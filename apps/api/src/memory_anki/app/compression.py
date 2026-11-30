"""响应压缩（gzip），纯 ASGI。

为什么不用 Starlette 自带的 GZipMiddleware：这个版本会把 text/event-stream 也压缩并缓冲，
实时推送（学习会话直播、AI 任务进度）就会卡住不动。这里只压缩白名单里的文本类型，
在响应头那一刻就决定压不压；不压的原样流式透传。

- 前端打包文件（带 hash 的 /assets/...）不会变：压缩结果按路径+ETag 缓存在内存里，只压一次。
- 太小的响应不压（省 CPU，压了也不划算）。
"""

from __future__ import annotations

import gzip
from collections import OrderedDict

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

COMPRESSIBLE = (
    "application/json",
    "text/html",
    "text/css",
    "text/plain",
    "text/javascript",
    "application/javascript",
    "application/manifest+json",
    "image/svg+xml",
)
MIN_SIZE = 1024
LEVEL = 6
ASSET_CACHE_LIMIT = 96


class CompressionMiddleware:
    def __init__(self, app: ASGIApp, *, min_size: int = MIN_SIZE) -> None:
        self.app = app
        self.min_size = min_size
        self._assets: OrderedDict[tuple[str, str], bytes] = OrderedDict()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        accept = Headers(scope=scope).get("accept-encoding", "")
        if "gzip" not in accept.lower():
            await self.app(scope, receive, send)
            return
        path = str(scope.get("path") or "")
        state: dict[str, object] = {"start": None, "compress": False, "chunks": []}

        async def wrapped(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = Headers(raw=message.get("headers") or [])
                ctype = headers.get("content-type", "").split(";")[0].strip().lower()
                length = headers.get("content-length")
                eligible = (
                    ctype in COMPRESSIBLE
                    and "content-encoding" not in headers
                    and int(message.get("status") or 200) not in (204, 304)
                    and not (length is not None and length.isdigit() and int(length) < self.min_size)
                )
                if not eligible:
                    await send(message)
                    return
                state["start"] = message
                state["compress"] = True
                return
            if message["type"] == "http.response.body" and state["compress"]:
                chunks = state["chunks"]
                assert isinstance(chunks, list)
                chunks.append(message.get("body", b""))
                if message.get("more_body", False):
                    return
                await self._send_compressed(path, state, send)
                return
            await send(message)

        await self.app(scope, receive, wrapped)

    async def _send_compressed(self, path: str, state: dict[str, object], send: Send) -> None:
        start = state["start"]
        assert isinstance(start, dict)
        chunks = state["chunks"]
        assert isinstance(chunks, list)
        body = b"".join(chunks)
        headers = MutableHeaders(raw=list(start.get("headers") or []))
        if len(body) < self.min_size:
            await send(start)
            await send({"type": "http.response.body", "body": body, "more_body": False})
            return
        etag = headers.get("etag")
        key = (path, etag) if etag and path.startswith("/assets/") else None
        packed = self._assets.get(key) if key else None
        if packed is None:
            packed = gzip.compress(body, compresslevel=LEVEL, mtime=0)
            if key:
                self._assets[key] = packed
                while len(self._assets) > ASSET_CACHE_LIMIT:
                    self._assets.popitem(last=False)
        else:
            self._assets.move_to_end(key)  # type: ignore[arg-type]
        headers["content-encoding"] = "gzip"
        headers["content-length"] = str(len(packed))
        vary = headers.get("vary")
        headers["vary"] = f"{vary}, Accept-Encoding" if vary else "Accept-Encoding"
        start["headers"] = headers.raw
        await send(start)
        await send({"type": "http.response.body", "body": packed, "more_body": False})
