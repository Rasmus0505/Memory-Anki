# study 模块

新核心的持久化层（第 3 阶段起）。计算全部在 `study_engine`，这里只负责读写新表：

- `review_log`：复习记录，只追加；`unit_schedule` 是由它算出的当前排期缓存
- `study_round` + `study_round_event`：一轮的范围/设置 + 事件流（一轮进度只存这一份）
- `question_attempt`：做题记录

`application/legacy_import.py` 把旧表一次性导入（旧表只读、可重复运行）。导入以旧库**当前存的排期**为起点，不从评分历史重算。
