# 模块：quiz

## 状态
活跃 —— 拥有当前的题目和测验学习契约。

## 负责
题目、绑定、生成工作区、错题集

## 迁移自
- palace_quiz

## 禁止
不得涉及正式复习会话生命周期

## 公共接口
- `public/commands.py` — 写意图
- `public/queries.py` — 读契约

## 选择题契约
- 单选题：`answer_payload.correct_option_id`；作答提交 `selected_option_id`。
- 多选题：`answer_payload.correct_option_ids`（≥2 个，按选项顺序）；作答提交 `selected_option_ids`，按集合完全一致判对。
- 前端 `QuizQuestionInteraction` 检测到 `correct_option_ids` 时渲染多选切换 + 提交按钮，提交前 `isQuizChoiceAttemptClosed` 保持未关闭。

## 跨模块规则
只导入 `memory_anki.modules.quiz.public`。绝不要导入另一个模块的 application/infrastructure/presentation。
