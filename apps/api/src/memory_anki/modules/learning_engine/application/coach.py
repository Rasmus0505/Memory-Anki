"""教练（白皮书 4.3、D11）：每句话都来自有数据支撑的规则，并附上依据。

- 刷题中：最近 15 题正确率比平时低 15 个百分点以上，且越答越慢 → 提醒歇一下。一轮最多一次，可关。
- 周报 / 达标卡：过度自信、时段、后程疲劳、综合题太少、蒙的比例，满足门槛才说。
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from memory_anki.modules.study_engine.adaptive.fold import study_day
from memory_anki.modules.study_engine.adaptive.grading import median
from memory_anki.modules.study_engine.calendar import BEIJING, as_utc

from . import settings as engine_settings
from .engine import snapshot
from .reports import DEPTH_LABELS, ERROR_LABELS, _cache_read, _cache_write

WINDOW = 15
DROP = 0.15
SLOWER = 1.1
BASELINE_DAYS = 30
BASELINE_MIN = 50


@dataclass(frozen=True)
class Row:
    question_id: int
    palace: str
    correct: bool
    duration_ms: int | None
    at: datetime


def _rows(session: Session, *, since: datetime, until: datetime, round_id: str | None = None) -> list[Row]:
    sql = """
        SELECT a.question_id, a.correct, a.duration_ms, a.answered_at, COALESCE(p.title, '') AS palace
        FROM question_attempt a
        LEFT JOIN palace_quiz_questions q ON q.id = a.question_id
        LEFT JOIN palaces p ON p.id = q.palace_id
        WHERE a.correct IS NOT NULL AND a.question_id IS NOT NULL
          AND a.answered_at >= :since AND a.answered_at <= :until
    """
    params: dict[str, Any] = {"since": as_utc(since).replace(tzinfo=None), "until": as_utc(until).replace(tzinfo=None)}
    if round_id is not None:
        sql += " AND a.round_id = :rid"
        params["rid"] = round_id
    out = []
    for r in session.execute(text(sql + " ORDER BY a.answered_at, a.id"), params).all():
        at = r.answered_at if isinstance(r.answered_at, datetime) else datetime.fromisoformat(str(r.answered_at))
        out.append(Row(int(r.question_id), str(r.palace), bool(r.correct), r.duration_ms, as_utc(at)))
    return out


def _acc(rows: list[Row]) -> float:
    return sum(r.correct for r in rows) / len(rows) if rows else 0.0


def _med_ms(rows: list[Row]) -> float | None:
    return median(r.duration_ms for r in rows if r.duration_ms and 0 < r.duration_ms < 600_000)


# —— 刷题中 ——


def in_session(session: Session, *, round_id: str, now: datetime) -> dict[str, Any] | None:
    if not engine_settings.read(session).get("coach_intervention", True):
        return None
    key = f"coach.round:{round_id}"
    if _cache_read(session, key):
        return None
    at = as_utc(now)
    today_start = at - timedelta(hours=12)
    recent = _rows(session, since=today_start, until=at, round_id=round_id)[-WINDOW:]
    if len(recent) < WINDOW:
        return None
    history = [r for r in _rows(session, since=at - timedelta(days=BASELINE_DAYS), until=at) if r.at < recent[0].at]
    if len(history) < BASELINE_MIN:
        return None
    usual, now_acc = _acc(history), _acc(recent)
    first, second = _med_ms(recent[: WINDOW // 2]), _med_ms(recent[WINDOW // 2 :])
    slower = first is not None and second is not None and second > first * SLOWER
    if usual - now_acc < DROP or not slower:
        return None
    message = {
        "kind": "fatigue",
        "text": "像是累了：歇 5 分钟再回来，记得更牢。",
        "basis": (
            f"最近 {WINDOW} 题对了 {round(now_acc * 100)}%，你平时 {round(usual * 100)}%；"
            f"后半段每题 {round(second / 1000)} 秒，前半段 {round(first / 1000)} 秒。"
        ),
    }
    _cache_write(session, key, {"shown_at": at.isoformat(), **message})
    return message


# —— 周报 / 达标卡 ——


def _bucket(at: datetime) -> str:
    hour = at.astimezone(BEIJING).hour
    if 5 <= hour < 12:
        return "上午"
    if 12 <= hour < 18:
        return "下午"
    return "晚上"


def weekly_notes(session: Session, *, now: datetime) -> list[dict[str, str]]:
    at = as_utc(now)
    month = _rows(session, since=at - timedelta(days=BASELINE_DAYS), until=at)
    week = [r for r in month if r.at >= at - timedelta(days=7)]
    if len(week) < 30:
        return []
    notes: list[dict[str, str]] = []
    typical = _med_ms(month) or 15_000

    # 过度自信：答得快的题里错得多（按宫殿）
    fast: dict[str, list[Row]] = defaultdict(list)
    for r in month:
        if r.palace and r.duration_ms and r.duration_ms < typical * 0.6:
            fast[r.palace].append(r)
    worst = min(((p, rs) for p, rs in fast.items() if len(rs) >= 15), key=lambda x: _acc(x[1]), default=None)
    if worst and _acc(worst[1]) < 0.75:
        notes.append(
            {
                "kind": "overconfidence",
                "text": f"「{worst[0]}」里你答得飞快的题，常常是错的——这一章的把握感高于实际，慢半拍再选。",
                "basis": f"近 30 天这座宫殿里用时不到你平时六成的 {len(worst[1])} 题，只对了 {round(_acc(worst[1]) * 100)}%。",
            }
        )

    # 时段
    by_time: dict[str, list[Row]] = defaultdict(list)
    for r in month:
        by_time[_bucket(r.at)].append(r)
    ranked = sorted(((k, v) for k, v in by_time.items() if len(v) >= 40), key=lambda kv: -_acc(kv[1]))
    if len(ranked) >= 2 and _acc(ranked[0][1]) - _acc(ranked[-1][1]) >= 0.08:
        (best, b_rows), (bad, w_rows) = ranked[0], ranked[-1]
        notes.append(
            {
                "kind": "time_of_day",
                "text": f"你{best}的正确率比{bad}高 {round((_acc(b_rows) - _acc(w_rows)) * 100)} 个百分点，难啃的章节放在{best}。",
                "basis": f"近 30 天{best} {len(b_rows)} 题对 {round(_acc(b_rows) * 100)}%，{bad} {len(w_rows)} 题对 {round(_acc(w_rows) * 100)}%。",
            }
        )

    # 后程疲劳：每个学习日的前一半 vs 后一半
    by_day: dict[str, list[Row]] = defaultdict(list)
    for r in month:
        by_day[study_day(r.at)].append(r)
    early = [r for rs in by_day.values() if len(rs) >= 20 for r in rs[: len(rs) // 2]]
    late = [r for rs in by_day.values() if len(rs) >= 20 for r in rs[len(rs) // 2 :]]
    if len(late) >= 100 and _acc(early) - _acc(late) >= 0.08:
        notes.append(
            {
                "kind": "fatigue",
                "text": "一天刷到后半程，正确率明显往下掉。题量拆成两段、中间歇一歇，比硬撑划算。",
                "basis": f"近 30 天每天前半程对 {round(_acc(early) * 100)}%，后半程对 {round(_acc(late) * 100)}%。",
            }
        )

    # 综合题太少（同时考两个以上知识点）
    snap = snapshot(session)
    multi = [r for r in week if len(getattr(snap.questions.get(r.question_id), "coverage", ()) or ()) >= 2]
    if len(week) >= 60 and len(multi) / len(week) < 0.1:
        notes.append(
            {
                "kind": "structure",
                "text": "你这周几乎只做单点题。知识点之间的连线还弱，补几道综合题（引擎页「补题」）最划算。",
                "basis": f"本周 {len(week)} 题里只有 {len(multi)} 题同时考到两个以上知识点。",
            }
        )

    # 蒙的比例
    today = date.fromisoformat(study_day(at))
    this_week = [snap.state.daily.get((today - timedelta(days=i)).isoformat(), {}) for i in range(7)]
    answered = sum(d.get("answers", 0) for d in this_week)
    guessed = sum(d.get("guess", 0) for d in this_week)
    if answered >= 50 and guessed / answered >= 0.08:
        notes.append(
            {
                "kind": "guess",
                "text": "这周「蒙的」偏多。蒙对的点引擎不会算你掌握，它们会再回来——这是好事，别跳过。",
                "basis": f"本周 {int(answered)} 题里有 {int(guessed)} 题标了蒙的（{round(guessed / answered * 100)}%）。",
            }
        )
    return notes[:3]


def today_card(session: Session, *, now: datetime) -> dict[str, Any]:
    """「今日达标」卡：最多四行变化 + 今天巩固的区域 + 一句教练点评。"""
    snap = snapshot(session)
    state, names = snap.state, snap.graph.points
    at = as_utc(now)
    day = study_day(at)
    d = state.daily.get(day, {})
    lines: list[dict[str, str]] = []

    def name(pid: str) -> str:
        point = names.get(pid)
        return short_name(point.name) if point else "某个点"

    highlights = state.highlights.get(day, [])
    milestone = max((h for h in highlights if h["kind"] == "milestone"), key=lambda h: h["to_days"], default=None)
    if milestone:
        extra = int(d.get("milestone", 1)) - 1
        more = f"，还有 {extra} 个点" if extra > 0 else ""
        lines.append(
            {"kind": "memory", "text": f"「{name(milestone['point_id'])}」{round(milestone['from_days'])} 天 → 能记 {round(milestone['to_days'])} 天{more}"}
        )
    depth = max((h for h in highlights if h["kind"] == "depth"), key=lambda h: h["depth"], default=None)
    if depth:
        lines.append({"kind": "depth", "text": f"「{name(depth['point_id'])}」升到「{DEPTH_LABELS[min(4, depth['depth'])]}」"})
    cured = next((h for h in highlights if h["kind"] == "cured"), None)
    if cured:
        label = ERROR_LABELS.get(cured["error_type"], cured["error_type"])
        lines.append({"kind": "cured", "text": f"「{name(cured['point_id'])}」的「{label}」毛病治好了"})
    new = int(d.get("new", 0))
    if new:
        lines.append({"kind": "new", "text": f"新学了 {new} 个点，版图又大了一圈"})

    # 今天巩固的区域：按宫殿聚合今天碰过的点
    areas: dict[int, int] = defaultdict(int)
    for pid in state.touched.get(day, ()):
        point = names.get(pid)
        if point is not None:
            areas[point.palace_id] += 1
    titles = dict(session.execute(text("SELECT id, title FROM palaces")).all()) if areas else {}
    regions = [
        {"palace_id": pid, "title": str(titles.get(pid) or ""), "points": n}
        for pid, n in sorted(areas.items(), key=lambda kv: -kv[1])[:4]
    ]

    answers, correct = int(d.get("answers", 0)), int(d.get("correct", 0))
    expected = float(d.get("pred_sum", 0.0))
    if answers and correct >= expected + 2:
        coach = f"今天比引擎预计的多对了 {round(correct - expected)} 题——你比它以为的更扎实。"
    elif answers and correct <= expected - 3:
        coach = "今天比预计少对了几题，多半是新点或久没见的点，明天它们会回来。"
    elif answers:
        coach = "节奏很稳：该记牢的记牢了，没浪费一道题。"
    else:
        coach = "今天还没开始，先来几道热热身。"
    return {
        "day": day,
        "answers": answers,
        "correct": correct,
        "lines": lines[:4],
        "regions": regions,
        "coach": coach,
    }


def short_name(name: str, limit: int = 16) -> str:
    """卡片里的点名：去掉导图标记（[解题关键] 之类），太长就截断。"""
    clean = re.sub(r"\s*[\[【][^\]】]{1,8}[\]】]\s*$", "", name).strip()
    return clean if len(clean) <= limit else clean[: limit - 1] + "…"


def week_of(now: datetime) -> str:
    local: date = as_utc(now).astimezone(BEIJING).date()
    year, week, _ = local.isocalendar()
    return f"{year}-W{week:02d}"


__all__ = ["in_session", "short_name", "today_card", "week_of", "weekly_notes"]
