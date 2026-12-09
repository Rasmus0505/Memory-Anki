"""Application services for standalone English lookup operations."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor, wait
from typing import Any

from memory_anki.modules.english_lookup.application import (
    bing_engine,
    collins_engine,
    oxford_engine,
)
from memory_anki.modules.english_lookup.application.audio_proxy import fetch_audio, fetch_voice
from memory_anki.modules.english_lookup.application.html_result import finalize_html_result
from memory_anki.modules.english_lookup.application.normalize import (
    is_valid_lookup_query,
    validate_lookup_query,
)
from memory_anki.modules.english_lookup.domain.errors import EnglishLookupError

_ENGINE_TIMEOUT_SECONDS = 12.0


def _lookup_html(engine: Callable[[str], dict[str, Any]], label: str, query: str) -> dict[str, Any]:
    normalized = _validate_dictionary_query(query)
    return finalize_html_result(normalized, _run_engine(engine, normalized, lambda: _html_timeout(label)))


def lookup_oxford(query: str) -> dict[str, Any]:
    return _lookup_html(oxford_engine.search, "牛津高阶词典", query)


def lookup_bing(query: str) -> dict[str, Any]:
    return _lookup_html(bing_engine.search, "必应词典", query)


def lookup_collins(query: str) -> dict[str, Any]:
    return _lookup_html(collins_engine.search, "柯林斯高阶", query)


def lookup_audio(url: str) -> tuple[bytes, str]:
    return fetch_audio(url)


def lookup_voice(query: str, accent: str = "us") -> tuple[bytes, str]:
    return fetch_voice(_validate_dictionary_query(query), accent)


def _validate_dictionary_query(query: str) -> str:
    normalized, word_count = validate_lookup_query(query)
    if not is_valid_lookup_query(normalized, word_count):
        raise EnglishLookupError("词典查询仅支持 1–5 个英文词（连字符词算 1 个）。")
    return normalized


def _run_engine(
    engine: Callable[[str], dict[str, Any]],
    query: str,
    fallback: Callable[[], dict[str, Any]],
) -> dict[str, Any]:
    pool = ThreadPoolExecutor(max_workers=1)
    try:
        future = pool.submit(engine, query)
        wait((future,), timeout=_ENGINE_TIMEOUT_SECONDS)
        return _resolve_engine(future, fallback)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def _resolve_engine(
    future: Future[dict[str, Any]],
    fallback: Callable[[], dict[str, Any]],
) -> dict[str, Any]:
    if not future.done():
        return fallback()
    try:
        return future.result()
    except Exception:
        return fallback()


def _html_timeout(label: str) -> dict[str, Any]:
    return {
        "status": "error",
        "entries": [],
        "audio": {"us": None, "uk": None},
        "error": f"{label} 响应超时，请稍后重试。",
        "sourceUrl": None,
    }
