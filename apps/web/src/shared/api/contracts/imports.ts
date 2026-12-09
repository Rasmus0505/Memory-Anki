export interface ImportApplyContext {
  source: 'import'
  jobId: string | null
  applyMode: 'replace' | 'append'
  sourceTitle: string
  expectedFingerprint?: string | null
  expectedNodeCount?: number | null
}

import type { MindMapDoc } from './mindmap'

export interface MindMapImportSourceNode {
  text: string
  rich_text_html?: string
  emphasis_marks?: Array<{
    kind: 'highlight' | 'underline' | 'wavy-underline'
    text: string
  }>
  children: MindMapImportSourceNode[]
}
export interface MindMapImportSourceTree {
  title: string
  children: MindMapImportSourceNode[]
}
export interface MindMapImportPreviewResponse {
  ok: boolean
  error?: string
  source_tree?: MindMapImportSourceTree
  editor_doc?: MindMapDoc | string | null
  extracted_text?: string
  image_count?: number
  selected_pages?: number[]
  structure_page?: number | null
  match_mode?: 'strict_match' | 'approximate_match' | 'direct_generation'
  can_apply?: boolean
  warnings?: string[]
  ocr_grounding_used?: boolean
  ocr_text_chars?: number | null
}
