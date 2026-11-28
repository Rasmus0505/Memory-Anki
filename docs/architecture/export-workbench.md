# 复制导出工作台

## 归属

- 后端：`modules/produce`（`presentation/export_router.py` → `application/export_bundle.py`）。
- 前端：`modules/produce`（`/export`，`pages/ExportPage.tsx` 只做挂载）。
- 跨模块数据只经 `content.api`、`knowledge.api`、`memory.api`、`quiz.api` 的只读函数获取，`produce` 不直接访问其他模块的 ORM 表。

## 接口

`POST /api/v1/produce/export-bundle` 与 `GET /api/v1/produce/export-catalog`。

- 请求体字段与 `domain/export_schemas.py` 一致；响应返回 `content`、`stats`、`suggested_filename`、`truncated`、`notices`。
- `response_mode=preview` 时内容最多 30,000 字并置 `truncated`；`full` 返回全文，供复制和下载。
- 只读：不调用 `reconcile`、`flush`、`commit`，不产生离线写入，不改变复习状态。

## 筛选语义

- 学习状态与复习状态作用于复习单元；勾选后只保留含命中单元的宫殿。
- 题目筛选作用于题目，`only_palaces_with_matching_questions` 反向收窄宫殿。
- 错题档位：`once` 为错 1 次，`repeated` 为错 ≥ 2 次，`latest_wrong` 要求最近一次作答仍错。
- 来源只区分后端明确标注的 `exam` / `ai`，未知来源不冒充真题。

## 前端契约

- 类型集中在 `shared/api/contracts/produce.ts`（手写，唯一事实来源），不恢复整份 `shared/api/generated.ts` 生成轨。
- 提示词保存在 `localStorage` 的 `memory-anki.export-prompt`，不进入服务端。
- 路由 `/export` 在 `routeManifest.ts` 登记；桌面书脊导航末位一级入口，手机端进入「更多」抽屉，命令面板可搜索。
- 旧入口（宫殿编辑器、做题菜单）保留，并带 `?palace_ids=` 跳转自动勾选。

## 门禁

- 主学习导航必须保持 `随心 / 随心做题 / 知识 / 英语 / 创建 / 进度`，`复制导出` 作为末位工具入口；调整时同步 `tools/check_architecture.py` 与 `tools/test_check_architecture.py`。
- 题干标记入口只由共享的 `FreestyleScopeQuizDialog` 承载；`palaceQuizCards.tsx` 只负责来源徽标与答案预览，不再作为答题宿主。
