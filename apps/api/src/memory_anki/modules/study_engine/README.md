# 学习引擎 `study_engine`

纯计算：输入"状态 + 事件 + 此刻"，输出"新状态"。不碰数据库、界面、系统时钟，只依赖标准库和官方 `fsrs` 库。架构检查 `check_study_engine_purity` 强制：单文件 ≤ 400 行、禁止其他依赖、禁止读时钟。

对外只用 `__init__.py` 导出的名字（刷题相关的从 `quiz_pool` / `quiz_progress` / `quiz_round` 取）。

## 文件

| 文件 | 管什么 |
|---|---|
| `calendar.py` | 学习日：北京时间凌晨 3 点换日；当天最晚重练时刻 |
| `fsrs_card.py` | FSRS 记忆卡状态与官方库换算（引擎里唯一 import `fsrs` 的地方） |
| `day_rules.py` | 锚定期（20 分钟复查 → 隔夜 → +3/+5）、困难/年轻卡/遗忘恢复三条护栏、±5% 稳定抖动 |
| `day_booking.py` | 一次评分落到哪一天 |
| `intraday.py` | 当天再出现：首次通过 20 分钟复查；忘记 10 分钟 / 1 小时 / 3 小时，三次后排明天 |
| `horizon.py` | 考试冲刺上限：不排到考试之后，拉回考前一周内分散 |
| `rating.py` | `rate()` 评一次分、`preview()` 四个按钮的结果 |
| `due.py` | 到期 / 可出（当天复查时间到了才出）与出卡顺序 |
| `quiz_pool.py` | 刷题做题池：本轮单元及其根路径上的题 + 新宫殿冲刺整宫；排除、跳过、AI 题、题型过滤；按种子洗牌 |
| `quiz_progress.py` | 范围变化时进度怎么合并：做过的排前面，移出范围的做过题停放，删掉的不再出现 |
| `quiz_round.py` | 一轮刷题 = 事件归约；事件编号唯一，重发只算一次 |
| `shuffle.py` | 按种子稳定洗牌 |

## 正确性证据

- `tools/golden_master/verify_engine.py`：对旧版行为快照，197 个单元 × 5 个时刻 × 4 个评分按钮 + 到期集合，3945 条全部一致
- `tools/golden_master/verify_quiz_pool.py`：主刷题流 5 个时刻（389 → 3130 题）的题目、顺序、已做、当前位置、停放全部一致
- `tests/test_study_engine_differential.py`：3000 个随机场景、每个最多 8 次连续评分，与旧排期逐步对拍；排期分支覆盖 100%
- `tests/test_study_engine_quiz_differential.py`：全部排序设置组合与范围合并，与旧实现逐条对拍
- `tests/test_study_engine_units.py`：换日、到期、重练节奏、冲刺上限、事件幂等、删题撤销回原位
