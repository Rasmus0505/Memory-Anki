from __future__ import annotations

import urllib.error
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from memory_anki.modules.english_lookup.application import (
    bing_engine,
    collins_engine,
    oxford_engine,
    youdao_engine,
)
from memory_anki.modules.english_lookup.application.audio_proxy import (
    is_allowed_audio_url,
    proxied_audio_url,
    rewrite_speaker_urls,
)
from memory_anki.modules.english_lookup.application.html_result import finalize_html_result
from memory_anki.modules.english_lookup.application.http_fetch import (
    fetch_html,
    reset_proxy_probe_cache,
)
from memory_anki.modules.english_lookup.application.normalize import (
    is_valid_lookup_query,
    validate_lookup_query,
)

FIXTURES = Path(__file__).parent / "fixtures" / "english_lookup"


class NormalizeLookupQueryTests(TestCase):
    def test_accepts_one_to_five_words(self) -> None:
        normalized, count = validate_lookup_query("  Mother-in-law  ")
        self.assertEqual(normalized, "Mother-in-law")
        self.assertEqual(count, 1)
        self.assertTrue(is_valid_lookup_query(normalized, count))
        normalized, count = validate_lookup_query("look up to")
        self.assertEqual(count, 3)

    def test_rejects_six_words(self) -> None:
        normalized, count = validate_lookup_query("one two three four five six")
        self.assertEqual(count, 6)
        self.assertFalse(is_valid_lookup_query(normalized, count))

    def test_rejects_non_english(self) -> None:
        normalized, count = validate_lookup_query("你好")
        self.assertEqual(normalized, "")
        self.assertEqual(count, 0)


class YoudaoEngineTests(TestCase):
    def test_parses_phonetics_definitions_and_audio(self) -> None:
        payload = (FIXTURES / "youdao_sample.json").read_text(encoding="utf-8")
        with patch(
            "memory_anki.modules.english_lookup.application.youdao_engine.fetch_raw",
            return_value=(payload.encode("utf-8"), "utf-8"),
        ):
            result = youdao_engine.search("adapt")
        self.assertEqual(result["status"], "ok")
        self.assertIn("youdao.com", result["sourceUrl"])
        self.assertIn('<span class="headword">adapt</span>', result["entries"][0]["html"])
        self.assertIn("适应", result["entries"][0]["html"])
        self.assertIn("əˈdæpt", result["entries"][0]["html"])
        self.assertIn("dict-speaker", result["entries"][0]["html"])
        self.assertEqual(result["audio"]["us"], "https://dict.youdao.com/dictvoice?audio=adapt&type=2")


class HttpFetchProxyTests(TestCase):
    def setUp(self) -> None:
        reset_proxy_probe_cache()

    def tearDown(self) -> None:
        reset_proxy_probe_cache()

    def test_skips_dead_system_proxy(self) -> None:
        with (
            patch(
                "urllib.request.getproxies",
                return_value={"http": "http://127.0.0.1:7897", "https": "http://127.0.0.1:7897"},
            ),
            patch(
                "memory_anki.modules.english_lookup.application.http_fetch._probe_proxy",
                return_value=False,
            ),
            patch(
                "memory_anki.modules.english_lookup.application.http_fetch._urlopen",
                return_value=_FakeHttpResponse(b"<html>ok</html>"),
            ) as urlopen,
        ):
            html = fetch_html("https://www.oxfordlearnersdictionaries.com/definition/english/adapt")
        self.assertEqual(html, "<html>ok</html>")
        self.assertEqual(urlopen.call_count, 1)

    def test_retries_direct_when_live_proxy_refuses(self) -> None:
        calls: list[int] = []

        def fake_urlopen(opener, request, timeout):  # noqa: ANN001
            calls.append(id(opener))
            if len(calls) == 1:
                raise urllib.error.URLError(ConnectionRefusedError(10061, "refused"))
            return _FakeHttpResponse(b"<html>direct</html>")

        with (
            patch(
                "urllib.request.getproxies",
                return_value={"http": "http://127.0.0.1:7897", "https": "http://127.0.0.1:7897"},
            ),
            patch(
                "memory_anki.modules.english_lookup.application.http_fetch._probe_proxy",
                return_value=True,
            ),
            patch(
                "memory_anki.modules.english_lookup.application.http_fetch._urlopen",
                side_effect=fake_urlopen,
            ),
        ):
            html = fetch_html("https://www.oxfordlearnersdictionaries.com/definition/english/adapt")
        self.assertEqual(html, "<html>direct</html>")
        self.assertEqual(len(calls), 2)


class _FakeHttpResponse:
    def __init__(self, body: bytes) -> None:
        self._body = body
        self.headers = self

    def get_content_charset(self) -> str:
        return "utf-8"

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, *args: object) -> bool:
        return False


class OxfordEngineTests(TestCase):
    def test_parses_headword_senses_and_audio(self) -> None:
        document = (FIXTURES / "oxford_sample.html").read_text(encoding="utf-8")
        with patch(
            "memory_anki.modules.english_lookup.application.oxford_engine.fetch_html",
            return_value=document,
        ):
            result = oxford_engine.search("love")
        self.assertEqual(result["status"], "ok")
        html = result["entries"][0]["html"]
        self.assertIn("love", html)
        self.assertIn("strong feeling", html)
        self.assertIn("dict-speaker", html)
        self.assertEqual(
            result["audio"]["uk"], "https://www.oxfordlearnersdictionaries.com/media/english/uk_pron/love_uk.mp3"
        )
        self.assertEqual(
            result["audio"]["us"], "https://www.oxfordlearnersdictionaries.com/media/english/us_pron/love_us.mp3"
        )


class BingEngineTests(TestCase):
    def test_parses_lex_definitions_and_audio(self) -> None:
        document = (FIXTURES / "bing_sample.html").read_text(encoding="utf-8")
        with patch(
            "memory_anki.modules.english_lookup.application.bing_engine.fetch_html",
            return_value=document,
        ):
            result = bing_engine.search("love")
        self.assertEqual(result["status"], "ok")
        self.assertIn("爱；热爱", result["entries"][0]["html"])
        self.assertEqual(result["audio"]["us"], "https://cn.bing.com/dict/mediamp3?blob=us-love")
        self.assertEqual(result["audio"]["uk"], "https://cn.bing.com/dict/mediamp3?blob=uk-love")


class CollinsEngineTests(TestCase):
    def test_parses_cobuild_section_and_rewrites_speakers(self) -> None:
        document = (FIXTURES / "collins_sample.html").read_text(encoding="utf-8")
        with patch(
            "memory_anki.modules.english_lookup.application.collins_engine.fetch_html",
            return_value=document,
        ):
            result = collins_engine.search("love")
        self.assertEqual(result["status"], "ok")
        html = result["entries"][0]["html"]
        self.assertIn("strong feeling of affection", html)
        self.assertIn("dict-speaker", html)
        self.assertEqual(result["audio"]["uk"], "https://www.collinsdictionary.com/sounds/love.mp3")


class AudioProxyTests(TestCase):
    def test_allows_dictionary_hosts_and_rejects_ssrf(self) -> None:
        self.assertTrue(
            is_allowed_audio_url("https://www.oxfordlearnersdictionaries.com/media/english/us_pron/love.mp3")
        )
        self.assertFalse(is_allowed_audio_url("http://www.oxfordlearnersdictionaries.com/x.mp3"))
        self.assertFalse(is_allowed_audio_url("https://127.0.0.1/secret.mp3"))
        self.assertFalse(is_allowed_audio_url("https://evil.example/x.mp3"))

    def test_rewrites_speaker_urls_and_fills_youdao_fallback(self) -> None:
        result = finalize_html_result(
            "love",
            {
                "status": "ok",
                "entries": [
                    {
                        "id": "e0",
                        "html": '<button class="dict-speaker" data-src-mp3="https://www.collinsdictionary.com/sounds/love.mp3"></button>',
                    }
                ],
                "audio": {"us": None, "uk": None},
                "error": None,
                "sourceUrl": "https://www.collinsdictionary.com/dictionary/english/love",
            },
        )
        self.assertEqual(result["audio"]["us"], "/api/v1/english-lookup/voice?q=love&accent=us")
        self.assertEqual(result["audio"]["uk"], "/api/v1/english-lookup/voice?q=love&accent=uk")
        self.assertIn("/api/v1/english-lookup/voice?q=love", result["entries"][0]["html"])
        self.assertEqual(
            proxied_audio_url("https://dict.youdao.com/dictvoice?audio=love&type=2"),
            "/api/v1/english-lookup/audio?url=https%3A%2F%2Fdict.youdao.com%2Fdictvoice%3Faudio%3Dlove%26type%3D2",
        )
        rewritten = rewrite_speaker_urls(
            'data-src-mp3="https://www.oxfordlearnersdictionaries.com/media/english/uk_pron/a.mp3"', "love"
        )
        self.assertIn("accent=uk", rewritten)

    def test_fetch_voice_uses_youdao_and_caches(self) -> None:
        from memory_anki.modules.english_lookup.application.audio_proxy import (
            fetch_voice,
            reset_voice_cache,
        )

        reset_voice_cache()
        with patch(
            "memory_anki.modules.english_lookup.application.audio_proxy.fetch_binary",
            return_value=(b"ID3fake", "audio/mpeg"),
        ) as mocked:
            body, media_type = fetch_voice("love", "us")
            self.assertEqual(body, b"ID3fake")
            self.assertEqual(media_type, "audio/mpeg")
            self.assertIn("dict.youdao.com", mocked.call_args[0][0])
            fetch_voice("love", "us")
            self.assertEqual(mocked.call_count, 1)
        reset_voice_cache()
