export type MindMapNodeType = 'chapter' | 'peg'

export type MindMapVisualTone = 'danger' | 'success' | 'warning' | 'info' | 'neutral'

export interface MindMapNodeStatusChip {
  text: string
  tone: MindMapVisualTone
  /** filled = emphasis (e.g. session); outline = secondary (e.g. long-term score) */
  style: 'filled' | 'outline'
}

export interface MindMapNodeVisual {
  concealText?: boolean
  /** Review/practice only: node is shown because it was recalled (drives the reveal flip). */
  revealed?: boolean
  placeholder?: boolean
  borderColor?: string | null
  /** Editor-only user mark fill (card background). */
  fillColor?: string | null
  outlineTones?: Array<'danger' | 'info'>
  highlighted?: boolean
  muted?: boolean
  badge?: { tone: MindMapBadgeTone; title: string } | null
  /** Compact labels above the card; host-owned content, generic rendering only. */
  statusChips?: MindMapNodeStatusChip[] | null
  /** Numeric corner badge (e.g. bottom-right count). Host-owned; canvas only renders. */
  countBadge?: MindMapCountBadge | null
  /** Ordered corner badges. Later items sit closer to the bottom-right corner. */
  countBadges?: MindMapCountBadge[] | null
  progress?: MindMapNodeProgress | null
}

/** 卡片左上角的小圆点。knowledge-* 是学习引擎的记忆着色（未学 / 初识 / 抢救期 / 过期 / 稳固 / 精通）。 */
export type MindMapBadgeTone =
  | 'danger' | 'success' | 'warning' | 'neutral'
  | 'knowledge-fog' | 'knowledge-fresh' | 'knowledge-amber' | 'knowledge-red' | 'knowledge-green' | 'knowledge-gold'

export interface MindMapNodeProgress {
  ratio: number
  tone: 'new' | 'review'
  /** Questions bound to this node's subtree (the corner badge number). */
  count: number
  /** Questions bound to the whole map (the denominator). */
  total: number
}

export type MindMapCountBadgeTone =
  | 'success' | 'danger' | 'warning' | 'neutral' | 'info' | 'rose'

export interface MindMapCountBadge {
  text: string
  tone: MindMapCountBadgeTone
  title?: string
  kind?: 'objective' | 'subjective'
}

export interface MindMapNode {
  id: string
  type: MindMapNodeType
  label: string
  originalId: number
  parentId: string | null
  metadata: Record<string, unknown>
}

export interface MindMapEdge {
  id: string
  source: string
  target: string
  type: 'parent-child' | 'custom'
  label?: string
  style?: 'solid' | 'dashed' | 'dotted'
  renderStyle?: { stroke: string; strokeWidth: number }
}

export interface GraphData { nodes: MindMapNode[]; edges: MindMapEdge[] }

export interface TreeNodeLike {
  id: number
  name: string
  parent_id?: number | null
  children?: TreeNodeLike[]
  [key: string]: unknown
}
