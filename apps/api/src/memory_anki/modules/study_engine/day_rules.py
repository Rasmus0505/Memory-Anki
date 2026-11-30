"""按天排期的产品规则（FSRS 之外的那部分）。

- **锚定期**（新卡，``early_step == 0``）：第一次通过先 20 分钟后复查，再第二天
  隔夜复查。隔夜「记得」排 +3 天并交给 FSRS；「轻松」+5 天（第一次就「轻松」
  直接 +3 天、跳过复查）；「困难」只再要一个隔夜（+1 天）；「忘记」当天重练。
- **FSRS 期**（``early_step >= 1``）：FSRS 排，外加三条护栏——「困难」不得拉长
  间隔（上次间隔的 0.8–1.0 倍）；10 天以内「记得/轻松」最多 2.5 / 3.5 倍；成熟卡
  （≥14 天）遗忘后隔夜确认通过，恢复为遗忘前间隔的一部分。
- 7 天及以上的间隔按单元编号做 ±5% 稳定抖动，避免同一天扎堆。
"""

from __future__ import annotations

import hashlib

from .fsrs_card import LEGACY_STAGE_INTERVALS

MIN_PASSED_INTERVAL_DAYS = 1
RETRY_AFTER_CARDS = 3

ANCHOR_PHASE_STEP = 0
ANCHOR_GRADUATED_STEP = 1
ANCHOR_STEP_DAYS = 1
ANCHOR_PASS_DAYS = 3
ANCHOR_EASY_DAYS = 5
ANCHOR_HARD_DAYS = 1
ANCHOR_FIRST_EASY_DAYS = 3
MIN_PASSED_STAGE_INDEX = 1

HARD_RATIO_MIN = 0.8
GOOD_CAP_RATIO = 2.5
EASY_CAP_RATIO = 3.5
CAP_MAX_PREVIOUS_DAYS = 10
LAPSE_MIN_PREVIOUS_DAYS = 14
LAPSE_RECOVERY_RATIO: dict[int, float] = {2: 0.25, 3: 0.30, 4: 0.35}

FUZZ_MIN_INTERVAL_DAYS = 7
FUZZ_RATIO = 0.05


def clamp_stage(stage_index: int) -> int:
    return max(0, min(int(stage_index), len(LEGACY_STAGE_INTERVALS) - 1))


def stage_for_interval(interval_days: int) -> int:
    days = max(0, int(interval_days))
    selected = 0
    for index, interval in enumerate(LEGACY_STAGE_INTERVALS):
        if interval > days:
            break
        selected = index
    return selected


def infer_legacy_early_step(*, booked_gap_days: int) -> int:
    """旧四步阶梯的位置（计数器出现之前评过分的单元用）。"""
    gap = max(0, int(booked_gap_days))
    if gap <= 1:
        return 0
    if gap == 2:
        return 1
    if gap == 3:
        return 2
    return 3


def migrate_legacy_early_step(value: int) -> int:
    return ANCHOR_GRADUATED_STEP if int(value) >= 1 else ANCHOR_PHASE_STEP


def anchor_interval_days(*, rating: int, step_pending: bool, was_passed: bool) -> int:
    if step_pending or not was_passed:
        return ANCHOR_FIRST_EASY_DAYS if rating >= 4 else ANCHOR_STEP_DAYS
    if rating >= 4:
        return ANCHOR_EASY_DAYS
    if rating >= 3:
        return ANCHOR_PASS_DAYS
    return ANCHOR_HARD_DAYS


def next_anchor_step(
    *, rating: int, early_step: int | None, step_pending: bool, was_passed: bool
) -> int | None:
    if early_step is None:
        return None
    if int(early_step) >= ANCHOR_GRADUATED_STEP:
        return ANCHOR_GRADUATED_STEP
    if rating <= 1:
        return ANCHOR_PHASE_STEP
    if step_pending or not was_passed:
        return ANCHOR_GRADUATED_STEP if rating >= 4 else ANCHOR_PHASE_STEP
    return ANCHOR_GRADUATED_STEP if rating >= 3 else ANCHOR_PHASE_STEP


def hard_band_days(previous_interval_days: int) -> tuple[int, int]:
    previous = int(previous_interval_days)
    if previous <= 0:
        return (1, 1)
    low = max(1, round(previous * HARD_RATIO_MIN))
    return (low, max(low, previous))


def young_cap_days(*, rating: int, previous_interval_days: int) -> int | None:
    previous = int(previous_interval_days)
    if previous <= 0 or previous >= CAP_MAX_PREVIOUS_DAYS:
        return None
    ratio = EASY_CAP_RATIO if rating >= 4 else GOOD_CAP_RATIO
    return max(1, int(previous * ratio))


def lapse_recovery_days(*, rating: int, original_interval_days: int) -> int:
    ratio = LAPSE_RECOVERY_RATIO.get(int(rating), LAPSE_RECOVERY_RATIO[3])
    return max(1, round(max(0, int(original_interval_days)) * ratio))


def fuzz_offset(interval: int, seed: str) -> int:
    span = max(1, round(interval * FUZZ_RATIO))
    digest = hashlib.blake2b(seed.encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(digest, "big") % (2 * span + 1) - span
