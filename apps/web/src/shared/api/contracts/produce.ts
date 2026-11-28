// 复制导出工作台的请求/响应契约，字段与后端
// `modules/produce/domain/export_schemas.py` 一一对应（只读聚合，不写库）。

export type ExportQuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'fill_blank'
  | 'matching'
  | 'ordering'
  | 'categorization'
  | 'short_answer'

export interface ExportScope {
  subject_ids: number[]
  chapter_ids: number[]
  palace_ids: number[]
}

export interface ExportFilters {
  learning_status: 'all' | 'learned' | 'unlearned'
  review_states: Array<'due' | 'weak'>
  question_status: 'all' | 'wrong' | 'unanswered' | 'marked'
  wrong_band: 'all' | 'once' | 'repeated' | 'latest_wrong'
  question_types: ExportQuestionType[]
  source: 'all' | 'exam' | 'ai'
  only_palaces_with_matching_questions: boolean
}

export interface ExportMindMapOptions {
  enabled: boolean
  mode: 'full' | 'matched_units'
  include_node_ids: boolean
  include_marks: boolean
  include_memory_state: boolean
  include_highlights: boolean
}

export interface ExportQuestionOptions {
  enabled: boolean
  include_options: boolean
  include_answers: boolean
  include_analysis: boolean
  include_attempt_stats: boolean
  include_source: boolean
  include_bound_nodes: boolean
}

export interface ExportContentOptions {
  mindmap: ExportMindMapOptions
  questions: ExportQuestionOptions
}

export interface ExportBundleRequest {
  scope: ExportScope
  filters: ExportFilters
  content: ExportContentOptions
  layout: 'palace_first' | 'maps_first'
  format: 'markdown' | 'text' | 'json'
  prompt: string
  response_mode: 'preview' | 'full'
}

export interface ExportStats {
  chapter_count: number
  palace_count: number
  unit_count: number
  question_count: number
  char_count: number
  estimated_tokens: number
}

export interface ExportBundleResponse {
  content: string
  stats: ExportStats
  suggested_filename: string
  truncated: boolean
  notices: string[]
}

export interface ExportCatalogSubject {
  id: number
  name: string
}

export interface ExportCatalogChapter {
  id: number
  name: string
  subject_id: number
  parent_id: number | null
}

export interface ExportCatalogPalace {
  id: number
  title: string
  subject_ids: number[]
  chapter_ids: number[]
  primary_chapter_id: number | null
  due: boolean
  wrong: boolean
}

export interface ExportCatalogResponse {
  subjects: ExportCatalogSubject[]
  chapters: ExportCatalogChapter[]
  palaces: ExportCatalogPalace[]
}
