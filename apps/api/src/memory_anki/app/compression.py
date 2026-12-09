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
