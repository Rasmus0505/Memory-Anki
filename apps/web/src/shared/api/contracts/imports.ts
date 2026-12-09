export interface ImportApplyContext {
  source: 'import'
  jobId: string | null
  applyMode: 'replace' | 'append'
  sourceTitle: string
  expectedFingerprint?: string | null
  expectedNodeCount?: number | null
}

export interface MindMapImportSourceNode {
  text: string
  rich_text_html?: string
  emphasis_marks?: Array<{ kind: 'highlight' | 'underline' | 'wavy-underline'; text: string }>
  children: MindMapImportSourceNode[]
}
export interface MindMapImportSourceTree { title: string; children: MindMapImportSourceNode[] }