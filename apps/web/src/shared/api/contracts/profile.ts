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
  mindmap_ai_split_api_key: string
  mindmap_ai_split_base_url: string
  mindmap_ai_split_model: string
  mindmap_ai_split_temperature: string
  mindmap_ai_split_max_children: string
  mindmap_ai_split_include_note: string
  mindmap_ai_split_custom_instruction: string
  [key: string]: string
}
export type AiPromptLayer = 'role' | 'task' | 'content' | 'boundary' | 'output' | 'quality'

export interface AiPromptBlock {
  key: string
  label: string
  description: string
  layer: AiPromptLayer
  sort_order: number
  template: string
  active_version_id?: string | null
  is_builtin: boolean
  is_active: boolean
  applicable_scene_keys: string[]
  placeholders: string[]
  affected_scene_keys: string[]
}

export interface AiPromptBlockVersion {
  id: string
  block_key: string
  template: string
  status: 'active' | 'archived'
  source: string
  created_at?: string | null
  activated_at?: string | null
}

export interface AiPromptRunSelection {
  block_keys?: string[]
  scene_instruction?: string
  run_instruction?: string
  /** User-filled visual cues for textbook knowledge emphasis, e.g. 带有下划线的文字 */
  emphasis_mark_description?: string
}

export interface CompiledPromptSnapshot {
  scene_key: string
  prompt_key: string
  text: string
  block_keys: string[]
  block_versions: Record<string, string | null>
  scene_instruction: string
  run_instruction: string
  emphasis_mark_description?: string
  scene_version_id?: string | null
  warnings: string[]
  estimated_tokens: number
}

export interface AiPromptSceneDefault {
  scene_key: string
  prompt_key: string
  label: string
  description: string
  category?: string
  block_keys: string[]
  blocks: AiPromptBlock[]
  scene_instruction: string
  active_version_id: string
  source: string
  recommended_block_keys: string[]
  compiled_prompt: string
  warnings: string[]
  estimated_tokens: number
}

export interface AiPromptSceneVersion {
  id: string
  scene_key: string
  block_keys: string[]
  scene_instruction: string
  status: 'active' | 'archived'
  source: string
  created_at?: string | null
  activated_at?: string | null
}
export interface AiRuntimeOptions {
  protocol?: 'openai' | 'gemini'
  model?: string
  thinking_enabled?: boolean | null
  prompt_override?: string | null
  prompt_options?: AiPromptRunSelection | null
}
export type AiScenarioRuntimeOptionsMap = Record<string, AiRuntimeOptions>
export type AiProviderKey = string
export type AiModelType = 'llm' | 'vl' | 'translation' | 'asr'

export interface ResolvedAiRuntimeMeta {
  scene_key: string
  scene_label?: string
  model_key: string
  model_label: string
  provider: AiProviderKey
  provider_label?: string
  model_type: AiModelType
  model_type_label?: string
  has_vision: boolean
  vision_processing_role?: 'direct_generation' | 'ocr_extraction' | null
  thinking_enabled: boolean
}

export interface AiModelCatalogItem {
  protocol?: 'openai' | 'gemini'
  api_model?: string
  key: string
  label: string
  display_name: string
  provider: AiProviderKey
  provider_label: string
  model_type: AiModelType
  model_type_label: string
  has_vision: boolean
  vision_processing_role?: 'direct_generation' | 'ocr_extraction' | null
  supports_thinking: boolean
  supports_temperature: boolean
  structured_output_mode: 'json_schema' | 'json_object' | 'prompt_only'
  input_price_per_million?: number | null
  output_price_per_million?: number | null
  cached_input_price_per_million?: number | null
  is_builtin: boolean
  is_active: boolean
  default_base_url: string
  usage_count?: number
  bound_scene_labels?: string[]
  last_used_at?: string | null
  last_status?: string | null
}
export interface AiProviderSettings {
  is_custom?: boolean
  protocol?: 'openai' | 'gemini'
  key: AiProviderKey
  label: string
  api_key_masked: string
  has_api_key: boolean
  base_url: string
  api_key_config_key: string
  base_url_config_key: string
  api_key_source?: 'db' | 'env' | 'default'
  base_url_source?: 'db' | 'env' | 'default'
  model_count?: number
  last_called_at?: string | null
  last_status?: string | null
  last_success_at?: string | null
  last_error_at?: string | null
  last_model?: string | null
}
export interface AiModelCategory {
  key: AiModelType
  label: string
  description: string
  shared_model?: string | null
  shared_thinking_enabled?: boolean
  has_shared_config?: boolean
  available_models: AiModelCatalogItem[]
  scene_keys: string[]
  scene_count?: number
  custom_scene_count?: number
  scene_details: Array<{
    key: string
    label: string
    description: string
  }>
}
export type AiReasoningEffort = 'default' | 'low' | 'medium' | 'high'
export interface AiSceneBinding {
  key: string
  label: string
  description: string
  category_key: AiModelType
  category_label: string
  config_key: string
  thinking_config_key: string
  default_model: string
  current_model: string
  default_thinking_enabled: boolean
  current_thinking_enabled: boolean
  effective_model: string
  effective_thinking_enabled: boolean
  reasoning_effort?: AiReasoningEffort
  inherits_category_default: boolean
  available_models: AiModelCatalogItem[]
  source_location: string
  latest_resolved_model?: ResolvedAiRuntimeMeta | null
  last_called_at?: string | null
  last_status?: string | null
  resolved_provider?: string | null
  resolved_model_label?: string | null
}
export interface AiModelImpactResponse {
  model_key: string
  model_label: string
  exists: boolean
  can_delete: boolean
  usage_count: number
  bound_scene_labels: string[]
  scene_impacts: Array<{
    key: string
    label: string
    category_key: AiModelType
    category_label: string
    config_key: string
  }>
  category_impacts: Array<{
    key: AiModelType
    label: string
  }>
}
export interface AiConnectionTestResponse {
  ok: boolean
  provider: AiProviderKey
  provider_label?: string
  model: string
  latency_ms: number
  error?: string | null
  source?: 'db' | 'env' | 'default'
  structured_output_probe?: {
    suggested_mode: 'json_schema' | 'json_object' | 'prompt_only'
    current_mode: 'json_schema' | 'json_object' | 'prompt_only'
    errors: Record<string, string>
    requires_confirmation: boolean
  }
}
export interface AiQualitySummary {
  range_days: number
  metrics: {
    total_calls: number
    success_rate: number
    structured_success_rate: number
    repair_rate: number
    p50_duration_ms: number | null
    p95_duration_ms: number | null
    input_tokens: number
    output_tokens: number
    cached_input_tokens: number
    estimated_cost: number
    has_estimated_cost: boolean
  }
  errors: Array<{ kind: string; count: number }>
}
export interface AiModelSettingsSummary {
  provider_count: number
  active_model_count: number
  scene_count: number
  recent_success_call_count: number
}
export interface AiModelSettingsResponse {
  /** 删除模型时：原来用它、现已改回未配置的场景与分类 */
  released?: string[]
  providers: AiProviderSettings[]
  categories: AiModelCategory[]
  models: AiModelCatalogItem[]
  scenes: AiSceneBinding[]
  scenarios?: AiSceneBinding[]
  summary?: AiModelSettingsSummary
}
export type AiModelMetadata = AiModelCatalogItem
export type AiModelScenario = AiSceneBinding
export type AiModelScenariosResponse = AiModelSettingsResponse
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
}
export interface ClientPreferencesResponse {
  items: ClientPreferences
}
