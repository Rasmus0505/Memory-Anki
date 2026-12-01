from __future__ import annotations

from pathlib import Path

from memory_anki.core.config import ENGLISH_MEDIA_DIR, ENGLISH_TASKS_DIR

__all__ = ["ENGLISH_TASKS_DIR", "course_dir"]


def course_dir(course_id: int) -> Path:
    return ENGLISH_MEDIA_DIR / f"course-{course_id}"
