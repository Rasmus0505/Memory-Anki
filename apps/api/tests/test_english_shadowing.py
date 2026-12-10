import json
import tempfile
from datetime import date, timedelta
from pathlib import Path

from memory_anki.infrastructure.db._tables.english import (
    EnglishCourse,
    EnglishPracticeAttempt,
    EnglishSentence,
)
from memory_anki.modules.english.application import shadow_service
from memory_anki.modules.english.infrastructure import paths
from memory_anki.modules.english.presentation import router as english_router
from support import RouterTestCase

FEATURES = {
    "mine": {"env": [0.1, 0.5, 0.2], "pitch": [None, 1.5, -0.5]},
    "original": {"env": [0.2, 0.6]},
}


class EnglishShadowingTests(RouterTestCase):
    ROUTER_MODULES = (english_router,)

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_recordings_dir = paths.RECORDINGS_DIR
        paths.RECORDINGS_DIR = Path(self.temp_dir.name) / "recordings"
        super().setUp()

    def tearDown(self):
        paths.RECORDINGS_DIR = self.original_recordings_dir
        super().tearDown()
        self.temp_dir.cleanup()

    def seed(self, session):
        session.add(
            EnglishCourse(
                id=1,
                title="Friends S01E01",
                original_filename="friends.mp4",
                media_filename="source.mp4",
                media_relative_path="course-1/source.mp4",
                duration_seconds=60,
                sentence_count=3,
            )
        )
        for index, text in enumerate(["How you doing?", "We were on a break!", "Pivot!"]):
            session.add(
                EnglishSentence(
                    course_id=1,
                    sentence_index=index,
                    text_en=text,
                    text_zh="",
                    start_ms=index * 2000,
                    end_ms=index * 2000 + 1500,
                    tokens_json="[]",
                )
            )
        session.commit()

    def _take(self, index=1, audio=b"RIFFfake-opus", **fields):
        data = {"mode": "shadow", "rhythm": "echo", "active_ms": "4200", "take_ms": "1800"}
        data.update({key: str(value) for key, value in fields.items()})
        data.setdefault("features", json.dumps(FEATURES))
        files = {"audio": ("take.webm", audio, "audio/webm;codecs=opus")} if audio is not None else None
        return self.client.post(f"/api/v1/english/courses/1/sentences/{index}/attempts", data=data, files=files)

    def test_take_is_stored_with_its_recording_and_can_be_played_back(self):
        response = self._take()
        self.assertEqual(response.status_code, 200, response.text)
        attempt = response.json()
        self.assertEqual(attempt["mode"], "shadow")
        self.assertEqual(attempt["features"]["mine"]["env"], [0.1, 0.5, 0.2])
        self.assertFalse(attempt["hardAdded"])

        audio = self.client.get(attempt["audioUrl"])
        self.assertEqual(audio.status_code, 200)
        self.assertEqual(audio.content, b"RIFFfake-opus")
        self.assertTrue(audio.headers["content-type"].startswith("audio/webm"))

        listed = self.client.get("/api/v1/english/courses/1/sentences/1/attempts").json()["attempts"]
        self.assertEqual([item["id"] for item in listed], [attempt["id"]])

    def test_fourth_take_of_a_sentence_in_one_day_lands_in_the_hard_book(self):
        flags = [self._take().json()["hardAdded"] for _ in range(4)]
        self.assertEqual(flags, [False, False, False, True])
        items = self.client.get("/api/v1/english/hard-sentences").json()["items"]
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(
            (item["courseTitle"], item["sentenceIndex"], item["source"]),
            ("Friends S01E01", 1, "auto"),
        )
        self.assertEqual(item["takeCount"], 4)
        self.assertNotEqual(item["firstRecording"]["id"], item["latestRecording"]["id"])

    def test_cleared_sentence_is_not_auto_added_again(self):
        for _ in range(4):
            self._take()
        cleared = self.client.put("/api/v1/english/courses/1/sentences/1/hard", json={"starred": False})
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(self.client.get("/api/v1/english/hard-sentences").json()["items"], [])
        self.assertFalse(self._take().json()["hardAdded"])
        self.assertEqual(self.client.get("/api/v1/english/hard-sentences").json()["items"], [])
        # A manual star brings it back.
        self.client.put("/api/v1/english/courses/1/sentences/1/hard", json={"starred": True})
        self.assertEqual(len(self.client.get("/api/v1/english/hard-sentences").json()["items"]), 1)

    def test_sloppy_dictation_is_caught_without_audio(self):
        response = self._take(index=2, audio=None, mode="dictation", errors=2, hints=1, features="{}")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIsNone(response.json()["audioUrl"])
        self.assertTrue(response.json()["hardAdded"])

    def test_course_detail_carries_shadow_progress_hard_marks_and_take_counts(self):
        self._take(index=0)
        self._take(index=0)
        self.client.put("/api/v1/english/courses/1/sentences/2/hard", json={"starred": True})
        saved = self.client.put(
            "/api/v1/english/courses/1/shadow-progress",
            json={"currentSentenceIndex": 1, "passedSentenceIndexes": [0, 9, 0]},
        )
        self.assertEqual(saved.json(), {"shadowCurrentIndex": 1, "shadowPassedIndexes": [0]})
        detail = self.client.get("/api/v1/english/courses/1").json()
        self.assertEqual(detail["progress"]["shadowPassedIndexes"], [0])
        self.assertEqual(detail["progress"]["shadowCurrentIndex"], 1)
        self.assertEqual(detail["hardSentenceIndexes"], [2])
        self.assertEqual(detail["takeCounts"], {"0": 2})
        self.assertEqual(detail["shadowPassedCount"], 1)

    def test_out_of_range_sentence_and_bad_features_are_rejected(self):
        self.assertEqual(self._take(index=7).status_code, 400)
        self.assertEqual(self._take(features="[1,2]").status_code, 400)
        self.assertFalse(any(paths.RECORDINGS_DIR.rglob("*.webm")) if paths.RECORDINGS_DIR.exists() else False)

    def test_stats_count_minutes_takes_and_streaks_by_study_day(self):
        today = date(2026, 12, 10)
        with self.SessionLocal() as session:
            for offset, mode, active in [
                (0, "shadow", 60_000),
                (0, "dictation", 30_000),
                (1, "shadow", 120_000),
                (2, "shadow", 60_000),
                (5, "shadow", 60_000),
            ]:
                session.add(
                    EnglishPracticeAttempt(
                        course_id=1,
                        sentence_index=offset % 3,
                        mode=mode,
                        study_day=today - timedelta(days=offset),
                        active_ms=active,
                    )
                )
            session.commit()
            stats = shadow_service.get_practice_stats(session, days=14, today=today)
        self.assertEqual(stats["today"]["minutes"], 1.5)
        self.assertEqual(stats["today"]["takes"], 1)
        self.assertEqual(stats["today"]["dictations"], 1)
        self.assertEqual(stats["streakDays"], 3)
        self.assertEqual(stats["bestStreakDays"], 3)
        self.assertEqual(stats["practiceDays"], 4)
        self.assertEqual(len(stats["heatmap"]), 14)
        self.assertEqual(stats["heatmap"][-1]["day"], "2026-12-10")

    def test_deleting_a_course_removes_its_recordings(self):
        self._take()
        course_dir = paths.RECORDINGS_DIR / "course-1"
        self.assertTrue(any(course_dir.iterdir()))
        self.client.delete("/api/v1/english/courses/1")
        self.assertFalse(course_dir.exists())
