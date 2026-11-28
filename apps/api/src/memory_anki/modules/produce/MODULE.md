# 模块：produce

## 状态
活跃 —— 拥有脑图导入、备份转移入口与筛选复制导出工作台

## 负责
只读聚合学科、章节、宫殿、有效复习单元与题目；统一筛选、统计和 Markdown / 文本 / JSON 格式化。预览最多 30,000 字，复制和下载使用全文。

## 公共入口
api.py、presentation/import_router.py、presentation/export_router.py

## 依赖于
只通过 content.api、knowledge.api、memory.api、quiz.api、backups.api 组合数据。导出查询不调用 reconcile、flush 或 commit，不触发学习状态更新。
