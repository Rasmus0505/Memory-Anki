# Memory Anki AI 项目上下文

> 本文档是 Memory Anki 给 AI 编程模型使用的主项目说明。目标不是从零复现全部实现细节，而是让新的 AI 会话能快速理解：这是个什么产品、仓库怎么分层、应该从哪里入手、哪些边界不能碰、改完要怎么验证。
>
> `PROJECT_DOCUMENTATION.md` 已被本文档替代。后续不要再创建或维护旧长文档。

---

## 1. 项目定位

**终极形态**：一套以学习科学为地基、以全学科知识拓扑为骨架、以 AI 动态探针为核心交互的**通用自适应学习引擎**——开放学科地图 × 抖音式无限刷题流，FSRS + 隐式涟漪调度，错因基因库，Boss 试炼关，白盒提示词工坊，果冻手感与游戏化丰富反馈，“20% 感官 + 80% 掌控”的游戏化。产品、设计、架构决策一律以 [`doc/产品终极形态.md`](doc/产品终极形态.md) 为北极星。新功能按“任何学科、任何起点的学习者”设计，不要再按“只给一个考研用户”收窄。

**当前形态**：本地运行的学习产品，核心是“记忆宫殿 + 间隔重复 + AI 刷题流”。PWA 使用完整桌面端前端，默认入口是 `/freestyle/quiz`（刷题流），不再维护单独移动端应用或 `/m` 功能面。主导航首项与默认首页为「刷题流」。

目前只有一名真实用户（教育学考研），数据不上云。主要运行在两台 Windows 电脑上，运行时数据（数据库与附件）放在每台电脑**本机固定硬盘**上；两台电脑之间靠卷标为 `MemoryAnki` 的 U 盘「搬运箱」自动传递最新一份数据（`core/usb_courier.py`，见 2.3）。**不要**使用固定盘符、`MemoryAnki-Sync` 或百度同步目录作为运行时约束，也**绝不**让在用数据库直接跑在 U 盘上。PWA 通过本机后端和 Tailscale 私有网络访问，不是独立后端或公网服务。因此代码修改时最重要的隐含约束是：**不能写出只能在当前电脑运行的路径、配置或数据假设**。

当前产品能力大致包括：

| 能力域 | 说明 |
|---|---|
| 记忆宫殿 `content`（宫殿）| 宫殿、挂钩、附件、版本快照、结构编辑。根节点永久标记会生成「整宫」单元（整座宫殿一个复习单元）。分段、迷你宫殿、睡前复习、宫殿焦点练习均已删除（功能与数据都已清理） |
| 复习排期 `study_engine` + `study` | 每个记忆单元独立排期：新卡二段定锚（当天 20 分钟复查 → 第 2 天隔夜检验），之后交给官方 `fsrs` 库（目标记忆率 90%，基准最长 365 天，±5% 抖动后实际最多约 383 天）；凌晨 3 点换学习日。`study_engine` 为纯计算（零依赖、不读系统时钟）；`review_log` 只追加不改写，`unit_schedule` 由最后一条有效记录算出。规则依据见 `docs/architecture/` 与 `核心重构方案`（百度同步盘 docs 目录） |
| 刷题流 `freestyle` / quiz-flow | 默认首页 `/freestyle/quiz`：预习 / 真题 / 补漏三段，R1–R5 补漏链，AI 后台自动出题（服务器端续跑），分批（章节地图勾选）、结算本轮。电脑与手机共用一个做题窗口（手机宽度 <1024 自动切换布局）。做题配置统一放在「题单」顶部（电脑右侧抽屉、手机全屏），**每项改了立即生效并回溯修正已有记录、来回切可还原**：顺序/范围由服务器 `rescope` 重排且保留作答；「补漏题放哪」用 `rearrangeInsertions` 挪动已出好未做的补漏题；改「严格评分」或打开「自动入排期」会按新规则改写本轮已做完单元的自动评分（`_resync_after_settings`）。新增配置项必须遵守这一条。做题配置（不含本轮专属的章节勾选/手动评分/阶段）另存一份到数据库 `client_preferences.quiz_flow_defaults`，新一轮、新设备都沿用；做题手感、金豆、阅读字号等小偏好存 `personal_prefs`（`shared/preferences/personalPrefs.ts`），各设备共用；面板宽度等布局尺寸仍按设备各自保存 |
| 随心刷卡 `freestyle`（`/freestyle`） | 与刷题流共用同一轮范围的刷卡流：一次一张导图卡，1–4 评分，重练队列由引擎 `card_queue` 计算。宫殿/章节/记忆阶梯入口可限定只看某几座宫殿 |
| 一轮进度（新核心）| 一轮刷题/刷卡的进度只在服务器存一份（`study_round` + `study_round_event`，事件编号全局唯一，重发只算一次）；前端是唯一状态仓库 + 离线发件箱，先在界面生效、后台送达 |
| 做题记录 `question_attempt` | 统一的做题记录（替代旧 `quiz_attempt_events` / `freestyle_quiz_attempts`）；错题、历史战绩基于此表 |
| 旧后端层（过渡期） | 2026-12-08 瘦身已退役旧 `practice` 后端与 `legacy_op_mirror` 镜像；旧 `memory` 模块与 `review_unit_states` 表仍被 `study`（迁移导入、排期读数等）引用 |
| 测验 `quiz` | 选择题、简答题、手动增删改查、答题与做题叠加层 |
| 思维导图导入 `produce` | 手动 JSON、Markdown、整库导入导出；“文字转脑图”走 JSON 路径 |
| 知识体系 `knowledge` | 学科、章节树、知识导入、章节与宫殿/题目联动 |
| 英语学习 `english` / `english_lookup` | 英语刷题流（`/english/practice` 独立导航入口，含二刷、盲标与独立卡点回访池）；听力课程（只能导入自带字幕创建，AI 转写/翻译已删除）：影子跟读（默认，录音对比 + 难句本 + 打卡）与看视频敲字幕、完形阅读（`/english/listening`、`/english/cloze`）；查词翻译。英语刷题流的 AI 补漏（攻坚包/导入/自动生成/R 轮）已删除 |
| 学习会话 `session` | 复习等会话进度；开始页每次进入显示概览，每天第一次另附昨天的回顾 |
| 仪表盘 / 考试总览 | 2026-12-08 瘦身已删除（后端 `dashboard`、`exam` 模块与进度、考试页面），考试设置移到个人资料页；终极形态里的认知战报与地图视觉编码将取代它们 |
| 反馈导演 `shared/fx` | 统一反馈运行时：`cue()` → 配方 → 声音 / 震动 / CSS 果冻动效 / DOM 小动效，owner 作用域取消。目前还没有粒子与 WebGL 效果；终极形态要求的游戏化丰富反馈（粒子、连击、暴击演出、星图点亮等）都从这里扩展 |
| 主题包 `shared/theme` | 单一 `study` 主题（纸墨书房），只含翻页/翻开时长与 `theme-color` |
| PWA `pwa` | 通过 Tailscale 访问完整桌面端前端，默认进入 `/freestyle` |
| 设置 `settings` | 唯一的 AI 设置（中转站地址 + 密钥 + 模型名，默认 gpt-6.1-sol）、复习参数、客户端偏好 |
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
- 生产/日常本地启动：电脑浏览器应用窗口（Chrome/Edge `--app`）和手机 PWA 共用 `127.0.0.1:8012`，后端同时服务 API 和已构建前端
- PWA 私有访问：Tailscale Serve 将当前设备的 HTTPS 地址转发到 `http://127.0.0.1:8012`，手机访问脚本输出的 HTTPS 地址并追加 `/freestyle`
- 运行时数据默认：`%LOCALAPPDATA%\MemoryAnki`（仅作未配置时的回退；日常数据应放在本机同步数据文件夹）
- 可用 `MEMORY_ANKI_HOME` 覆盖运行时数据目录。`local_app_home` 只能指向本机固定硬盘：若仍指向 U 盘（`vol:<卷标>/...` 或可移动盘），启动时自动改到 `%SystemDrive%\MemoryAnki\memory anki data` 并写回 local-config，首次启动从 U 盘载入；没插 U 盘又没有本机库时**拒绝启动**，绝不打开空库或 `%LOCALAPPDATA%` 旧库
- **U 盘搬运箱**（2026-12-01，起因：直接在 U 盘上跑 SQLite，拔盘/断电多次把库写坏，两台电脑各自用着不同的库还不知道）：
  - U 盘 `<MemoryAnki>:\memory anki data\` 与本机数据目录同结构：`学习数据/memory_palace.db`（完整、校验过、无 -wal 的快照）+ 附件（只增不删的并集）+ `courier.json`（哪一代、哪台电脑、何时存的）
  - 每台电脑在 `<APP_HOME>/courier-state.json` 记「本机和 U 盘上哪一代一致」「之后有没有新记录」。只有真正改了数据库行的成功写请求才算新记录（`begin_write_probe` + 引擎 `after_cursor_execute`），后台维护写入不算
  - 启动（ORM 打开数据库之前）：U 盘更新且本机无新记录 → 自动载入（本机旧库先存 `日志缓存/courier/`，留 3 份）；**U 盘是唯一数据来源**（2026-12-04 用户定）：U 盘上是另一代数据就直接以 U 盘为准载入，不再弹窗让人选；本机有 U 盘里没有的作答时，整份本机库另存到 `日志缓存/courier/kept/`（不轮换），状态栏提示；运行中插上带新数据的 U 盘也自动载入（页面随 `last_import_at` 变化自动刷新），本机永远不覆盖 U 盘上更新的一代；U 盘数据来自更新的程序 → 提示先「更新并启动」
  - 运行中：有新记录后安静约 8 秒（最长 60 秒）自动存一份到 U 盘：先本机做快照，再写 `.incoming` + fsync，再原子替换；中途拔盘最多丢这一份，旧快照和本机数据都不受影响。关闭时再存一次。侧边栏 U 盘图标显示状态（绿点＝可以拔）
  - 本机库 `synchronous=FULL`：每次提交落盘后才返回，直接关机/断电不丢已答的题
  - 在 U 盘上建目录不要用 `tempfile.mkdtemp`/`TemporaryDirectory`：Python 3.13 在 Windows 上会设成仅本人可访问，另一台电脑（不同用户 SID）打不开；用 `core/files.py` 的 `make_shared_temp_dir` / `shared_temp_dir`
- 同一时间只在一台电脑上学习；两台都学了也不会丢，只是需要手动选一份
- 本地设备身份配置：`local-config/memory-anki.local.json`（gitignore，模板见 `local-config/memory-anki.local.example.json`）

运行时数据、真实密钥、数据库、日志、上传文件、生成文件等不要提交到 git。

---

## 3. 仓库结构

```text
Memory Anki/
├── AGENTS.md                   AI 工具自动发现的硬性项目规则
├── AI_PROJECT_CONTEXT.md       当前这份 AI 主上下文文档
├── .env.example                环境变量示例，真实 .env 不提交
├── start-all.bat               本地统一启动脚本（共享服务 + 浏览器应用窗口）
├── apps/
│   ├── api/                    FastAPI 后端
│   ├── web/                    React + Vite 前端
│   └── shared/                 跨应用静态数据
├── tools/                      启动、停止、配置、自启、备份、迁移、架构检查、内容处理脚本
├── doc/                       产品终极形态（北极星）、用户手册、对话记录与学习科学资料
├── docs/                      架构门禁资产（见 docs/architecture/README.md）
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
| `study_engine` | 纯计算核心（零依赖）：排期规则、到期集合、做题池组题与排序、一轮事件归约、卡片队列、新宫殿冲刺排期。单文件 ≤ 400 行，由架构检查强制 |
| `study` | 新核心的持久化与接口：单元排期、`review_log`、一轮事件流、做题记录；刷题流与随心刷卡的唯一后端入口 |
| `learning_engine` | 刷题流引擎（白皮书 `doc/刷题流引擎设计白皮书.md`）的持久化与接口：知识点层起步与挂题、作答折叠缓存、选题与跳过、回放考核、AI 结构流水线（划点/连关系/标注/补题/质检）、成长报告；纯计算在 `study_engine/adaptive/` |
| `legacy_import` | 一次性从旧库导入新表（旧表只读，可重复运行） |
| `content` | 宫殿、挂钩、导入导出、标题同步、宫殿编辑器（分段/迷你宫殿已删除） |
| `quiz` | 题目手动增删改查、答题、做题叠加层 |
| `memory` | 旧复习层（过渡期保留，见第 12 节） |
| `session` | 学习会话进度 |
| `knowledge` | 学科、章节、知识导入 |
| `mindmap_document` | 思维导图文档规则与快照 |
| `practice` | 旧随心训练 feed 与轮次（过渡期保留，待撤除） |
| `produce` | JSON、Markdown、整库导入导出 |
| `settings` | 唯一的 AI 设置 `application/ai_settings.py`（`/settings/ai`）、复习设置 |
| `dashboard` | 聚合页面数据 |
| `english` | 英语听力课程：影子跟读（录音、难句本、练习打卡）、听写、本地字幕导入（不调用任何 AI） |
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

`backup`、`content`、`dashboard`、`english`、`english-lookup`、`exam`、`memory`、`mindmap`、`practice`、`produce`、`quiz`、`quiz-flow`（刷题流新做题窗口）、`search`、`session`、`settings`。
新核心前端：`widgets/quiz-flow`（刷题流）与 `widgets/freestyle-scope-quiz`、`widgets/card-flow`（随心刷卡）；旧随心页与旧刷题页已删除（2026-11-30，提交 `1d0d0776`），`/freestyle-legacy`、`/freestyle/quiz-legacy` 仅作重定向。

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
- 规则：业务组件只调用 `cue()`，不自己直接实例化 WebAudio / WebGL / Canvas 特效；粒子、连击与暴击演出、光晕、Three.js / PixiJS / GSAP / Framer Motion 等效果实现都放进 `shared/fx`（或专门的渲染层）由配方调用；带延迟的步骤必须挂在 cue 的 `FxPlayback` owner 上；所有效果在 `prefers-reduced-motion` 与静音设置下降级，在中端笔记本和手机上保持流畅。

### 5.7 统一质量入口

本地开发、AI 修改与 CI 使用同一组门禁：

- 快速检查：`python tools/quality_gate.py`
- 完整交付：`python tools/quality_gate.py --full`
- 启动器冒烟（改动运行时启动、打包、迁移、依赖、前端构建产物或启动脚本后）：`python tools/quality_gate.py --launchers`
- 当前架构地图与迁移顺序：`docs/architecture/README.md`（只保留门禁消费的最小集；整体架构以本文档与各模块 `MODULE.md` 为准）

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
- `docs/architecture/`：门禁资产，索引见其 README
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

统一启动会准备数据库迁移并启动共享的 `127.0.0.1:8012`。电脑浏览器窗口和手机 PWA 共用该服务；关闭窗口不会停止 PWA。`5173` 只用于显式前端开发。两台电脑不要同时写同一份 SQLite 数据目录。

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

**2026-12-01 起全应用只保留一个 AI 模型（gpt-6.1-sol），只服务刷题流**；旧的 AI 设计（模型目录、多厂商、按场景选模型、提示词库与版本、AI 调用日志、质量统计、记忆桩联想、英语听力 ASR/翻译、英语刷题 AI 补漏、随心 AI 讲解、简答 AI 点评）已整体删除，数据库由迁移 `0094_single_ai_model` 清掉。不要从历史提交恢复旧设计（`tools/check_architecture.py` 的 `REMOVED_ENTRY_PATHS` 会拦截旧文件路径）；新的 AI 架构按 `doc/产品终极形态.md` 第 6 节设计：三层金字塔上下文、错因基因库 + 导演 / 演员分离、真理核 / 理解壳双轨、出题 / 质检解耦、异步热队列、白盒提示词工坊。

- 配置：Config 表 `ai.base_url` / `ai.api_key` / `ai.model` / `ai.protocol`（`gemini` 或 `openai`）/ `ai.thinking_enabled`；读写只走 `/settings/ai`（密钥只写不读，`/settings` 通用接口跳过 `ai.` 前缀）。前端设置页 `/profile/ai` 只有一张卡片（地址、模型名、接口格式、密钥、深度思考、测试连接）。
- 运行时：`platform.application.ResolvedAiRuntime` + `AiRuntimeProvider.resolve()`（无参数），实现是 `settings/infrastructure/ai_runtime_provider.py`；调用层 `infrastructure/llm/openai_compatible.py`、`gemini_compatible.py`（含 `stream_gemini_text` 流式）。
- 用到 AI 的只有：刷题流补漏/预习出题（`quiz/application/ai_remediation_generation.py`、`study/application/remediation_jobs.py`）和做题时的「AI 问」（`quiz/application/ai_question_chat.py`、`/quiz-ai-chat/*`、前端 `widgets/quiz-ai-ask`）。
- 前端 `useSavedQuizAiConfig` 只剩「配好了没有 + 模型名」，`options`/`effort` 是兼容旧调用方的空壳，服务器不再读 `ai_options`。

修改 AI 调用时要注意：不要把 API key 写入代码或文档。

### 刷题流「AI 问」

做题时点「AI 问」（电脑顶栏药丸按钮；手机顶栏问号气泡；预习/补漏的全屏做题顶栏也有）：电脑右侧抽屉、手机底部弹层（贴着键盘、系统返回键先关弹层）。输入框上方两个开关：「题目+选项」（默认开，含答案、解析和我的作答）与「附带本宫殿导图」（记住选择）；同一段对话里相同背景只发一次（显示「已在对话中」）。一键提问按钮（我错在哪/讲透这题/其他选项错在哪/记忆口诀/举个例子/对应导图哪里/出道变式题）。流式回答，可停止、重试/重新回答、复制、「追加到解析」（只对题库里的题，写进 `analysis` 末尾「【AI 问答补充】」）。对话存服务器（`quiz_ai_chat_thread` / `quiz_ai_chat_message`），打开同一道题自动接上最近一段；历史记录可按本题/全部题目查看、搜索（问题、题干、宫殿、回答内容）、逐条删除或清空。面板带 `data-quiz-shortcut-settings`，输入时做题快捷键（如 Backspace 删除本题）不会触发。

### 刷题流引擎（学习引擎）

- 纯计算：`study_engine/adaptive/`（知识点模型、FSRS 记忆轴 + 深度 0–4、涟漪三通道〔覆盖 / 前置 / 导图上级〕、错因基因、回马枪复测、在线校准器、选题器、回放、图体检 `graph_check.py`）。一切状态都由 `question_attempt` 折叠得到，可随时重算。
- 持久化与接口：`modules/learning_engine/`，路由前缀 `/learning-engine/*`（settings、growth、health、replay、palaces、jobs、questions/{id}/flag、honest）。设置存 Config `adaptive.settings`。
- **模式**：默认 `shadow`（旁听：只算、只展示标签和时刻，出题顺序仍是原规则）。切 `adaptive` 必须最近一次回放四项门槛全过（接口返回 409），之后任何一次回放不过会自动退回 `shadow`。
- 刷题流接入点：`study/application/quiz_flow_service.py`（会话 payload 的 `engine`、事件响应的 `moments` / `engine_goal`、adaptive 时按引擎排序题池并用跳过判定代替 `skip_recent_days`）；启动预热 `study/application/warmup.py` 会先建好引擎缓存（冷启动约 9 秒 → 0.5 秒）。
- AI：任务跑在后台线程，场景名 `learning_engine`，复用 `generate_remediation(instructions=...)`；每日预算与单价在「学习引擎」页设置。AI 出的题先进题库标为未质检，质检不过移回收站。
- 前端：`modules/learning-engine/`（EngineStrip 题前标签 / 题后时刻 / 「不会」「蒙的」、GoalChip、成长页、引擎页、16 张学习科学卡片），页面 `/profile/growth`、`/profile/engine`（需在 `shared/routing/routeManifest.ts` 登记，否则会被兜底重定向）。
- 教练（`application/coach.py`）：只用规则，每句附依据。刷题中只在「最近 15 题正确率比平时低 15 个百分点且越答越慢」时由 `post_events` 返回 `coach` 一次（每轮一次，记在 `adaptive_cache` 的 `coach.round:<id>`）；周报 / 成长页的点评有过度自信、时段、后程疲劳、综合题太少、蒙的偏多五条规则。
- 今日达标卡 `/learning-engine/today`（当天高光由折叠时记在 `EngineState.highlights`）、首页周报提醒 `/learning-engine/weekly`（每周第一次打开刷题流弹一次，`widgets/quiz-flow/QuizFlowGoal.tsx`）。
- 作答状态里新增 `hesitation_ms`（第一次动手前的犹豫）与 `changes`（判定前撤掉已选选项的次数，>0 时评分降为「困难」）。
- 「学习科学」宫殿：`application/science.py` 用 16 张卡（`science_cards.py`，测试核对与前端 `science.ts` 一致）确定地生成导图 + 16 个单元 + 32 道题，引擎页一键建；设置 `science_cards=false` 时这些题和标错的题一样不出。
- 地图：`/learning-engine/palaces/{id}/graph` 给每个点 `status`（fog / fresh / amber / red / green / gold），宫殿查看页通过 `masteryByNodeUid` 的 `knowledge-*` 状态在卡片左上角画圆点；侧栏「知识点」可看 / 删 / 改类型 / 补关系（`/learning-engine/edges`，删除记为 `user_deleted`，前置关系拒绝成环）。
- AI 线路：引擎页可分别给「划点 / 连关系 / 补题」和「标注 / 质检」选模型线路（空 = 默认线路）。

## 11. 数据与运行时目录

关键原则：源码仓库和运行数据分离。

运行时 `local_app_home` 拆成三个文件夹：

- `学习数据`：SQLite、英语媒体、英语阅读词表、voice coach
- `学科附件`：学科 PDF、`pdf_library`
- `日志缓存`：备份、AI 日志、OCR 缓存、导入/生成工作区、runtime 锁（不影响日常打开学习）

这些路径通常由 `memory_anki.core.config` 派生，根目录来自 `MEMORY_ANKI_HOME` 或默认 `%LOCALAPPDATA%\MemoryAnki`。涉及新增路径时要考虑：

- 两台设备是否都把数据放在本机硬盘、U 盘只作搬运箱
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
- 2026-10-03：撤回随心模式 juiciness 前端（果冻翻卡舞台 `JellyMindmapStage`、`parentCharge`、配套动效/粒子改造）。`apps/web` 回到 `44ce4bb9`。（历史记录；果冻手感已在刷题流重新实现，终极形态见 `doc/产品终极形态.md`。）
- 2026-11-03：整宫标记（根节点永久标记生成 `unit_kind=palace` 单元）；做题错题快照与单元红/绿；选项打乱、打乱题库、`Ctrl+Z` 重新作答；反馈中心精简为试听 + 音色池 + 全局音量；复习单元收藏只完成后端字段/接口/投影，前端星标尚未接入。
- 2026-11-04：文档清理——删除 40 份旧架构说明与旧交付物，只保留 `tools/check_architecture.py` 直接消费的 10 份门禁资产；新增 `docs/README.md` 文档索引与用户视角介绍；复习排期文档核对（±5% 抖动后真实上限约 383 天、睡前卡惰性清理、整宫单元、考试冲刺落在考前 1–8 天）。
- 2026-11-22：移除题库顺序与选项乱序——「打乱题库」按钮、`overlay-quiz/shuffle` 接口、`shuffle_nonce`、`quizShuffleOrder` / `quiz_shuffle_orders`、`quizOptionShuffle` / `quiz_option_shuffle` 与对应门禁和测试全部删除；随心的跨宫殿随机抽题与单元随机顺序保留。
- 2026-11-29：主导航以「刷题流」为首项与默认首页；补漏工作台支持手动攻坚包（紧凑 JSON 协议，向下兼容旧展开字段）与自动 AI 出题双模式、分批导出与收尾条批次结单（`先放后面，切下一批` / `放过本批` / `标已掌握`），并与单元处置在桌面/PWA 双向同步；AI 设置支持自定义 OpenAI/Gemini 原生协议中转商，场景级 `allow_gemini` 控制协议边界。

- 2026-11-29（`rebuild/core` 分支）：核心重构第 1 阶段——删除复习提醒推送（Bark）、复制导出工作台、Electron 桌面窗口；成长等级后端此前已删除。方案见百度同步盘 `docs/核心重构方案.md`。
- 2026-11-30：核心重构完成并正式切换（合并 `74e21c46`，之后 `1d0d0776`）——新增 `study_engine`（纯计算）与 `study` / `legacy_import`，新表 `review_log`、`unit_schedule`、`study_round`、`study_round_event`、`question_attempt`；旧随心页与旧刷题页及其前端约 4.3 万行删除，旧 URL 重定向到新页；R 级补漏改为服务器后台出题（关页面不中断、重启续跑）；随心刷卡接同一引擎；`legacy_op_mirror` 镜像新评分到旧表，供考试总览等读数过渡。
- 2026-11-30：文档大更新——本节与第 1、4、5.2 节按新核心重写；删除已被取代的 `doc/交互/01-随心-开始页.md`、`02-随心-轮次配置.md`、`10-做题-做题窗口.md`、`docs/architecture/database-handoff-disabled.md`（该工具入口即拒绝执行）与临时摘要文件。`docs/architecture/freestyle-immersive-feed.md`、`doc/PRD.md`、`doc/01`、`doc/02`、`deliverables/` 已删除，对应门禁检查与测试同步移除。`live-study-presence.md` 仍对应在用代码，保留。
- 2026-11-30：刷题流「做题范围」统一——右侧章节地图勾选的宫殿/单元（`flow.batch_unit_ids`，前端 `studyScope`）同时约束预习、真题、补漏（出题、分批、计数）；范围外错题结算时照常带走。补漏按宫殿分组、题头标明宫殿/单元/第几批；从「外部 AI」切到「AI 自动出题」时清掉 `preexisting_roots`，手动期没出题的错题自动补出。预习支持无单元的整座宫殿。
- 2026-12-04：刷题流「近期答对的题不再重出」——复习单元到期不再整组重出：最近一次作答（其他轮次）答对且不到 `skip_recent_days` 个学习日（默认 3，做题配置可选 都出/当天/3 天/7 天，改了立即重算本轮）的题跳过，单元全被跳过时抽最久没见的 2 道；本轮已作答的题永远留在题池（`study_engine/quiz_freshness.py`，输入由 `quiz_flow_inputs.load_question_history` 读 `question_attempt`）。补漏：分批进度不再因改分批 / 切出题方式重置（`currentBatch` 编号累积），同一错题同一级的 AI 任务服务器去重，任务导入按 `jobId` 幂等、按内容指纹去重（`questionSignature`），读入时清掉早先重复导入的题与选项自带字母；出题提示词加「命题质量硬约束」（任何模板都会带上）与「已有题目」清单。补漏、预习做题界面与真题共用组件（`widgets/quiz-flow/StagePractice.tsx`：手机 `PwaQuizSwipeStage`、电脑 `QuestionCard` + `QuizFlowFooter`，都有撤销）。
- 注意：分段、迷你宫殿、睡前复习已彻底删除（数据与功能），不要再引用 `bedtime` 字段或相关入口。
- 2026-12-10：刷题流引擎（白皮书 D1–D14）落地——`study_engine/adaptive/` + `modules/learning_engine/` + 前端 `modules/learning-engine/`；默认旁听模式。首次回放：预测误差只比现行规则低 0.6%（门槛 5%），校准、跳过、捕获三项达标，所以仍在旁听；接管开关由后端门槛把守。
- 2026-12-11：引擎补齐——教练（疲劳提醒 + 周报点评）、今日达标卡、首页周报提醒、犹豫时长与改选次数、强 / 便宜模型线路、「学习科学」宫殿、宫殿导图记忆着色与关系面板。迁移链为直线：`0094_single_ai_model` → `0095_english_shadowing` → `0096_adaptive_engine`。
