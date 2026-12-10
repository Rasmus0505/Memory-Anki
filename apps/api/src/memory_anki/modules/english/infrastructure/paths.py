from __future__ import annotations

from pathlib import Path

from memory_anki.core.config import ENGLISH_DIR, ENGLISH_MEDIA_DIR, ENGLISH_TASKS_DIR

# 跟读录音永久保留；位于 学习数据/english 下，随 U 盘搬运箱与备份一起走。
RECORDINGS_DIR = ENGLISH_DIR / "recordings"

__all__ = ["ENGLISH_TASKS_DIR", "RECORDINGS_DIR", "course_dir"]


def course_dir(course_id: int) -> Path:
    return ENGLISH_MEDIA_DIR / f"course-{course_id}"
