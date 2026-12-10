# 模块：learning_engine

## 状态
活跃 —— 自适应刷题引擎的持久化、接口与后台 AI 任务（设计：doc/刷题流引擎设计白皮书.md）。

## 负责
知识点层（bootstrap / AI 划点）、关系网与体检、题-点覆盖、题目元数据、引擎状态缓存、
答后瞬间、今日达标、成长报告、引擎体检、历史回放门槛、AI 用量与每日上限。

## 依赖
纯计算核心在 `study_engine/adaptive`（零 I/O、可回放）。这里只做读写与编排。

## 禁止
不改写 question_attempt / review_log；所有状态都从做题记录推导，可随时清空缓存重算。

## 公共接口
- `public/commands.py` — 写意图
- `public/queries.py` — 读意图

## 跨模块规则
只导入 `memory_anki.modules.learning_engine.public`。绝不要导入另一个模块的 application/infrastructure/presentation。
