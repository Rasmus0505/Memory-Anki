"""新宫殿冲刺：把还没做过的新宫殿按学科内章节顺序整宫分到截止日前的每一天。

- 每个学科按章节顺序切成连续的几段，尽量让每天题量接近（动态规划）；
  题量大的学科先排，小学科填进轻的日子。整座宫殿不拆天。
- 进度口径：基础题每道至少答过一次 = 这座宫殿完成。过了日子没完成的进「积压」；
  今天要做的 = 积压 + 今天没完成的。
- 「重排剩余」：已完成的宫殿留在原计划日期，未完成的和后来新加的全新宫殿从今天起重排。
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

DEFAULT_SPRINT_TARGET_DATE = "2026-12-10"


@dataclass(frozen=True)
class SprintPalaceItem:
    palace_id: int
    title: str
    subject_id: int | None
    subject_name: str
    question_count: int
    attempted_count: int
    order_key: tuple[int, ...] = ()

    @property
    def completed(self) -> bool:
        return self.question_count > 0 and self.attempted_count >= self.question_count


def _date_range(start: date, end: date) -> list[date]:
    if end < start:
        raise ValueError("target_date must be on or after the start date")
    span = (end - start).days
    return [start + timedelta(days=offset) for offset in range(span + 1)]


def _assign_subject_sequentially(
    items: list[SprintPalaceItem],
    *,
    num_days: int,
    day_loads: list[int],
) -> list[list[SprintPalaceItem]]:
    """Partition one subject's chapter-ordered palaces into contiguous daily slices via DP."""
    buckets: list[list[SprintPalaceItem]] = [[] for _ in range(num_days)]
    n = len(items)
    if n == 0:
        return buckets
    if num_days == 1:
        buckets[0].extend(items)
        day_loads[0] += sum(item.question_count for item in items)
        return buckets

    prefix = [0] * (n + 1)
    for i, item in enumerate(items):
        prefix[i + 1] = prefix[i] + item.question_count

    running_daily_target = (sum(day_loads) + prefix[n]) / num_days

    # dp[d][i] = min cost to place items[:i] across days[0..d]
    inf = float("inf")
    dp = [[inf] * (n + 1) for _ in range(num_days)]
    parent = [[0] * (n + 1) for _ in range(num_days)]

    for i in range(n + 1):
        load = day_loads[0] + prefix[i]
        dp[0][i] = (load - running_daily_target) ** 2
        parent[0][i] = 0

    for d in range(1, num_days):
        for i in range(n + 1):
            for prev_i in range(i + 1):
                seg_q = prefix[i] - prefix[prev_i]
                # Small penalty for leaving an empty day when items remain
                empty_penalty = 50.0 if (seg_q == 0 and n >= num_days) else 0.0
                cost = (
                    dp[d - 1][prev_i]
                    + (day_loads[d] + seg_q - running_daily_target) ** 2
                    + empty_penalty
                )
                if cost < dp[d][i]:
                    dp[d][i] = cost
                    parent[d][i] = prev_i

    cur_i = n
    for d in range(num_days - 1, -1, -1):
        prev_i = parent[d][cur_i]
        buckets[d] = items[prev_i:cur_i]
        day_loads[d] += prefix[cur_i] - prefix[prev_i]
        cur_i = prev_i

    return buckets


def schedule_new_palaces_balanced(
    palaces: list[SprintPalaceItem],
    *,
    start_date: date,
    target_date: date,
) -> list[dict[str, Any]]:
    """Assign whole palaces across [start_date..target_date] in per-subject chapter order."""
    days = _date_range(start_date, target_date)
    num_days = len(days)
    day_buckets: list[list[SprintPalaceItem]] = [[] for _ in range(num_days)]
    day_loads = [0 for _ in range(num_days)]

    by_subject: dict[int, list[SprintPalaceItem]] = defaultdict(list)
    for item in palaces:
        by_subject[item.subject_id or 0].append(item)

    # Schedule larger subjects first so smaller subjects fill in the lighter days.
    subject_groups = sorted(
        by_subject.items(),
        key=lambda kv: (-sum(p.question_count for p in kv[1]), kv[0]),
    )

    for _sid, items in subject_groups:
        ordered = sorted(
            items,
            key=lambda item: (item.order_key or (item.palace_id,), item.palace_id),
        )
        assigned = _assign_subject_sequentially(
            ordered,
            num_days=num_days,
            day_loads=day_loads,
        )
        for d_idx, chunk in enumerate(assigned):
            day_buckets[d_idx].extend(chunk)

    result: list[dict[str, Any]] = []
    for day, items in zip(days, day_buckets, strict=True):
        result.append(
            {
                "date": day.isoformat(),
                "palace_ids": [item.palace_id for item in items],
            }
        )
    return result


def build_sprint_plan_payload(
    *,
    plan_days: list[dict[str, Any]],
    palaces_by_id: dict[int, SprintPalaceItem],
    today: date,
    target_date: date,
    created_at: str | None = None,
) -> dict[str, Any]:
    """Compute live progress, today's queue, and pace status for a saved sprint plan."""
    days_out: list[dict[str, Any]] = []
    total_palaces = 0
    completed_palaces = 0
    total_questions = 0
    attempted_questions = 0
    expected_palaces_by_today = 0
    backlog_palace_ids: list[int] = []
    today_palace_ids: list[int] = []
    today_pending_palace_ids: list[int] = []

    today_iso = today.isoformat()
    seen_ids: set[int] = set()

    for entry in plan_days:
        day_str = str(entry.get("date") or "")
        raw_ids = entry.get("palace_ids") or []
        palace_entries: list[dict[str, Any]] = []
        day_total_q = 0
        day_attempted_q = 0
        day_completed_palaces = 0

        for pid in raw_ids:
            item = palaces_by_id.get(int(pid))
            if item is None or item.question_count <= 0 or item.palace_id in seen_ids:
                continue
            seen_ids.add(item.palace_id)
            is_done = item.completed
            total_palaces += 1
            total_questions += item.question_count
            attempted_questions += min(item.attempted_count, item.question_count)
            day_total_q += item.question_count
            day_attempted_q += min(item.attempted_count, item.question_count)
            if is_done:
                completed_palaces += 1
                day_completed_palaces += 1
            if day_str <= today_iso:
                expected_palaces_by_today += 1
            if day_str < today_iso and not is_done:
                backlog_palace_ids.append(item.palace_id)
            elif day_str == today_iso:
                today_palace_ids.append(item.palace_id)
                if not is_done:
                    today_pending_palace_ids.append(item.palace_id)

            palace_entries.append(
                {
                    "palace_id": item.palace_id,
                    "title": item.title,
                    "subject_id": item.subject_id,
                    "subject_name": item.subject_name,
                    "question_count": item.question_count,
                    "attempted_count": min(item.attempted_count, item.question_count),
                    "completed": is_done,
                }
            )

        days_out.append(
            {
                "date": day_str,
                "is_today": day_str == today_iso,
                "is_past": day_str < today_iso,
                "total_palaces": len(palace_entries),
                "completed_palaces": day_completed_palaces,
                "total_questions": day_total_q,
                "attempted_questions": day_attempted_q,
                "palaces": palace_entries,
            }
        )

    delta_palaces = completed_palaces - expected_palaces_by_today
    if backlog_palace_ids:
        pace_status = "behind"
    elif delta_palaces > 0:
        pace_status = "ahead"
    else:
        pace_status = "on_track"

    launch_palace_ids = backlog_palace_ids + today_pending_palace_ids
    days_remaining = max(0, (target_date - today).days + 1)

    return {
        "target_date": target_date.isoformat(),
        "today": today_iso,
        "days_remaining": days_remaining,
        "created_at": created_at,
        "total_palaces": total_palaces,
        "completed_palaces": completed_palaces,
        "total_questions": total_questions,
        "attempted_questions": attempted_questions,
        "pace_status": pace_status,
        "backlog_palace_ids": backlog_palace_ids,
        "today_palace_ids": today_palace_ids,
        "today_pending_palace_ids": today_pending_palace_ids,
        "launch_palace_ids": launch_palace_ids,
        "days": days_out,
    }


def rebalance_days(
    saved_days: list[dict[str, Any]],
    *,
    palaces_by_id: dict[int, SprintPalaceItem],
    today: date,
    target_date: date,
) -> list[dict[str, Any]]:
    """重排剩余：已完成的留原日期，其余（含新加的全新宫殿）从今天起重新分配。"""
    completed_by_date: dict[str, list[int]] = {}
    tracked: set[int] = set()
    completed: set[int] = set()
    for entry in saved_days:
        day_str = str(entry.get("date") or "")
        for raw in entry.get("palace_ids") or []:
            pid = int(raw)
            tracked.add(pid)
            item = palaces_by_id.get(pid)
            if item is not None and item.completed and pid not in completed:
                completed_by_date.setdefault(day_str, []).append(pid)
                completed.add(pid)
    remaining = [
        item
        for pid, item in palaces_by_id.items()
        if not item.completed and (pid in tracked or item.attempted_count == 0)
    ]
    future = schedule_new_palaces_balanced(remaining, start_date=today, target_date=target_date)
    merged = dict(completed_by_date)
    for entry in future:
        merged.setdefault(entry["date"], []).extend(entry["palace_ids"])
    return [{"date": day, "palace_ids": ids} for day, ids in sorted(merged.items())]


__all__ = [
    "DEFAULT_SPRINT_TARGET_DATE",
    "SprintPalaceItem",
    "build_sprint_plan_payload",
    "rebalance_days",
    "schedule_new_palaces_balanced",
]
