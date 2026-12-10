"""影子跟读：练习记录、录音档案、难句本、跟读进度与打卡统计。

规则：
- 练习记录只追加；录音永久保留（学习者的选择），放在 ``学习数据/english/recordings`` 下，
  随 U 盘搬运箱一起走。
- 难句自动捕获：同一学习日对同一句跟读满 ``AUTO_HARD_TAKES`` 次，或一句听写错误 + 提示
  达到 ``AUTO_HARD_DICTATION_SLIPS``。手动移出后自动规则不再加回。
- “今天”一律按学习日（凌晨换日）计算。
"""

from __future__ import annotations

import json
import shutil
import uuid
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from memory_anki.core.time import local_day, study_day_of, utc_now, utc_now_naive
from memory_anki.infrastructure.db._tables.english import (
    EnglishCourse,
    EnglishCourseProgress,
    EnglishHardSentence,
    EnglishPracticeAttempt,
    EnglishSentence,
)
from memory_anki.modules.english.domain.errors import EnglishCourseError
from memory_anki.modules.english.infrastructure import paths as english_paths

AUTO_HARD_TAKES = 4
AUTO_HARD_DICTATION_SLIPS = 3
MAX_RECORDING_BYTES = 12 * 1024 * 1024
MAX_FEATURES_BYTES = 64 * 1024
MAX_ACTIVE_MS = 3 * 60 * 1000
MAX_TAKE_MS = 2 * 60 * 1000
MODES = ("shadow", "dictation")
RHYTHMS = ("echo", "overlap")
_AUDIO_SUFFIX = {
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
}


# ── attempts ──────────────────────────────────────────────────────────────────


def record_attempt(
    session: Session,
    *,
    course_id: int,
    sentence_index: int,
    mode: str,
    rhythm: str = "echo",
    active_ms: int = 0,
    take_ms: int = 0,
    errors: int = 0,
    hints: int = 0,
    features: Any = None,
    audio: bytes | None = None,
    audio_mime_type: str = "",
) -> dict[str, Any]:
    course = _require_course(session, course_id)
    _require_sentence_index(course, sentence_index)
    if mode not in MODES:
        raise EnglishCourseError("未知的练习类型。")
    features_json = _normalize_features(features)
    attempt = EnglishPracticeAttempt(
        course_id=course.id,
        sentence_index=int(sentence_index),
        mode=mode,
        rhythm=rhythm if rhythm in RHYTHMS else "echo",
        study_day=study_day_of(utc_now()),
        created_at=utc_now_naive(),
        active_ms=_clamp(active_ms, 0, MAX_ACTIVE_MS),
        take_ms=_clamp(take_ms, 0, MAX_TAKE_MS),
        errors=_clamp(errors, 0, 999),
        hints=_clamp(hints, 0, 999),
        features_json=features_json,
    )
    written: Path | None = None
    if audio:
        if len(audio) > MAX_RECORDING_BYTES:
            raise EnglishCourseError("录音太长了，单次录音上限 12 MB。")
        mime = (audio_mime_type or "audio/webm").split(";")[0].strip().lower()
        suffix = _AUDIO_SUFFIX.get(mime, ".webm")
        relative = Path(f"course-{course.id}") / f"s{int(sentence_index):05d}-{uuid.uuid4().hex[:12]}{suffix}"
        written = english_paths.RECORDINGS_DIR / relative
        written.parent.mkdir(parents=True, exist_ok=True)
        written.write_bytes(audio)
        attempt.recording_relative_path = relative.as_posix()
        attempt.recording_mime_type = mime or "audio/webm"
        attempt.recording_bytes = len(audio)
    try:
        session.add(attempt)
        session.flush()
        hard_added = _apply_auto_hard_rule(session, attempt)
        session.commit()
    except Exception:
        session.rollback()
        if written is not None:
            written.unlink(missing_ok=True)
        raise
    session.refresh(attempt)
    payload = serialize_attempt(attempt)
    payload["hardAdded"] = hard_added
    return payload


def list_sentence_attempts(session: Session, course_id: int, sentence_index: int) -> dict[str, Any]:
    course = _require_course(session, course_id)
    _require_sentence_index(course, sentence_index)
    rows = (
        session.query(EnglishPracticeAttempt)
        .filter_by(course_id=course.id, sentence_index=int(sentence_index))
        .order_by(EnglishPracticeAttempt.created_at.desc(), EnglishPracticeAttempt.id.desc())
        .limit(500)
        .all()
    )
    return {"attempts": [serialize_attempt(row) for row in rows]}


def get_attempt_recording(session: Session, attempt_id: int) -> dict[str, Any]:
    attempt = session.query(EnglishPracticeAttempt).filter_by(id=attempt_id).first()
    if attempt is None or not attempt.recording_relative_path:
        raise EnglishCourseError("这次练习没有录音。")
    root = english_paths.RECORDINGS_DIR.resolve()
    path = (root / Path(attempt.recording_relative_path)).resolve()
    if not str(path).startswith(str(root)) or not path.exists():
        raise EnglishCourseError("录音文件不存在。")
    return {"path": path, "media_type": attempt.recording_mime_type or "audio/webm"}


def serialize_attempt(attempt: EnglishPracticeAttempt) -> dict[str, Any]:
    try:
        features = json.loads(attempt.features_json or "{}")
    except ValueError:
        features = {}
    has_audio = bool(attempt.recording_relative_path)
    return {
        "id": attempt.id,
        "courseId": attempt.course_id,
        "sentenceIndex": attempt.sentence_index,
        "mode": attempt.mode,
        "rhythm": attempt.rhythm,
        "studyDay": attempt.study_day.isoformat(),
        "createdAt": attempt.created_at.isoformat() if attempt.created_at else None,
        "activeMs": attempt.active_ms,
        "takeMs": attempt.take_ms,
        "errors": attempt.errors,
        "hints": attempt.hints,
        "audioUrl": f"/api/v1/english/attempts/{attempt.id}/audio" if has_audio else None,
        "features": features if isinstance(features, dict) else {},
    }


def _apply_auto_hard_rule(session: Session, attempt: EnglishPracticeAttempt) -> bool:
    if attempt.mode == "dictation":
        caught = attempt.errors + attempt.hints >= AUTO_HARD_DICTATION_SLIPS
    else:
        takes_today = (
            session.query(func.count(EnglishPracticeAttempt.id))
            .filter_by(
                course_id=attempt.course_id,
                sentence_index=attempt.sentence_index,
                mode="shadow",
                study_day=attempt.study_day,
            )
            .scalar()
            or 0
        )
        caught = takes_today >= AUTO_HARD_TAKES
    if not caught:
        return False
    existing = (
        session.query(EnglishHardSentence)
        .filter_by(course_id=attempt.course_id, sentence_index=attempt.sentence_index)
        .first()
    )
    if existing is not None:
        return False
    session.add(
        EnglishHardSentence(
            course_id=attempt.course_id,
            sentence_index=attempt.sentence_index,
            source="auto",
            created_at=utc_now_naive(),
        )
    )
    return True


# ── 难句本 ────────────────────────────────────────────────────────────────────


def set_hard_sentence(session: Session, course_id: int, sentence_index: int, *, starred: bool) -> dict[str, Any]:
    course = _require_course(session, course_id)
    _require_sentence_index(course, sentence_index)
    row = (
        session.query(EnglishHardSentence).filter_by(course_id=course.id, sentence_index=int(sentence_index)).first()
    )
    if starred:
        if row is None:
            row = EnglishHardSentence(
                course_id=course.id,
                sentence_index=int(sentence_index),
                source="manual",
                created_at=utc_now_naive(),
            )
            session.add(row)
        elif row.cleared_at is not None:
            row.cleared_at = None
            row.source = "manual"
            row.created_at = utc_now_naive()
    elif row is not None and row.cleared_at is None:
        row.cleared_at = utc_now_naive()
    session.commit()
    return {"courseId": course.id, "sentenceIndex": int(sentence_index), "starred": starred}


def active_hard_indexes(session: Session, course_id: int) -> list[int]:
    rows = (
        session.query(EnglishHardSentence.sentence_index)
        .filter(EnglishHardSentence.course_id == course_id, EnglishHardSentence.cleared_at.is_(None))
        .all()
    )
    return sorted({int(row[0]) for row in rows})


def list_hard_sentences(session: Session) -> dict[str, Any]:
    rows = (
        session.query(EnglishHardSentence, EnglishSentence, EnglishCourse)
        .join(EnglishCourse, EnglishCourse.id == EnglishHardSentence.course_id)
        .join(
            EnglishSentence,
            (EnglishSentence.course_id == EnglishHardSentence.course_id)
            & (EnglishSentence.sentence_index == EnglishHardSentence.sentence_index),
        )
        .filter(EnglishHardSentence.cleared_at.is_(None))
        .order_by(EnglishHardSentence.created_at.desc(), EnglishHardSentence.id.desc())
        .all()
    )
    keys = {(hard.course_id, hard.sentence_index) for hard, _, _ in rows}
    stats = _attempt_stats_for(session, keys)
    items = []
    for hard, sentence, course in rows:
        stat = stats.get((hard.course_id, hard.sentence_index), {})
        items.append(
            {
                "courseId": course.id,
                "courseTitle": course.title,
                "mediaUrl": f"/api/v1/english/courses/{course.id}/media",
                "sentenceIndex": hard.sentence_index,
                "textEn": sentence.text_en or "",
                "textZh": sentence.text_zh or "",
                "startMs": int(sentence.start_ms or 0),
                "endMs": int(sentence.end_ms or 0),
                "tokens": json.loads(sentence.tokens_json or "[]"),
                "source": hard.source,
                "addedAt": hard.created_at.isoformat() if hard.created_at else None,
                "takeCount": stat.get("takes", 0),
                "dictationCount": stat.get("dictations", 0),
                "lastPracticedAt": stat.get("last"),
                "firstRecording": stat.get("first_recording"),
                "latestRecording": stat.get("latest_recording"),
            }
        )
    return {"items": items}


def _attempt_stats_for(session: Session, keys: set[tuple[int, int]]) -> dict[tuple[int, int], dict[str, Any]]:
    if not keys:
        return {}
    course_ids = {course_id for course_id, _ in keys}
    rows = (
        session.query(EnglishPracticeAttempt)
        .filter(EnglishPracticeAttempt.course_id.in_(course_ids))
        .order_by(EnglishPracticeAttempt.created_at.asc(), EnglishPracticeAttempt.id.asc())
        .all()
    )
    result: dict[tuple[int, int], dict[str, Any]] = {}
    for row in rows:
        key = (row.course_id, row.sentence_index)
        if key not in keys:
            continue
        entry = result.setdefault(key, {"takes": 0, "dictations": 0})
        if row.mode == "shadow":
            entry["takes"] += 1
        else:
            entry["dictations"] += 1
        entry["last"] = row.created_at.isoformat() if row.created_at else None
        if row.recording_relative_path:
            compact = _compact_recording(row)
            entry.setdefault("first_recording", compact)
            entry["latest_recording"] = compact
    return result


def _compact_recording(row: EnglishPracticeAttempt) -> dict[str, Any]:
    serialized = serialize_attempt(row)
    return {
        "id": row.id,
        "audioUrl": serialized["audioUrl"],
        "createdAt": serialized["createdAt"],
        "features": serialized["features"],
    }


# ── 跟读进度 ──────────────────────────────────────────────────────────────────


def update_shadow_progress(
    session: Session,
    *,
    course_id: int,
    current_sentence_index: int,
    passed_sentence_indexes: list[int],
) -> dict[str, Any]:
    course = _require_course(session, course_id)
    progress = course.progress
    if progress is None:
        progress = EnglishCourseProgress(course=course, completed_sentence_indexes_json="[]")
        session.add(progress)
    count = int(course.sentence_count or 0)
    passed = sorted({int(i) for i in passed_sentence_indexes if 0 <= int(i) < count})
    progress.shadow_current_index = max(0, min(int(current_sentence_index), max(count - 1, 0)))
    progress.shadow_passed_indexes_json = json.dumps(passed)
    progress.updated_at = utc_now_naive()
    course.updated_at = utc_now_naive()
    session.commit()
    return {"shadowCurrentIndex": progress.shadow_current_index, "shadowPassedIndexes": passed}


def read_shadow_progress(progress: EnglishCourseProgress | None, sentence_count: int) -> dict[str, Any]:
    if progress is None:
        return {"shadowCurrentIndex": 0, "shadowPassedIndexes": []}
    try:
        raw = json.loads(progress.shadow_passed_indexes_json or "[]")
    except ValueError:
        raw = []
    passed = sorted({int(i) for i in raw if isinstance(i, int) and 0 <= i < sentence_count})
    current = max(0, min(int(progress.shadow_current_index or 0), max(sentence_count - 1, 0)))
    return {"shadowCurrentIndex": current, "shadowPassedIndexes": passed}


def take_counts(session: Session, course_id: int) -> dict[str, int]:
    rows = (
        session.query(EnglishPracticeAttempt.sentence_index, func.count(EnglishPracticeAttempt.id))
        .filter(EnglishPracticeAttempt.course_id == course_id, EnglishPracticeAttempt.mode == "shadow")
        .group_by(EnglishPracticeAttempt.sentence_index)
        .all()
    )
    return {str(int(index)): int(count) for index, count in rows}


# ── 打卡统计 ──────────────────────────────────────────────────────────────────


def get_practice_stats(session: Session, *, days: int = 140, today: date | None = None) -> dict[str, Any]:
    window = max(7, min(int(days), 400))
    today = today or local_day()
    start = today - timedelta(days=window - 1)
    rows = (
        session.query(
            EnglishPracticeAttempt.study_day,
            EnglishPracticeAttempt.mode,
            func.count(EnglishPracticeAttempt.id),
            func.coalesce(func.sum(EnglishPracticeAttempt.active_ms), 0),
        )
        .group_by(EnglishPracticeAttempt.study_day, EnglishPracticeAttempt.mode)
        .all()
    )
    per_day: dict[date, dict[str, int]] = defaultdict(lambda: {"ms": 0, "takes": 0, "dictations": 0})
    for day, mode, count, active in rows:
        entry = per_day[day]
        entry["ms"] += int(active or 0)
        entry["takes" if mode == "shadow" else "dictations"] += int(count or 0)

    heatmap = []
    for offset in range(window):
        day = start + timedelta(days=offset)
        entry = per_day.get(day)
        heatmap.append(
            {
                "day": day.isoformat(),
                "minutes": round((entry["ms"] if entry else 0) / 60000, 1),
                "takes": entry["takes"] if entry else 0,
                "dictations": entry["dictations"] if entry else 0,
            }
        )

    practiced = {day for day, entry in per_day.items() if entry["takes"] or entry["dictations"]}
    streak = 0
    cursor = today if today in practiced else today - timedelta(days=1)
    while cursor in practiced:
        streak += 1
        cursor -= timedelta(days=1)
    best = _best_streak(practiced)

    today_entry = per_day.get(today, {"ms": 0, "takes": 0, "dictations": 0})
    sentences_today = (
        session.query(EnglishPracticeAttempt.course_id, EnglishPracticeAttempt.sentence_index)
        .filter(EnglishPracticeAttempt.study_day == today)
        .distinct()
        .count()
    )
    recording_bytes = session.query(func.coalesce(func.sum(EnglishPracticeAttempt.recording_bytes), 0)).scalar() or 0
    hard_count = (
        session.query(func.count(EnglishHardSentence.id)).filter(EnglishHardSentence.cleared_at.is_(None)).scalar()
        or 0
    )
    return {
        "today": {
            "day": today.isoformat(),
            "minutes": round(today_entry["ms"] / 60000, 1),
            "takes": today_entry["takes"],
            "dictations": today_entry["dictations"],
            "sentences": int(sentences_today),
        },
        "streakDays": streak,
        "bestStreakDays": best,
        "practiceDays": len(practiced),
        "totalMinutes": round(sum(entry["ms"] for entry in per_day.values()) / 60000, 1),
        "totalTakes": sum(entry["takes"] for entry in per_day.values()),
        "totalDictations": sum(entry["dictations"] for entry in per_day.values()),
        "recordingBytes": int(recording_bytes),
        "hardCount": int(hard_count),
        "heatmap": heatmap,
    }


def _best_streak(days: set[date]) -> int:
    best = 0
    for day in days:
        if day - timedelta(days=1) in days:
            continue
        length = 1
        while day + timedelta(days=length) in days:
            length += 1
        best = max(best, length)
    return best


# ── housekeeping ──────────────────────────────────────────────────────────────


def remove_course_recordings(course_id: int) -> None:
    shutil.rmtree(english_paths.RECORDINGS_DIR / f"course-{course_id}", ignore_errors=True)


def _require_course(session: Session, course_id: int) -> EnglishCourse:
    course = session.query(EnglishCourse).filter_by(id=course_id).first()
    if course is None:
        raise EnglishCourseError("英语课程不存在。")
    return course


def _require_sentence_index(course: EnglishCourse, sentence_index: int) -> None:
    if not 0 <= int(sentence_index) < int(course.sentence_count or 0):
        raise EnglishCourseError("句子编号超出课程范围。")


def _normalize_features(value: Any) -> str:
    if value is None:
        return "{}"
    if isinstance(value, str):
        try:
            value = json.loads(value) if value.strip() else {}
        except ValueError as exc:
            raise EnglishCourseError("录音特征格式不正确。") from exc
    if not isinstance(value, dict):
        raise EnglishCourseError("录音特征格式不正确。")
    encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if len(encoded.encode("utf-8")) > MAX_FEATURES_BYTES:
        raise EnglishCourseError("录音特征太大。")
    return encoded


def _clamp(value: Any, low: int, high: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = low
    return max(low, min(high, number))
