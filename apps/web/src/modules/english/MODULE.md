# 模块：english

## 状态
活跃 —— FSD 移除后的生产模块。

## 负责
英语课程/句型；听力课程的两种练法：影子跟读（默认）与静音听写。

## 公共入口
`public.ts` — 唯一的跨模块导入路径。

## 规则
- 不得导入其他模块的内部路径。
- 领域代码不依赖框架（不使用 React）。
- 工作流（XState）放在 application/workflows 下。
- 听力听写以本地字幕为先：后端解析 SRT/VTT/ASS 并对齐可选的中文字幕轨；
  此流程中不包含任何 ASR 或翻译 AI。
- 纯拼写状态模型位于 `domain/english-dictation/model.ts`。
  `ui/english-dictation` 下的 UI 只渲染该模型并转发按键。
- 播放有两种模式：单 cue（默认，在每个 cue 结束时暂停）和
  连续（跟随播放头，仅在结束时暂停）。边界检查不要放在逐帧路径上，
  也不要在视频播放时使用重型背景滤镜。
- 媒体响应必须保留字节范围支持；句子跳转依赖于此。
- 影子跟读（`ui/english-shadow`）与听写共用课程、视频与遮挡板，Tab 互切并保留当前句。
  流程规则是纯函数（`domain/english-shadow/flow.ts`）；声音特征（响度包络 + 以说话人
  中位音高为零点的半音音高）在浏览器里算（`domain/english-shadow/voice.ts`），不接任何
  付费打分或 AI 接口。
- 一个标签页只用一个 AudioContext（`getShadowAudioEngine()`）。`<video>` 只能接入一次
  MediaElementSource，所以离开页面只释放麦克风，不关闭 AudioContext。
- 跟读页的状态靠边框颜色、尺寸与动效表达，不加说明文案：青色 = 原声，琥珀 = 你，
  流动条 = 自动挡倒计时，静止锚点 = 手动挡等待。
- 录音永久保留在 `学习数据/english/recordings/course-{id}/`，随 U 盘搬运；删除课程时一并删除。
  难句本自动规则：同一学习日同一句跟读满 4 遍，或一句听写错误 + 提示 ≥ 3；手动移出后不再自动加回。
