export interface BackupSummary {
  /** list_backups walks three directories; "rolling" was missing here, so those entries rendered as 事故快照. */
  kind: "full" | "rolling" | "rescue"
  /** full = 完整备份(含附件等大目录)，rolling = 轻量备份(仅数据库+迁移状态) */
  scope?: "full" | "rolling"
  full?: boolean
  name: string
  path: string
  created_at: string
  reason: string
  has_database: boolean
  has_attachments: boolean
  has_english_data?: boolean
  included_items?: string[]
}
export interface BackupListResponse {
  items: BackupSummary[]
}
export interface ReviewSettings {
  default_review_mode: string
  desired_retention?: string
  maximum_interval?: string
  learning_steps?: string
  relearning_steps?: string
  /** "true" / "false" — interval fuzzing on real rating writes. */
  enable_fuzzing?: string
  /** Daily new-card release limit (string number). */
  daily_new_limit?: string
  [key: string]: string
}
/** 出题请求带的选项：`route` 是这一次在确认弹窗里选定的线路（不带就用默认线路）。 */
export interface AiRuntimeOptions {
  thinking_enabled?: boolean | null
  route?: AiRouteRef | null
}
export type AiReasoningEffort = 'default' | 'off' | 'low' | 'medium' | 'high'

/** The one AI model (刷题流 补漏/预习 + AI 问). The key is write-only. */
export type AiProtocol = 'gemini' | 'openai'
/** 思考程度：关 / 低 / 中 / 高。 */
export type AiEffort = 'off' | 'low' | 'medium' | 'high'
export interface AiKey {
  id: string
  name: string
  enabled: boolean
  has_api_key: boolean
  api_key_hint: string
  /** 这把密钥能用的模型（可从供应商拉取后勾选） */
  models: string[]
}
/** 供应商：一个地址 + 接口格式，下面挂多把密钥，每把密钥各自对应一些模型。 */
export interface AiProvider {
  id: string
  name: string
  base_url: string
  protocol: AiProtocol
  enabled: boolean
  keys: AiKey[]
}
/** 一条可用线路 = 供应商 + 密钥 + 模型。 */
export interface AiRouteRef {
  provider_id: string
  key_id: string
  model: string
}
export interface AiRouteOption extends AiRouteRef {
  provider_name: string
  /** 供应商有多把密钥时才有，用来区分同名模型 */
  key_name: string
  protocol: AiProtocol
  is_default: boolean
}
export interface AiSettings {
  providers: AiProvider[]
  default_route: AiRouteRef | null
  default_effort: AiEffort
  routes: AiRouteOption[]
  configured: boolean
  usable_count: number
  /** 默认线路的模型名（兼容旧字段） */
  model: string
  protocol: AiProtocol
  thinking_enabled: boolean
}
export interface AiKeyUpdate {
  id?: string
  name?: string
  enabled?: boolean
  models?: string[]
  api_key?: string
  clear_api_key?: boolean
}
export interface AiProviderUpdate {
  id?: string
  name?: string
  base_url?: string
  protocol?: AiProtocol
  enabled?: boolean
  keys?: AiKeyUpdate[]
}
export interface AiSettingsUpdate {
  providers?: AiProviderUpdate[]
  default_route?: AiRouteRef | null
  default_effort?: AiEffort
}
export interface AiConnectionTestResult {
  ok: boolean
  message: string
  reply?: string
  latency_ms?: number
}
export interface AiModelOption {
  id: string
  display_name: string
}
export type AiCallScene = 'remediation' | 'preview' | 'ask' | 'test' | 'other'
export interface AiCallLogEntry {
  ts: number
  scene: AiCallScene
  label: string
  relay: string
  model: string
  effort?: string
  ok: boolean
  latency_ms: number
  error: string
  prompt_chars: number
  reply_chars: number
  reasoning_tokens?: number
  attempt: number
  stopped: boolean
}
export interface AiCallLogSummary {
  calls_24h: number
  ok_24h: number
  failed_24h: number
  fallback_24h: number
  avg_latency_ms: number
  relays: { relay: string; calls: number; ok: number; avg_latency_ms: number }[]
}
export interface AiCallLogResponse {
  items: AiCallLogEntry[]
  total: number
  summary: AiCallLogSummary
}
export interface ImportPalacesResponse {
  ok: boolean
  count?: number
  error?: string
}
export interface CreateBackupResponse {
  ok: boolean
  path: string
}
export interface RestoreBackupResponse {
  ok: boolean
  rescue_path: string
}
export interface FullImportManifest {
  format_version: number
  alembic_revision: string
  created_at: string
  table_counts: Record<string, number>
}
export interface FullImportPreviewResponse {
  ok: boolean
  error?: string
  manifest?: FullImportManifest
  attachment_count?: number
  schema_match?: boolean
  current_alembic_revision?: string
}
export interface FullImportResponse {
  ok: boolean
  error?: string
  table_counts?: Record<string, number>
  restored_attachments?: number
}
export interface FreestyleQuizRatingSettings {
  auto_sync?: boolean
  strict?: boolean
}
export interface ClientPreferences {
  freestyle_wrong_priority?: boolean | null
  freestyle_quiz_rating_settings?: FreestyleQuizRatingSettings | null
  /** Freestyle quiz right-rail batch scope (selected chapter/unit IDs per round). */
  freestyle_quiz_batch_scope?: Record<string, string[]> | null
  memory_anki_shortcuts: Record<string, unknown> | null
  review_feedback_settings: Record<string, unknown> | null
  english_practice_settings: Record<string, unknown> | null
  study_goals: Record<string, unknown> | null
  palace_list_view_settings: Record<string, unknown> | null
  palace_shelf_view_settings: Record<string, unknown> | null
  /** Immersive freestyle queue settings; shared across PWA and desktop via backend. */
  freestyle_feed_config: Record<string, unknown> | null
  /** Immersive freestyle display preferences; shared across PWA and desktop via backend. */
  freestyle_display_settings?: Record<string, unknown> | null
  /** Saved mind-map card mark-color labels + last used color. */
  mark_color_labels?: Record<string, unknown> | null
  /** Global flip-card reveal granularity and placeholder behavior. */
  flip_card_reveal_config?: Record<string, unknown> | null
  /** Multiple-choice answering as options vs short-answer recall. Shared across PWA and desktop. */
  quiz_answer_mode?: Record<string, unknown> | null
  /** Shared answer-dialog question-body font size, as `{ percent: 70..180 }`. */
  quiz_font_scale?: Record<string, unknown> | null
  /** Shared do-question shortcuts for every answering window. */
  quiz_shortcuts?: Record<string, unknown> | null
  /** Floating-window size and position as viewport ratios, shared across devices. */
  window_layouts?: Record<string, unknown> | null
  /** Growth wardrobe picks and which ceremonies were already shown; shared across devices. */
  growth_state?: Record<string, unknown> | null
  /** English II cloze words the reader marked or dismissed. */
  english_cloze_marks?: { marked?: string[]; dismissed?: string[] } | null
  /** AI remediation mode, timing, placement, and escalation preferences. */
  ai_remediation_prefs?: Record<string, unknown> | null
  /** Wrong-question attack pack export and generation preferences. */
  attack_pack_config?: Record<string, unknown> | null
  /** App appearance theme preference ('light' | 'dark' | 'system'). */
  theme_preference?: 'light' | 'dark' | 'system' | null
  /** English listening dictation mask rect and enabled state per course. */
  english_dictation_masks?: Record<string, unknown> | null
  /** Small personal settings (做题手感, 金豆, 阅读字号, …) shared by every device; see shared/preferences/personalPrefs. */
  personal_prefs?: Record<string, unknown> | null
}
export interface ClientPreferencesResponse {
  items: ClientPreferences
}
