import type { ExportBundleRequest, ExportCatalogResponse } from '@/shared/api/contracts/produce'

export const EXPORT_PROMPT_KEY = 'memory-anki.export-prompt'
export const QUESTION_TYPES = [
  ['single_choice', '单选'], ['multiple_choice', '多选'], ['true_false', '判断'],
  ['fill_blank', '填空'], ['matching', '连线'], ['ordering', '排序'],
  ['categorization', '归类'], ['short_answer', '简答'],
] as const

export function defaultExportRequest(): ExportBundleRequest {
  return {
    scope: { subject_ids: [], chapter_ids: [], palace_ids: [] },
    filters: { learning_status: 'all', review_states: [], question_status: 'all', wrong_band: 'all', question_types: [], source: 'all', only_palaces_with_matching_questions: false },
    content: {
      mindmap: { enabled: true, mode: 'full', include_node_ids: false, include_marks: true, include_memory_state: false, include_highlights: true },
      questions: { enabled: true, include_options: true, include_answers: true, include_analysis: true, include_attempt_stats: false, include_source: true, include_bound_nodes: false },
    },
    layout: 'palace_first', format: 'markdown', prompt: '', response_mode: 'preview',
  }
}

export function applyExportPreset(request: ExportBundleRequest, preset: 'full' | 'wrong' | 'review'): ExportBundleRequest {
  const defaults = defaultExportRequest()
  const next = { ...defaults, scope: request.scope, prompt: request.prompt, format: request.format }
  if (preset === 'wrong') {
    next.filters = { ...next.filters, question_status: 'wrong', only_palaces_with_matching_questions: true }
    next.content = {
      mindmap: { ...next.content!.mindmap, include_node_ids: true },
      questions: { ...next.content!.questions, include_attempt_stats: true, include_bound_nodes: true },
    }
  }
  if (preset === 'review') {
    next.filters = { ...next.filters, review_states: ['due', 'weak'] }
    next.content = {
      mindmap: { ...next.content!.mindmap, mode: 'matched_units', include_memory_state: true },
      questions: { ...next.content!.questions, enabled: false },
    }
  }
  return next
}

export interface ExportTreeNode { key: string; label: string; palaceIds: number[]; children: ExportTreeNode[] }

export function buildExportTree(catalog: ExportCatalogResponse): ExportTreeNode[] {
  const subjects = catalog.subjects as Array<{ id: number; name: string }>
  const chapters = catalog.chapters as Array<{ id: number; name: string; subject_id: number; parent_id: number | null }>
  const leaf = (palace: ExportCatalogResponse['palaces'][number]): ExportTreeNode => ({ key: `palace:${palace.id}`, label: palace.title, palaceIds: [palace.id], children: [] })
  const branch = (key: string, label: string, children: ExportTreeNode[]): ExportTreeNode => ({ key, label, children, palaceIds: [...new Set(children.flatMap(child => child.palaceIds))] })
  const chapterNode = (chapter: typeof chapters[number], ancestors: Set<number>): ExportTreeNode => {
    const seen = new Set([...ancestors, chapter.id])
    const descendants = chapters.filter(child => child.parent_id === chapter.id && !seen.has(child.id)).map(child => chapterNode(child, seen))
    const descendantPalaces = new Set(descendants.flatMap(child => child.palaceIds))
    return branch(`chapter:${chapter.id}`, chapter.name, [
      ...descendants,
      ...catalog.palaces.filter(palace => palace.chapter_ids.includes(chapter.id) && !descendantPalaces.has(palace.id)).map(leaf),
    ])
  }
  const roots = subjects.map(subject => {
    const subjectChapters = new Set(chapters.filter(chapter => chapter.subject_id === subject.id).map(chapter => chapter.id))
    return branch(`subject:${subject.id}`, subject.name, [
      ...chapters.filter(chapter => chapter.subject_id === subject.id && (!chapter.parent_id || !subjectChapters.has(chapter.parent_id))).map(chapter => chapterNode(chapter, new Set())),
      ...catalog.palaces.filter(palace => palace.subject_ids.includes(subject.id) && !palace.chapter_ids.some(id => subjectChapters.has(id))).map(leaf),
    ])
  })
  const represented = new Set(roots.flatMap(root => root.palaceIds))
  const uncategorized = catalog.palaces.filter(palace => !represented.has(palace.id)).map(leaf)
  if (uncategorized.length) roots.push(branch('uncategorized', '未归类', uncategorized))
  return roots
}

export function toggleExportSelection(selected: number[], ids: number[], checked: boolean) {
  const result = new Set(selected)
  ids.forEach(id => checked ? result.add(id) : result.delete(id))
  return [...result]
}
