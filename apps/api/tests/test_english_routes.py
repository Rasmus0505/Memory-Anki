import json
import tempfile
from pathlib import Path

from memory_anki.infrastructure.db._tables.english import (
    EnglishCourse,
    EnglishCourseProgress,
)
from memory_anki.modules.english.application import course_service
from memory_anki.modules.english.domain.text import (
    check_sentence_tokens,
    tokenize_learning_sentence,
)
from memory_anki.modules.english.infrastructure import paths
from memory_anki.modules.english.presentation import router as english_router
from support import RouterTestCase

TOKEN_VECTOR_PATH = Path(__file__).resolve().parents[2] / "shared" / "english-token-vectors.json"


class EnglishRouteTests(RouterTestCase):
    ROUTER_MODULES = (english_router,)

    def setUp(self):
        self.original_course_media_dir = course_service.ENGLISH_MEDIA_DIR
        self.original_paths_media_dir = paths.ENGLISH_MEDIA_DIR
        self.original_probe_media_duration_seconds = course_service.probe_media_duration_seconds
        self.temp_dir = tempfile.TemporaryDirectory()
        self.media_dir = Path(self.temp_dir.name) / "english_media"
        self.media_dir.mkdir(parents=True, exist_ok=True)
        course_service.ENGLISH_MEDIA_DIR = self.media_dir
        paths.ENGLISH_MEDIA_DIR = self.media_dir
        super().setUp()

    def tearDown(self):
        course_service.ENGLISH_MEDIA_DIR = self.original_course_media_dir
        paths.ENGLISH_MEDIA_DIR = self.original_paths_media_dir
        course_service.probe_media_duration_seconds = self.original_probe_media_duration_seconds
        super().tearDown()
        self.temp_dir.cleanup()

    def test_removed_ai_generation_routes_are_gone(self):
        self.assertEqual(self.client.get("/api/v1/english/current-task").status_code, 404)
        self.assertEqual(self.client.post("/api/v1/english/upload").status_code, 404)
        workspace = self.client.get("/api/v1/english").json()
        self.assertNotIn("currentTask", workspace)
        self.assertIn("recentCourses", workspace)

    def test_completion_follows_completed_sentences_when_browsing_back(self):
        course_id = 1
        with self.SessionLocal() as session:
            session.add(
                EnglishCourse(
                    id=course_id,
                    title="Completed course",
                    original_filename="lesson.mp4",
                    media_filename="source.mp4",
                    media_relative_path="course-1/source.mp4",
                    media_mime_type="video/mp4",
                    duration_seconds=10,
                    sentence_count=2,
                )
            )
            session.add(
                EnglishCourseProgress(
                    course_id=course_id,
                    current_sentence_index=2,
                    completed_sentence_indexes_json="[0, 1]",
                    is_completed=True,
                )
            )
            session.commit()

        browsed = self.client.put(
            f"/api/v1/english/courses/{course_id}/progress",
            json={"currentSentenceIndex": 0, "completedSentenceIndexes": [0, 1]},
        )
        self.assertEqual(browsed.status_code, 200)
        self.assertTrue(browsed.json()["completed"])
        detail = self.client.get(f"/api/v1/english/courses/{course_id}")
        self.assertEqual(detail.json()["status"], "completed")

    def test_delete_course_with_missing_media_still_removes_the_row(self):
        with self.SessionLocal() as session:
            session.add(
                EnglishCourse(
                    id=9,
                    title="Missing media",
                    original_filename="gone.mp4",
                    media_filename="source.mp4",
                    media_relative_path="course-9/source.mp4",
                    media_mime_type="video/mp4",
                    sentence_count=0,
                )
            )
            session.commit()

        response = self.client.delete("/api/v1/english/courses/9")
        self.assertEqual(response.status_code, 200)
        with self.SessionLocal() as session:
            self.assertIsNone(session.query(EnglishCourse).filter_by(id=9).first())

    def test_course_media_supports_byte_ranges_for_video_seeking(self):
        course_dir = self.media_dir / "course-11"
        course_dir.mkdir(parents=True)
        (course_dir / "source.mp4").write_bytes(b"0123456789abcdef")
        with self.SessionLocal() as session:
            session.add(
                EnglishCourse(
                    id=11,
                    title="Range course",
                    original_filename="range.mp4",
                    media_filename="source.mp4",
                    media_relative_path="course-11/source.mp4",
                    media_mime_type="video/mp4",
                    duration_seconds=10,
                    sentence_count=1,
                )
            )
            session.commit()

        full = self.client.get("/api/v1/english/courses/11/media")
        self.assertEqual(full.status_code, 200)
        self.assertEqual(full.content, b"0123456789abcdef")
        self.assertEqual(full.headers["accept-ranges"], "bytes")

        partial = self.client.get(
            "/api/v1/english/courses/11/media",
            headers={"Range": "bytes=4-7"},
        )
        self.assertEqual(partial.status_code, 206)
        self.assertEqual(partial.content, b"4567")
        self.assertEqual(partial.headers["content-range"], "bytes 4-7/16")
        self.assertEqual(partial.headers["content-length"], "4")

        suffix = self.client.get(
            "/api/v1/english/courses/11/media",
            headers={"Range": "bytes=-4"},
        )
        self.assertEqual(suffix.status_code, 206)
        self.assertEqual(suffix.content, b"cdef")

        invalid = self.client.get(
            "/api/v1/english/courses/11/media",
            headers={"Range": "bytes=99-100"},
        )
        self.assertEqual(invalid.status_code, 416)
        self.assertEqual(invalid.headers["content-range"], "bytes */16")

        head = self.client.head("/api/v1/english/courses/11/media")
        self.assertEqual(head.status_code, 200)
        self.assertEqual(head.headers["content-length"], "16")
        self.assertEqual(head.headers["accept-ranges"], "bytes")

    def test_course_list_does_not_repair_duration_until_explicit_maintenance(self):
        course_dir = self.media_dir / "course-1"
        course_dir.mkdir(parents=True)
        (course_dir / "source.mp4").write_bytes(b"fake-video")
        with self.SessionLocal() as session:
            session.add(
                EnglishCourse(
                    id=1,
                    title="Needs duration repair",
                    original_filename="lesson.mp4",
                    media_filename="source.mp4",
                    media_relative_path="course-1/source.mp4",
                    media_mime_type="video/mp4",
                    duration_seconds=0,
                    sentence_count=0,
                )
            )
            session.commit()

        calls: list[Path] = []
        course_service.probe_media_duration_seconds = lambda path: calls.append(Path(path)) or 42

        list_response = self.client.get("/api/v1/english/courses")
        calls_after_list = list(calls)
        with self.SessionLocal() as session:
            duration_after_list = (
                session.query(EnglishCourse).filter_by(id=1).one().duration_seconds
            )

        repair_response = self.client.post("/api/v1/english/courses/repair-durations")
        with self.SessionLocal() as session:
            duration_after_repair = (
                session.query(EnglishCourse).filter_by(id=1).one().duration_seconds
            )

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(duration_after_list, 0)
        self.assertEqual(calls_after_list, [])
        self.assertEqual(
            [path.resolve() for path in calls],
            [(self.media_dir / "course-1" / "source.mp4").resolve()],
        )
        self.assertEqual(repair_response.status_code, 200)
        self.assertEqual(repair_response.json()["repaired_count"], 1)
        self.assertEqual(duration_after_repair, 42)

    def test_tokenization_matches_shared_vectors(self):
        vectors = json.loads(TOKEN_VECTOR_PATH.read_text(encoding="utf-8"))
        for vector in vectors:
            with self.subTest(vector["name"]):
                tokens = tokenize_learning_sentence(vector["text"])
                self.assertEqual(tokens, vector["tokens"])
                result = check_sentence_tokens(vector["tokens"], vector["checkInput"])
                self.assertEqual(result.passed, vector["checkPassed"])
