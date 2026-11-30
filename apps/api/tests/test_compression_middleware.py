"""压缩中间件：JSON / 前端文件压缩，实时推送不压不缓冲，小响应不压。"""

from __future__ import annotations

import gzip

from fastapi import FastAPI
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from fastapi.testclient import TestClient

from memory_anki.app.compression import CompressionMiddleware


def _app() -> FastAPI:
    app = FastAPI()

    @app.get("/big")
    def big() -> JSONResponse:
        return JSONResponse({"items": ["记忆宫殿"] * 2000})

    @app.get("/small")
    def small() -> JSONResponse:
        return JSONResponse({"ok": True})

    @app.get("/stream")
    def stream() -> StreamingResponse:
        def gen():
            for i in range(3):
                yield f"data: {i}\n\n" * 200

        return StreamingResponse(gen(), media_type="text/event-stream")

    @app.get("/assets/app-abcdefgh.js")
    def asset() -> PlainTextResponse:
        return PlainTextResponse(
            "console.log(1);" * 500, media_type="text/javascript", headers={"etag": '"v1"'}
        )

    app.add_middleware(CompressionMiddleware)
    return app


def test_compresses_json_and_assets_but_not_event_streams() -> None:
    client = TestClient(_app())
    big = client.get("/big", headers={"accept-encoding": "gzip"})
    assert big.headers["content-encoding"] == "gzip"
    assert "Accept-Encoding" in big.headers["vary"]
    assert big.json()["items"][0] == "记忆宫殿"  # httpx 自动解压

    small = client.get("/small", headers={"accept-encoding": "gzip"})
    assert "content-encoding" not in small.headers

    stream = client.get("/stream", headers={"accept-encoding": "gzip"})
    assert "content-encoding" not in stream.headers
    assert stream.text.count("data:") == 600

    plain = client.get("/big", headers={"accept-encoding": "identity"})
    assert "content-encoding" not in plain.headers

    first = client.get("/assets/app-abcdefgh.js", headers={"accept-encoding": "gzip"})
    again = client.get("/assets/app-abcdefgh.js", headers={"accept-encoding": "gzip"})
    assert first.headers["content-encoding"] == "gzip"
    assert int(first.headers["content-length"]) < 7500 // 5
    assert first.content == again.content


def test_raw_bytes_are_valid_gzip() -> None:
    client = TestClient(_app())
    with client.stream("GET", "/big", headers={"accept-encoding": "gzip"}) as response:
        raw = b"".join(response.iter_raw())
    assert gzip.decompress(raw).startswith(b'{"items"')
