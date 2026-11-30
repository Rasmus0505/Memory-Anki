# Memory Anki AI 项目上下文

> 本文档是 Memory Anki 给 AI 编程模型使用的主项目说明。目标不是从零复现全部实现细节，而是让新的 AI 会话能快速理解：这是个什么产品、仓库怎么分层、应该从哪里入手、哪些边界不能碰、改完要怎么验证。
>
> `PROJECT_DOCUMENTATION.md` 已被本文档替代。后续不要再创建或维护旧长文档。

---

## 1. 项目定位

Memory Anki 是一个自用的本地学习产品，核心是“记忆宫殿 + 间隔重复 + AI 辅助知识生产”。PWA 使用完整桌面端前端，默认入口是 `/freestyle`，不再维护单独移动端应用或 `/m` 功能面。

它不是公开 SaaS，不面向多用户，也不需要把数据上传到云服务。主要运行在两台 Windows 电脑上，运行时数据（数据库与附件）放在每台电脑各自的同步数据文件夹中；**不要**使用固定盘符、`MemoryAnki-Sync` 或百度同步目录作为运行时约束。设备间由应用外的同步工具同步文件，应用本身不实现文件同步。PWA 通过本机后端和 Tailscale 私有网络访问，不是独立后端或公网服务。因此代码修改时最重要的隐含约束是：**不能写出只能在当前电脑运行的路径、配置或数据假设**。

当前产品能力大致包括：

| 能力域 | 说明 |
|---|---|
| 记忆宫殿 `palaces` | 宫殿、挂钩、分段、迷你宫殿、附件、版本快照、结构编辑。宫殿焦点练习已退役。根节点永久标记会生成「整宫」单元（整座宫殿一个复习单元） |
| 复习 `reviews` | 每个记忆单元独立排期：新卡采用二段定锚（当天 20 分钟复查 → 第 2 天隔夜检验），之后交给受控 FSRS（目标记忆率 90%，基准最长 365 天，叠加 ±5% 抖动后实际最多约 383 天）；具体评分分支见 `docs/复习排期设计.md`。保留同日重试、提前复习不改期等产品规则；「睡前复习」追加今天已评分的复习单元，只记录不改排期。宫殿/分段/迷你宫殿多粒度复习、队列与进度。`stage_index` 只是间隔的兼容投影，界面显示真实间隔 |
| 测验 `quiz` | 选择题、简答题、手动增删改查、答题与做题叠加层 |
| 思维导图导入 `produce` | 手动 JSON、Markdown、整库导入导出；“文字转脑图”走 JSON 路径 |
| 知识体系 `knowledge` | 学科、章节树、知识导入、章节与宫殿/题目联动 |
| 英语学习 `english` / `english_lookup` | 英语刷题流（`/english/practice` 独立导航入口，含二刷、盲标与独立卡点回访池）；听力课程与看视频敲字幕、完形阅读（`/english/listening`、`/english/cloze`）；查词翻译 |
| 随心模式 `freestyle` | 面向当天训练的沉浸刷卡流（`/freestyle`）与刷题流（`/freestyle/quiz`）；PWA 默认入口为 `/freestyle/quiz` |
| 学习会话 `session` | 宫殿练习、分段、迷你宫殿、复习等会话进度 |
| 仪表盘 `dashboard` | 今日复习、近期状态、新宫殿概览；不统计学习时长 |
| 成长 `progression`（后端） | 经验、等级、委托、印章的只读投影（`GET /api/v1/progression/overview`）。前端不展示，无 `modules/progression`，`/growth` 旧地址转到 `/dashboard` |
| 反馈导演 `shared/fx` | 统一反馈运行时：`cue()` → 配方 → 声音 / 震动 / CSS 果冻动效 / DOM 小动效，owner 作用域取消。无粒子、无 WebGL、无 FX Lab |
| 主题包 `shared/theme` | 单一 `study` 主题（纸墨书房），只含翻页/翻开时长与 `theme-color`；不随成长解锁 |
| PWA `pwa` | 通过 Tailscale 访问完整桌面端前端，默认进入 `/freestyle` |
| 设置 `settings` | AI 模型注册、场景模型、提示词、复习参数、客户端偏好 |
| 备份 `backups` | 启动/关闭/周期备份、宫殿版本、数据库恢复 |

---

## 2. 技术栈与运行模型

### 2.1 后端

- Python 3.12+
- FastAPI
- SQLAlchemy 2.0
- SQLite WAL
- Alembic
- pydantic-settings
- pytest、ruff、mypy、import-linter

后端包位于 `apps/api/src/memory_anki`，采用 src layout。生产/本地运行时由 FastAPI 提供 `/api/v1/*` JSON API，并在前端构建产物存在时同时托管单页应用。

### 2.2 前端

- React 19
- TypeScript
- Vite 8
- React Router 7
- TanStack Query
- Radix UI
- Tailwind CSS 4
- lucide-react
- Vitest

前端位于 `apps/web`，只使用 npm。`apps/web/package.json` 中锁定 `packageManager: npm@11.11.0`，依赖锁文件是 `package-lock.json`。

### 2.3 运行端口与数据位置

- 后端默认端口：`127.0.0.1:8012`
- 开发模式：显式运行 Vite 时使用 `127.0.0.1:5173`，并将 `/api` 代理到 `127.0.0.1:8012`
- 生产/日常本地启动：Electron 桌面端和手机 PWA 共用 `127.0.0.1:8012`，后端同时服务 API 和已构建前端
- PWA 私有访问：Tailscale Serve 将当前设备的 HTTPS 地址转发到 `http://127.0.0.1:8012`，手机访问脚本输出的 HTTPS 地址并追加 `/freestyle`
- 运行时数据默认：`%LOCALAPPDATA%\MemoryAnki`（仅作未配置时的回退；日常数据应放在本机同步数据文件夹）
- 可用 `MEMORY_ANKI_HOME` 覆盖运行时数据目录；当 `local-config/memory-anki.local.json` 配置了 `local_app_home`（含 `vol:<卷标>/...`）但目标卷未挂载时，后端**强制失败拒绝启动**，绝不静默回退到 `%LOCALAPPDATA%\MemoryAnki` 造成双库脑裂
- 同步数据目录：每台电脑在 `local_app_home` 填本机实际同步文件夹（例如 `F:\memory anki data`），不要写死盘符
- 跨设备同步：完全在应用外完成；应用不读取或写入同步配置，也不提供应用内同步流程
- SQLite 使用约束：同一时间只允许一台设备写入同步目录；切换设备前先停止应用并等待同步完成。不要在同步忽略规则中排除数据库、附件或上传目录
- 本地设备身份配置：`local-config/memory-anki.local.json`（gitignore，模板见 `local-config/memory-anki.local.example.json`）

运行时数据、真实密钥、数据库、日志、上传文件、生成文件等不要提交到 git。

---

## 3. 仓库结构

```text
Memory Anki/
├── AGENTS.md                   AI 工具自动发现的硬性项目规则
├── AI_PROJECT_CONTEXT.md       当前这份 AI 主上下文文档
├── .env.example                环境变量示例，真实 .env 不提交
├── start-all.bat               本地统一启动脚本（PWA 与桌面端）
├── apps/
│   ├── api/                    FastAPI 后端
│   ├── web/                    React + Vite 前端
│   ├── shared/                 跨应用静态数据
│   └── desktop-timer/          Electron 桌面壳
├── tools/                      启动、停止、配置、自启、备份、迁移、架构检查、内容处理脚本
├── docs/                      产品说明、排期文档、故障档案、门禁资产（索引见 docs/README.md）
├── local-config/               每台电脑自己的本地配置
├── runtime-data/               本地运行数据目录，原则上不提交用户数据
├── ralph/                      Ralph 自动化代理使用的 PRD 数据
└── docx/                       产品想法、功能规划、执行清单、需求笔记（不在 git 仓库内，位于百度网盘同步盘）
```

重要提醒：

- `docx/` 里有大量产品笔记，适合理解功能意图，但不要把它当成已实现代码。
- `docx/移动端重构/` 与 `docx/移动端完善/` 是移动 PWA 的历史计划/交付记录，不能替代当前代码状态和 `PWA.md`。
- `runtime-data/` 和 `local-config/` 涉及设备和本地运行状态，改动要谨慎。
- 当前仓库经常有未提交的大量并行改动。任何任务开始前都要看 `git status`，不要覆盖别人的工作。

---

## 4. 后端结构

后端源码根目录：

```text
apps/api/src/memory_anki/
├── app/                  FastAPI app 装配、启动流程、运行时准备
├── core/                 配置、路径、日志、时间、运行时
├── infrastructure/       数据库、ORM 表、迁移、LLM 网关等基础设施
├── modules/              业务模块
└── __init__.py
```

### 4.1 `app/`

常见入口：

- `main.py`：FastAPI app、路由挂载、中间件、静态文件回退
- `startup_runtime.py`：启动模式、运行时初始化
- `startup_warmup.py`：启动预热
- `runtime_prepare.py`：运行时准备入口

后端路由一般挂在 `/api/v1` 下。修改 API 表面时要同步前端 API contract/generated types 和最小测试。

### 4.2 `core/`

这里放跨业务模块的基础能力：

- `config.py`：环境变量、运行目录、默认配置、AI provider 配置
- `runtime.py` / `runtime_paths.py`：运行时信息与路径解析
- `logging.py` / `request_logging.py`：日志与请求日志
- `time.py`：时间处理
- `migration.py`：迁移相关支持

新增运行时路径、持久化位置或环境变量时，必须写清跨设备影响，避免只在一台电脑可用。

### 4.3 `infrastructure/`

数据库相关主要在：

```text
apps/api/src/memory_anki/infrastructure/db/
├── _tables/               SQLAlchemy 表定义
├── models.py              兼容门面/re-export
└── migrations.py          Alembic upgrade 支持
```

LLM 相关主要在：

```text
apps/api/src/memory_anki/infrastructure/llm/
```

原则：

- ORM、外部服务、文件系统细节留在 infrastructure 或 application 边界附近。
- domain 层不要感知 FastAPI、SQLAlchemy session、环境变量、文件路径或外部 AI 网关。

### 4.4 `modules/`

业务模块通常按以下层次组织：

```text
modules/<feature>/
├── domain/             纯领域类型与规则
├── application/        用例编排、服务、端口、DTO
├── infrastructure/     仓储、外部依赖实现
└── presentation/       FastAPI router / HTTP 层
```

不是每个模块都有完整四层，但架构方向按这个模型理解。

常见后端模块（现行目录名；`palaces` / `palace_quiz` / `reviews` / `sessions` / `freestyle` / `persistence` 已退役或更名）：

| 模块 | 主要职责 |
|---|---|
| `content` | 宫殿、分段、迷你宫殿、导入导出、标题同步、宫殿编辑器 |
| `quiz` | 题目手动增删改查、答题、做题叠加层 |
| `memory` | 复习队列、提交结果、调度策略、进度投影 |
| `session` | 学习会话进度 |
| `knowledge` | 学科、章节、知识导入 |
| `mindmap_document` | 思维导图文档规则与快照 |
| `practice` | 随心训练 feed、轮次与卡片队列 |
| `reminders` | 复习提醒设置、Bark 推送与定时投递日志 |
| `progression` | 经验、等级、委托、印章的只读投影（前端不展示） |
| `produce` | JSON、Markdown、整库导入导出 |
| `settings` | AI 模型注册表、提示词、复习设置 |
| `dashboard` | 聚合页面数据 |
| `english` | 英语听写课程、本地字幕导入与句级拼写；听力课程生成会经 AI 运行时调用 ASR 与翻译（本地字幕导入路径不调用） |
| `english_lookup` | 词典查词与翻译引擎 |
| `exam` | 考试日期、星级权重、导图抽查 |
| `backups` | 启停备份、版本快照、恢复 |
| `search` | 全局搜索 |

---

## 5. 前端结构

前端源码根目录：

```text
apps/web/src/
├── app/                 应用壳、Provider、路由装配
├── pages/               路由级页面组合
├── widgets/             跨模块组合的页面级部件
├── modules/             按业务能力组织的前端模块
├── platform/            浏览器副作用端口
├── pwa/                 Service Worker 注册
├── shared/              可复用基础能力
├── test/                测试 setup
├── main.tsx             前端入口
└── index.css            全局样式
```

### 5.1 `app/`

- `providers/`：全局 Provider 和客户端偏好初始化
- `router/`：路由装配、页面级 route wrapper
- `shell/`：应用壳、导航、布局

规则：`app/router` 尽量只做路由装配，不承载复杂业务逻辑。

### 5.2 `modules/`

前端业务能力统一放在 `apps/web/src/modules/*`，当前模块包括：

`backup`、`content`、`dashboard`、`english`、`english-lookup`、`exam`、`memory`、`mindmap`、`practice`、`produce`、`quiz`、`search`、`session`、`settings`。

模块内部按 `domain`、`application`、`ui`、`api` 组织；模块之间通过 `public.ts`、共享端口或页面/组件组合通信。

### 5.3 `pages/` 与 `widgets/`

路由页面放在 `pages/`，跨模块组合的页面级部件放在 `widgets/`。页面通过各模块 `public.ts` 组合能力，不把领域逻辑或直连后端 API 放进 page 文件。

### 5.4 `shared/`

只能放真正跨功能复用的基础能力：

- API helper、contracts、generated types
- 通用组件
- mind-map host
- feedback/toast/audio（合成音数据源与播放器）
- fx 反馈导演（`shared/fx`）
- theme 主题包与 ambient 氛围层
- keyboard
- persistence
- preferences
- logs
- hooks

硬规则：`shared` 不依赖 `app` 或业务模块；业务模块通过公开入口使用 shared 能力。

---



### 5.5 思维导图架构入口

思维导图已拆为明确边界，详细说明见 `docs/architecture/mindmap.md`：

- `modules/content/domain/mindmap-document-entity`：纯文档类型、命令、选择器和持久化 reducer。
- `shared/ui/mindmap-canvas`：无业务语义的 React Flow 画布。
- `modules/content/ui/mindmap-editor`：编辑器运行时、capability 组合和持久化 Adapter。
- 宫殿、知识、复习模块：各自组合能力，不向通用画布增加业务条件。

后端对应 `mindmap_document`、宫殿/知识各自的 `editor_*` 用例。`mindmap_learning` 已退役（见 `docs/architecture/context-map.yaml` 与 `docs/architecture/mindmap.md`），不要重建空模块。不要重新使用旧 `modules/mindmap/application/editor_state_*` 路径。

### 5.6 感官运行时入口

动效、声音与触感有统一门面，业务代码只声明「发生了什么」，不自行实现：

- `shared/fx`：`cue()` / 配方 / owner 取消 / 声音、震动与 CSS 果冻动效（原 `docs/architecture/fx-director.md` 已随 2026-11-04 清理删除，契约以代码与检查脚本为准）。
- `shared/feedback/mindmap-audio`：程序化合成音数据源、音色池、`AudioContext` 生命周期、静音分区与场景音量门。
- `shared/theme`：单一 `study` 主题包（翻页/翻开时长、`theme-color`）。
- 硬规则：业务组件不得直接实例化 WebGL / WebAudio，不做粒子或 canvas 特效；带延迟的步骤必须挂在 cue 的 `FxPlayback` owner 上。React 包不导入 three/gsap，不实例化 WebGL。

### 5.7 统一质量入口

本地开发、AI 修改与 CI 使用同一组门禁：

- 快速检查：`python tools/quality_gate.py`
- 完整交付：`python tools/quality_gate.py --full`
- 启动器冒烟（改动运行时启动、打包、迁移、依赖、前端构建产物或启动脚本后）：`python tools/quality_gate.py --launchers`
- 当前架构地图与迁移顺序：`docs/architecture/README.md`（2026-11-04 后只保留门禁消费的最小集；整体架构以本文档与各模块 `MODULE.md` 为准，文档索引见 `docs/README.md`）

## 6. 架构边界和修改原则

修改代码前先确认三类 owner：

- 数据 owner：哪张表、哪个 repository、哪个模块拥有数据
- API owner：哪个后端 router/application service 对外提供能力
- UI owner：哪个 feature/page/component 负责交互

默认只在 owner 内修改。跨 owner 时使用 public contract、barrel、port 或 application service，不要直接绕到别人模块的私有实现。

后端规则：

- router 不写业务流程，不直接堆 ORM 查询。
- application 编排用例，调用仓储/端口/服务。
- domain 不依赖 application 或 presentation。
- application 不依赖 presentation。
- 跨模块不要 import 对方的私有 repository、ORM 模型或 presentation。

前端规则：

- `shared` 不依赖 `app` 或业务模块。
- `app/router` 只做路由装配。
- 页面逻辑优先放在 feature 内部 hook/model。
- API contract 变化要同步 `shared/api/contracts`、生成类型和调用方测试。
- 动效/声音/触感一律经 `@/shared/fx` 的 `cue()`；带延迟的步骤挂在 `FxPlayback` owner 上，不裸用 `setTimeout`。
- E2E 必须封闭：`apps/web/e2e/*.spec.ts` 从 `./fixtures` 导入 `test`/`expect`，不得指向真实 `8012` 服务。规则由 `tools/check_architecture.py` 的 `check_e2e_hermetic` 强制，`apps/web/e2e/fixtures.ts` 是唯一入口。

架构规则来源：

- `AGENTS.md`
- `apps/api/pyproject.toml` 的 import-linter 配置
- `tools/check_architecture.py`
- `docs/README.md`：文档索引（现行 / 历史 / 门禁资产）
- `docs/architecture/`：只保留 `tools/check_architecture.py` 直接消费的 10 份门禁资产；架构性修改前必须阅读其中的 README 与对应守卫文档
- `apps/**/MODULE.md`：模块级职责与边界

2026-11-04 已删除其余 30 份旧架构说明，不要再从历史提交整批恢复。需要新增架构说明时，写进 `AI_PROJECT_CONTEXT.md` 或对应模块 `MODULE.md`；确需新增门禁守卫文档时，再放进 `docs/architecture/` 并同步检查脚本。

---

## 7. 开发与运行命令

### 7.1 后端安装

```powershell
cd apps/api
python -m pip install -r requirements-dev.txt
python -m pip install -e .
```

### 7.2 前端安装

```powershell
cd apps/web
npm ci
```

### 7.3 开发模式

后端：

```powershell
cd apps/api
python -m uvicorn --app-dir src memory_anki.app.main:app --reload --port 8012
```

前端：

```powershell
cd apps/web
npm run dev
```

开发时 Vite 把 `/api` 代理到 `127.0.0.1:8012`。思维导图编辑器对热更新敏感，遇到状态异常优先手动刷新页面。

### 7.4 本地桌面启动

根目录：

```powershell
.\start-all.bat
```

统一启动会准备数据库迁移并启动共享的 `127.0.0.1:8012`。Electron 和手机 PWA 共用该服务；关闭 Electron 不会停止 PWA。`5173` 只用于显式前端开发。两台电脑不要同时写同一份 SQLite 数据目录。

停止：

```powershell
.\start-all.bat stop
```

### 7.5 个人 PWA 启动

PWA 使用完整桌面端前端，不单独部署公网服务。当前统一端口和访问方式见 `PWA.md`：

```powershell
.\start-all.bat
```

- 前端改动后直接运行 `.\start-all.bat`，统一启动入口会自动执行智能增量更新
- 本机检查：`http://127.0.0.1:8012/freestyle`
- 手机安装/访问：运行 `tools\configure-tailscale-pwa.bat` 后，使用脚本输出的 HTTPS Tailscale 地址并追加 `/freestyle`
- 停止服务：`.\tools\stop-pwa.bat`

---

## 8. 常用检查命令

按改动范围选择最小必要检查，不要盲目跑很重的全量检查。

后端：

```powershell
cd apps/api
python -m pytest
python -m ruff check src tests
python -m mypy
```

前端：

```powershell
cd apps/web
npm run test
npm run typecheck
npm run lint
npm run build
```

架构检查：

```powershell
python tools/check_architecture.py
```

API 类型生成：

```powershell
cd apps/web
npm run openapi:types
```

只有当后端 OpenAPI 表面发生变化时才需要重新生成类型。

---

## 9. Git 与协作注意事项

这个仓库经常有大量未提交改动，很多可能来自用户或其他 AI 会话。任何自动化或人工修改都必须遵守：

- 开始前执行 `git status --short --branch`。
- 不要 revert、checkout、reset 不属于当前任务的文件。
- 不要运行会批量重写无关文件的格式化命令。
- 提交时只 stage 当前任务明确相关的文件。
- 如果任务要求自动 commit，必须确认 staged diff 只包含目标文件。
- 不要把 runtime 数据、日志、数据库、真实密钥、本地设备路径提交。

当前本文档相关的期望：

- `AI_PROJECT_CONTEXT.md` 是新的主项目说明。
- `PROJECT_DOCUMENTATION.md` 已被替代且已从仓库删除；不要再创建或维护旧长文档。
- 每日自动任务只维护并提交 `AI_PROJECT_CONTEXT.md` 的日常更新；它不负责提交业务代码。

---

## 10. AI 功能与配置线索

项目通过 OpenAI-compatible 协议接入多家模型供应商。常见供应商和配置在 `.env.example`、`core/config.py`、`settings` 模块、前端 AI 配置页面中体现。

AI 相关功能分布较广：

- 思维导图导入：`modules/produce/application/mindmap_import`
- 题目生成：`modules/quiz/application/quiz_generation_*`
- AI 模型注册表：`modules/settings/application/ai_model_registry_*`
- 前端模型配置：`modules/settings/domain/ai-runtime-entity` 与 `modules/settings/ui/profile`
- AI 调用日志：`infrastructure/llm/external_ai_call_logs.py`

修改 AI 调用时要注意：

- 不要把 API key 写入代码或文档。
- 场景模型、thinking 开关、供应商 base URL 可能来自配置表或本地环境。
- 需要保留跨供应商兼容性，避免只适配某一家 provider。

---

### 刷题 AI 管理与自定义服务商

设置 → AI 管理（`/profile/ai`）已收口为单页聚焦的「刷题自动补漏」AI 配置：
- 顶部直接配置刷题自动补漏（`quiz_remediation`）的模型、思考开关与思考强度（`reasoning_effort`：`default` / `low` / `medium` / `high`，持久化在服务端 Config 表），支持测试连接与保存；刷题窗口的 AI 攻坚面板仅展示当前生效模型与思考强度，点击可跳转回 AI 管理修改，不再在刷题窗口内弹模型配置框。
- 下方仅管理用户添加的自定义服务商（及已配置密钥的旧服务商），不再默认堆出未配置的固定厂商卡片，也不再保留接入/模型/场景/提示词块/观测五标签页。每个自定义服务商有独立名称、API Key、Base URL 与协议（OpenAI 兼容或 Gemini 原生兼容），支持拉取模型、手动添加/移除模型、测试连接与清空密钥；删除自定义服务商时会自动先移除其关联模型。密钥保存在服务端 Config 数据中，列表仅返回掩码。

## 11. 数据与运行时目录

关键原则：源码仓库和运行数据分离。

运行时 `local_app_home` 拆成三个文件夹：

- `学习数据`：SQLite、英语媒体、英语阅读词表、voice coach
- `学科附件`：学科 PDF、`pdf_library`
- `日志缓存`：备份、AI 日志、OCR 缓存、导入/生成工作区、runtime 锁（不影响日常打开学习）

这些路径通常由 `memory_anki.core.config` 派生，根目录来自 `MEMORY_ANKI_HOME` 或默认 `%LOCALAPPDATA%\MemoryAnki`。涉及新增路径时要考虑：

- 两台设备的同步文件夹是否指向同一套逻辑数据目录
- `.gitignore` 是否正确
- 是否需要迁移旧位置
- 是否需要备份/恢复支持
- 是否要同步 storage layout 或 runtime contract

---

## 12. 近期代码变化摘要

本节由每日 Codex 已安排任务维护。只记录会影响 AI 理解项目结构、边界、运行方式或主要能力的变化，不记录普通 bugfix 细节。

- 2026-07-05：新增 `AI_PROJECT_CONTEXT.md` 作为中文主项目上下文，替代旧的 `PROJECT_DOCUMENTATION.md`。
- 2026-07-06：PWA 恢复为完整桌面端入口，默认进入 `/freestyle`；不再维护单独移动端 `/m` 应用，PWA 端口统一为 `127.0.0.1:8012`。
- 2026-07-10：Electron 日常入口改为复用 PWA 的 `127.0.0.1:8012` 共享服务；桌面与 PWA 启动通过跨进程锁协调，`5173` 仅保留给显式前端开发。
- 2026-07-10：本机指纹驱动的智能增量更新已合并到 `start-all.bat`，不再保留独立 `update.bat` 或分开的桌面/PWA 启动入口；Desktop/PWA 共用单实例后台托盘。
- 2026-10：反馈统一为 `shared/fx` 导演运行时（`cue()` → 配方 → 粒子/声音/触觉/DOM，owner 作用域取消、锚点注册、皮肤、稀有演出、`/lab/fx` 实验室）；移除 canvas-confetti。新增 `progression` 成长层（后端只读投影 + `/growth` 星图与印章册 + 随心 HUD/结算）。
  - 后续已移除（当前状态以上文表格与 `docs/architecture/` 为准）：粒子、皮肤、稀有演出、`/lab/fx`、前端成长界面（`/growth`、等级环、委托、印章演出）与主题外观解锁。
- 2026-10-03：撤回随心模式 juiciness 前端（果冻翻卡舞台 `JellyMindmapStage`、`parentCharge`、配套动效/粒子改造）。`apps/web` 回到 `44ce4bb9`。不要把果冻舞台当作当前架构补回。
- 2026-11-03：整宫标记（根节点永久标记生成 `unit_kind=palace` 单元）；做题错题快照与单元红/绿；选项打乱、打乱题库、`Ctrl+Z` 重新作答；反馈中心精简为试听 + 音色池 + 全局音量；复习单元收藏只完成后端字段/接口/投影，前端星标尚未接入。
- 2026-11-04：文档清理——删除 40 份旧架构说明与旧交付物，只保留 `tools/check_architecture.py` 直接消费的 10 份门禁资产；新增 `docs/README.md` 文档索引与用户视角介绍；复习排期文档核对（±5% 抖动后真实上限约 383 天、睡前卡惰性清理、整宫单元、考试冲刺落在考前 1–8 天）。
- 2026-11-22：移除题库顺序与选项乱序——「打乱题库」按钮、`overlay-quiz/shuffle` 接口、`shuffle_nonce`、`quizShuffleOrder` / `quiz_shuffle_orders`、`quizOptionShuffle` / `quiz_option_shuffle` 与对应门禁和测试全部删除；随心的跨宫殿随机抽题与单元随机顺序保留。
- 2026-11-29：主导航以「刷题流」为首项与默认首页；补漏工作台支持手动攻坚包（紧凑 JSON 协议，向下兼容旧展开字段）与自动 AI 出题双模式、分批导出与收尾条批次结单（`先放后面，切下一批` / `放过本批` / `标已掌握`），并与单元处置在桌面/PWA 双向同步；AI 设置支持自定义 OpenAI/Gemini 原生协议中转商，场景级 `allow_gemini` 控制协议边界。
