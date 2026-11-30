# Memory Anki PWA 运行说明

本文是项目根目录下唯一的当前 PWA 说明文档。`docx/移动端重构/`、`docx/移动端完善/` 等目录里的 PWA 文档是历史计划或交付记录，只用于追溯，不作为当前运行依据。

当前 PWA 的定位是：通过 Tailscale 私有网络访问本机运行的完整桌面端 Memory Anki。PWA 不再维护单独移动端应用；安装后打开的是同一套桌面端前端，默认进入 `/freestyle/quiz` 沉浸刷题流，仍可通过顶部或导航切换 `/freestyle` 随心刷卡与完整功能。

## 访问方式

- 本机服务端口：`127.0.0.1:8012`
- 本机检查地址：`http://127.0.0.1:8012/freestyle`
- 手机安装地址：运行 `tools\configure-tailscale-pwa.bat` 后，使用脚本输出的 HTTPS Tailscale 地址并追加 `/freestyle`
- Tailscale Serve 转发：当前设备的 HTTPS 地址 -> `http://127.0.0.1:8012`

旧计划文档里出现的 `8000`、`100.94.*`、临时局域网地址、`/m` 或 `/mobile` 都属于历史记录，当前路由已移除这些入口。当前 PWA 默认入口是 `/freestyle`。

## 本地运行原则

PWA 必须保持本地运行，使用本机服务和本机数据目录。手机 PWA 与 Electron 桌面端共用 `127.0.0.1:8012` 的同一个后端、前端构建产物和数据库，不再启动两套服务。

当前数据库与运行时数据目录在同步数据文件夹中：在 `local-config/memory-anki.local.json` 把 `local_app_home` 设为本机实际同步目录（例如 `F:\memory anki data`；盘符按本机实际情况填写）。两台电脑的同步文件夹应对应同一套逻辑数据目录；启动前确认同步已完成，且不要让两台电脑同时运行并写入 SQLite。模板见 `local-config/memory-anki.local.example.json`。

应用不执行文件同步；跨设备同步在应用外完成。启动时确认文件已同步后执行迁移并启动共享服务。

### 同步文件夹配置

同步工具的忽略规则应留空：如果要同步完整的 `memory anki data`，不要忽略数据库、附件或上传目录。更重要的是，两台电脑不要同时运行并写入同一套 SQLite 数据；在另一台电脑启动前，先停止当前实例并等待同步完成。不要配置会把一台电脑的文件删除操作同步到另一台的删除标记。

每台电脑只保留一个同步进程。不要同时运行多个指向同一数据目录的同步实例；它们可能同时写入同一个数据库目录并产生冲突的数据库副本。

### 双机切换顺序

按下面顺序切换设备，网页刷新不能替代其中任何一步：

1. 在当前设备完成学习后，关闭浏览器/PWA 页面，并运行 `start-all.bat stop` 停止 Memory Anki 后端。
2. 确认当前设备的 `memory_palace.db-wal` 和 `memory_palace.db-shm` 不再变化，再让同步继续进行。
3. 等当前设备和目标设备都显示同步完成，并确认没有出现新的冲突数据库副本。
4. 在目标设备确认只有一个同步进程，然后运行 Memory Anki；启动后重新加载 `/freestyle` 并重建随心队列。
5. 目标设备学习结束后重复第 1 至第 3 步，再切回另一台设备。

如果发现新的冲突数据库副本、数据库 WAL 仍在变化，或同时存在多个同步进程，先停止应用和重复的同步进程。不要直接用冲突文件覆盖 `memory_palace.db`；先保留文件并做数据库完整性检查。

PWA 只通过 Tailscale Serve 在 tailnet 内私有访问，不做公网暴露，不要开启 Funnel。

## 日常使用

1. 电脑开机并确保 Tailscale 已连接。
2. 如果已安装自启，PWA 服务会随 Windows 登录自动启动；否则运行根目录的 `start-all.bat`。启动窗口只负责显示检查和错误信息；共享服务已在后台独立运行，关闭启动窗口不会停止它。
3. 手机打开 Tailscale。
4. 用 Safari 或 Chrome 打开 `tools\configure-tailscale-pwa.bat` 输出的 HTTPS 地址，并访问 `/freestyle`。
5. 第一次打开后，使用浏览器菜单添加到主屏幕。

电脑和手机同时使用时，直接运行 `start-all.bat`。启动和迁移期间手机可能短暂断开，随后 Electron 与手机 PWA 会共同使用 `8012` 服务。关闭 Electron 或启动窗口都不会停止 PWA；需要停止服务时运行 `start-all.bat stop`。

同时打开时，随心模式的当前卡片、翻面通过本机 API 的 live room 镜像，不必手动刷新任一端。这不是文件同步，也不允许两台电脑同时写 SQLite。

### PWA 随心刷题（竖屏上下滑动流）

手机端或已安装的 PWA 访问 `/freestyle/quiz`，或在 `/freestyle` 刷卡时点击「做题」，会自动进入竖屏暗黑霓虹果冻风刷题流（桌面 Electron 与电脑浏览器保持原有窗口布局）：

- 一屏一题，上滑切下一题、下滑回看上一题；长题干或解析先在卡内滚动，滑到边缘再无缝翻卡；取消底栏预告条与多重套娃留白，最大化题干与解析面积。
- 顶部保持极简栏（返回、章节进度胶囊、查看宫殿、更多）+ 细长版 4–6 题波动充能条；点击顶部进度胶囊即可打开题号快跳抽屉。常规主线无错题且无预习队列时隐藏轨道切换条以最大化答题面积。
- **左侧错题石轨避让**：主线答错生成的岩石锚定在刷题流容器最左侧；R1/R2 补漏中岩石探出时，答题区自动留出左侧安全边距，避免遮挡题干或选项文字。
- **R1 / R2 AI 补漏与章节预习统一进刷题流**：出现错题、已有补漏轮次或预习题目时，顶部下方展示单行切换条（`预习` / `主线` / `R1` / `R2` / `+ 新题`）。进入预习或 R1/R2 后复用主线同一套刷题卡片、上下滑切题与底部「下一题」按钮，卡片右上角提供「收录」；点 `+ 新题` 展开自动生成或手动导入面板，再点切换回继续刷。
- 答完后选项红绿高亮并原地直接展开解析正文，不自动抢跳；可随时上滑或点击卡底「下一题」切换。「选择题答题方式（选择/主观）」与「做题配置」、查看战况、先预习本节、错题优先、导出错题、编辑、删除（仅限主线题库题）等低频操作全部收纳在右上角「更多」抽屉中。
- 手机触感反馈：安卓浏览器使用标准震动；iPhone（iOS 18 及以上 Safari / 主屏幕 PWA）通过原生开关控件（`ios-haptics`）在点击按钮与选项时触发系统轻震（受苹果 Safari 限制仅有一种轻震手感，且需在 iPhone「设置 → 声音与触感 → 系统触感反馈」开启、未开「减弱动态效果」）。

## 复习提醒（手机通知）

手机通知由 Bark 推送，不需要 PWA 在后台运行，也不需要把服务暴露到公网。

1. iPhone 在 App Store 安装免费的 Bark，打开后允许通知。
2. 在 Bark 首页复制它以 `https://api.day.app/` 开头的那条地址（这就是推送 Key，等于手机的通知密码，不要外发）。
3. 电脑上打开 Memory Anki 的 `/profile/reminders`，把地址整条粘进「Bark 推送地址」，打开「启用提醒」，再点「发送测试通知」确认手机能收到。
4. 默认节奏：08:30 早上概览（今天到期多少、昨天复习多少）、20:30 晚上催促（仅当今天一张都没复习）。时间、时长和文案都可以在同一个页面改。

通知图标由手机端下载，因此可以直接用本机的 Tailscale 地址（例如 `https://<设备>.<tailnet>.ts.net/icons/reminder-icon-512.png`），不需要任何第三方图床；Tailscale 未连接或电脑关机时会退回 Bark 默认图标。图标文件在 `apps/web/public/icons/`。

限制同样写在设置页里：提醒由电脑上的服务发出，**电脑关机或服务没启动时不会推送**；重新开机后只在补发窗口内补一条（早上到 12:00、晚上到 23:00）。0:00–3:00 属于前一天，这个时段一律不推送。发送记录保存在 `reminder_deliveries` 表，保留 30 天，设置页显示的「最近一次」就来自这里。

## 首次配置与启动

### 1. 启动 PWA 后端

在项目根目录双击或运行：

```powershell
.\start-all.bat
```

脚本会：

- 启动前自动执行指纹驱动的增量更新，按需完成前端构建和数据库迁移；
- 如果 `127.0.0.1:8012` 已有健康的 Memory Anki 服务，会直接复用；否则启动 FastAPI；
- 让后端同时服务 API 和已构建前端；
- 启动不访问百度网盘/MemoryAnki-Sync；数据从本机 `local_app_home` 读取，应用内没有同步流程。

停止 PWA 后端：

```powershell
.\tools\stop-pwa.bat
```

### 2. 启用 Tailscale Serve

先到 Tailscale 管理后台确认：

- DNS 页面开启 `MagicDNS`；
- 开启 `HTTPS certificates`；
- 允许 `Serve`。

如果本机脚本提示：

```text
Serve is not enabled on your tailnet.
To enable, visit: ...
```

打开它给出的链接并确认启用即可。

然后右键以管理员身份运行：

```text
tools\configure-tailscale-pwa.bat
```

成功时脚本会显示当前设备自己的 HTTPS Tailscale Serve 地址，并显示它转发到 `127.0.0.1:8012`。手机访问时使用这个 HTTPS 地址加 `/freestyle`。

关闭 Tailscale Serve：

```powershell
tailscale serve --https=443 off
```

### 3. 安装 Windows 登录自启

运行：

```text
tools\install-pwa-autostart.bat
```

它会在当前 Windows 用户的启动文件夹写入 `Memory Anki PWA.lnk`。这是每台电脑自己的本地启动项，不会通过 git 或数据同步互相覆盖。

取消自启：

```text
tools\uninstall-pwa-autostart.bat
```

## 脚本说明

- `start-all.bat`：唯一的统一启动入口，先执行智能增量更新，再启动或复用共享 `8012` 服务，并启动 Electron 与 PWA。
- `start-all.bat stop`：停止 Electron、共享服务和开发前端；文件同步会在应用外继续进行。
- `tools\stop-pwa.bat`：停止占用 `8012` 的 PWA 后端。
- `tools\configure-tailscale-pwa.bat`：配置当前设备的 Tailscale Serve，将 HTTPS 转发到 `127.0.0.1:8012`。
- `tools\install-pwa-autostart.bat`：安装 Windows 登录自启快捷方式。
- `tools\uninstall-pwa-autostart.bat`：移除 Windows 登录自启快捷方式。
- `tools/pwa_launcher.ps1`：共享脚本入口，统一处理 Python/Node 探测、日志和自启快捷方式。
- `tools/pwa_server.py`：实际的 PWA 后端启动器。
- `tools/pwa_tray.ps1`：为 Desktop 提供共享服务托盘菜单；启动器会记录后端日志，关闭启动窗口不会停止已启动的共享服务。

统一启动入口会先检查前端、后端和迁移指纹；无变化时立即继续启动，有变化时自动执行必要的停止、构建和迁移。

日常 Electron 不再使用 `5173`。该端口仅保留给开发时手动运行 `cd apps/web && npm run dev`，并把 API 代理到共享的 `8012`。

Desktop 可继续使用后台托盘图标打开或停止共享服务；重复启动不会产生多个图标。手工运行 PWA 和登录自启均保留后端窗口，不再隐藏后端错误。托盘和错误提示使用“共享服务”描述，真实端口仅保留在技术日志、开发说明和浏览器地址栏中。

## 启动时自动更新

无需再单独运行更新脚本。`start-all.bat` 会先检查前端、后端与迁移输入：

- 完全无变化时保持服务状态并立即进入启动流程；
- 前端输入变化时按需刷新 `apps/web/dist`；
- 后端或迁移变化时按需停止共享服务并准备数据库；
- 本机更新指纹保存在 `%LOCALAPPDATA%\MemoryAnki\update-state.json`，不会提交到 Git，也不会在两台电脑间互相覆盖。

## 日志和检查

- 前端构建日志：`logs/pwa-build.log`
- PWA 后端日志：`logs/pwa-api.log`
- PWA 启动日志：`logs/pwa-startup.log`
- 数据库准备日志：`logs/runtime-prepare.log`
- 数据库迁移日志：`logs/runtime-migrate.log`

启动后先在电脑上打开 `http://127.0.0.1:8012/freestyle` 检查本机服务，再在手机 Tailscale 环境里打开 HTTPS 地址。

## 常见问题

### 手机打不开页面

检查：

1. 电脑是否开机并连接 Tailscale。
2. 手机是否打开 Tailscale。
3. 电脑上 `start-all.bat` 是否正在运行。
4. 电脑浏览器能否打开 `http://127.0.0.1:8012/freestyle`。
5. `tools\configure-tailscale-pwa.bat` 是否已成功显示当前设备的 HTTPS Serve 地址和 `127.0.0.1:8012` 转发。

### 浏览器提示不是 PWA 或无法安装

PWA 安装需要 HTTPS。请用 Tailscale Serve 输出的 HTTPS 地址访问 `/freestyle`，不要用 `http://127.0.0.1:8012/freestyle` 在手机上安装。

### 更新后仍看到旧界面

直接重新运行统一启动脚本，它会先自动更新：

```powershell
.\start-all.bat
```

如果手机主屏幕 PWA 仍加载旧缓存，进入“个人中心 -> 导入导出 -> PWA 更新”，点击“手动更新 PWA”。它会清理当前设备的 PWA 离线缓存和 Service Worker，然后重新进入 `/freestyle`，不会清除学习数据。

如果页面旧到看不到这个按钮，再打开当前设备的 HTTPS Tailscale 地址并访问 `/pwa-reset.html`，清理完成后重新进入 `/freestyle`。

### Serve 提示没有启用

打开脚本提示的 Tailscale 官方链接，启用 Serve/HTTPS。也可以到 Tailscale 管理后台确认 `MagicDNS` 和 `HTTPS certificates` 已开启。

### 端口 8012 被占用

运行：

```powershell
.\start-all.bat stop
.\start-all.bat
```

`start-all.bat` 会复用同一个 Memory Anki 服务。如果仍提示端口占用，说明 `8012` 被非 Memory Anki 程序占用；请先停止该程序。Vite 开发前端继续使用 `5173` 并代理到 `8012`。
