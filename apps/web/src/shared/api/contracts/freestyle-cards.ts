export interface FreestyleContextPathItem {
  uid: string
  text: string
}

export interface FreestyleChapterContext {
  id: number
  name: string
  subject_id: number | null
  parent_id?: number | null
  subject?: { id: number; name: string; color?: string } | null
}

export interface FreestylePalaceContext {
  id: number
  title: string
  resolved_title?: string
  is_favorite?: boolean
  subject?: { id: number; name: string; color?: string } | null
  primary_chapter?: FreestyleChapterContext | null
  parent_chapter?: FreestyleChapterContext | null
}

export interface FreestyleReviewUnitCard {
  id: string
  type: 'mindmap_branch'
  content_type: 'mindmap_branch'
  presentation?: 'palace'
  palace_id: number
  exam_stars?: number
  is_new?: boolean
  palace_title?: string
  anchor_uid: string
  context_path: FreestyleContextPathItem[]
  node_uids: string[]
  node_count: number
  phase?: string
  palace_context?: FreestylePalaceContext | null
  unit_id: string
  unit_revision: number
  source_card_id?: string
  occurrence_kind?: 'source' | 'retry'
  retry_attempt?: number
  retry_after_cards?: number
}

export type FreestyleMindMapBranchCard = FreestyleReviewUnitCard
export type FreestyleCard = FreestyleReviewUnitCard
