import type { QuizRuntimeState } from '@/modules/quiz/public'
import { stripMindMapHtml } from '@/shared/lib/mindmapRichText'
import type { RemediationQuestionItem } from './remediationJsonParser'

export interface StoredPreviewSession {
  items: RemediationQuestionItem[]
  states: Record<number, QuizRuntimeState>
  activeIndex: number
  selectedUnitIds: string[]
  /** UnitId -> ordered list of substantive mindmap knowledge point titles */
  unitNodes: Record<string, string[]>
  /** UnitId -> knowledge point titles already covered by preview questions */
  coveredByUnit: Record<string, string[]>
  /** Main-track question id remembered when user clicked "先预习本节" */
  returnAnchorQuestionId?: number | null
}

export const EMPTY_PREVIEW_SESSION: StoredPreviewSession = {
  items: [],
  states: {},
  activeIndex: 0,
  selectedUnitIds: [],
  unitNodes: {},
  coveredByUnit: {},
  returnAnchorQuestionId: null,
}

export interface UnitPreviewCoverage {
  unitId: string
  totalNodes: number
  coveredNodes: number
  uncoveredList: string[]
  percent: number
  questionCount: number
  answeredCount: number
  correctCount: number
  wrongCount: number
}

interface RawMindMapNode {
  data?: Record<string, unknown>
  children?: unknown
}

function normalizeNodeMatchKey(value: string): string {
  return value.replace(/[\s，。；：、（）()《》「」『』·\-—_]/g, '').toLowerCase()
}

function extractNodeUid(node: RawMindMapNode): string {
  return String(node.data?.uid ?? node.data?.memoryAnkiId ?? '').trim()
}

function extractNodeText(node: RawMindMapNode): string {
  return stripMindMapHtml(node.data?.text).replace(/\s*\n\s*/g, ' ').trim()
}

function extractNodeNote(node: RawMindMapNode): string {
  return stripMindMapHtml(node.data?.note).replace(/\s*\n\s*/g, ' ').trim()
}

function parseEditorDocRoot(editorDoc: unknown): RawMindMapNode | null {
  if (!editorDoc) return null
  try {
    const doc = typeof editorDoc === 'string' ? JSON.parse(editorDoc) : editorDoc
    if (doc && typeof doc === 'object' && doc.root && typeof doc.root === 'object') {
      return doc.root as RawMindMapNode
    }
  } catch {
    return null
  }
  return null
}

/**
 * Extracts a scoped outline and flat list of substantive knowledge points
 * belonging to a specific review unit inside a palace mind map.
 */
export function extractUnitKnowledgePoints({
  editorDoc,
  unitTitle,
  memberNodeUids,
  anchorUid,
}: {
  editorDoc: unknown
  unitTitle: string
  memberNodeUids: readonly string[]
  anchorUid?: string | null
}): { outline: string; points: string[] } {
  const root = parseEditorDocRoot(editorDoc)
  if (!root) {
    return { outline: unitTitle ? `- ${unitTitle}` : '', points: unitTitle ? [unitTitle] : [] }
  }

  const memberSet = new Set(memberNodeUids.filter(Boolean))
  const lines: string[] = []
  const points: string[] = []
  const seenPoints = new Set<string>()

  const addPoint = (text: string) => {
    const clean = text.trim()
    if (!clean) return
    const key = normalizeNodeMatchKey(clean)
    if (!key || seenPoints.has(key)) return
    seenPoints.add(key)
    points.push(clean)
  }

  const renderSubtree = (node: RawMindMapNode, depth: number, collectPoints: boolean) => {
    const text = extractNodeText(node)
    const note = extractNodeNote(node)
    const children = Array.isArray(node.children)
      ? node.children.filter((c): c is RawMindMapNode => Boolean(c && typeof c === 'object'))
      : []

    if (text) {
      lines.push(`${'  '.repeat(depth)}- ${text}`)
      if (note) {
        lines.push(`${'  '.repeat(depth + 1)}备注：${note}`)
      }
      // Prefer leaf/content nodes as coverage targets; include branch headers only when they have no children or carry a note
      if (collectPoints && (children.length === 0 || Boolean(note) || depth === 1)) {
        addPoint(text)
      }
    }
    for (const child of children) {
      renderSubtree(child, depth + 1, collectPoints)
    }
  }

  // Try locating the anchor node directly first for crisp subtree scoping
  const findByUid = (node: RawMindMapNode, uid: string): RawMindMapNode | null => {
    if (extractNodeUid(node) === uid) return node
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (child && typeof child === 'object') {
          const hit = findByUid(child as RawMindMapNode, uid)
          if (hit) return hit
        }
      }
    }
    return null
  }

  const renderMemberScoped = (node: RawMindMapNode, depth: number) => {
    const uid = extractNodeUid(node)
    if (memberSet.size > 0 && depth > 0 && uid && !memberSet.has(uid)) {
      return
    }
    const text = stripMindMapHtml(node.data?.text).replace(/\s*\n\s*/g, ' ').trim()
    const note = stripMindMapHtml(node.data?.note).replace(/\s*\n\s*/g, ' ').trim()
    const rawChildren = Array.isArray(node.children)
      ? node.children.filter((c): c is RawMindMapNode => Boolean(c && typeof c === 'object'))
      : []
    const scopedChildren = memberSet.size > 0
      ? rawChildren.filter((c) => {
          const cid = extractNodeUid(c)
          return !cid || memberSet.has(cid)
        })
      : rawChildren
    if (text) {
      lines.push(`${'  '.repeat(depth)}- ${text}`)
      if (note) {
        lines.push(`${'  '.repeat(depth + 1)}备注：${note}`)
      }
      if (scopedChildren.length === 0 || Boolean(note) || depth === 1) {
        addPoint(text)
      }
    }
    for (const child of scopedChildren) {
      renderMemberScoped(child, depth + 1)
    }
  }

  const anchorNode = anchorUid ? findByUid(root, anchorUid) : null
  if (anchorNode) {
    renderMemberScoped(anchorNode, 0)
  } else if (memberSet.size > 0) {
    const walkMatched = (node: RawMindMapNode, depth: number) => {
      const uid = extractNodeUid(node)
      if (memberSet.has(uid)) {
        renderMemberScoped(node, depth)
        return
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          if (child && typeof child === 'object') {
            walkMatched(child as RawMindMapNode, depth)
          }
        }
      }
    }
    walkMatched(root, 0)
  } else {
    renderSubtree(root, 0, true)
  }

  if (points.length === 0 && unitTitle.trim()) {
    addPoint(unitTitle)
  }

  return {
    outline: lines.join('\n') || (unitTitle ? `- ${unitTitle}` : ''),
    points: points.slice(0, 60),
  }
}

export function matchCoveredNodes(
  knownPoints: readonly string[],
  rawCovered: readonly string[],
): string[] {
  if (rawCovered.length === 0) return []
  if (knownPoints.length === 0) {
    return [...new Set(rawCovered.map((s) => s.trim()).filter(Boolean))]
  }

  const matched: string[] = []
  const seen = new Set<string>()
  const normalizedRaw = rawCovered.map((item) => ({
    original: item.trim(),
    key: normalizeNodeMatchKey(item),
  })).filter((entry) => Boolean(entry.key))

  for (const point of knownPoints) {
    const pKey = normalizeNodeMatchKey(point)
    if (!pKey) continue
    const hit = normalizedRaw.some(
      (entry) => entry.key === pKey || entry.key.includes(pKey) || pKey.includes(entry.key),
    )
    if (hit && !seen.has(point)) {
      seen.add(point)
      matched.push(point)
    }
  }

  // If AI used slightly different labels that didn't match knownPoints, keep up to 4 raw labels only when nothing matched
  if (matched.length === 0) {
    for (const entry of normalizedRaw.slice(0, 4)) {
      if (!seen.has(entry.original)) {
        seen.add(entry.original)
        matched.push(entry.original)
      }
    }
  }
  return matched
}

export function computeUnitPreviewCoverage(
  unitId: string,
  preview: StoredPreviewSession | undefined,
): UnitPreviewCoverage {
  const session = preview ?? EMPTY_PREVIEW_SESSION
  const unitItems = session.items.filter((item) => item.remediationMeta.unitId === unitId)
  const answered = unitItems.filter((item) => session.states[item.id]?.resolved)
  const correct = answered.filter((item) => session.states[item.id]?.correct === true)
  const wrong = answered.filter((item) => session.states[item.id]?.correct === false)

  const knownNodes = session.unitNodes[unitId] ?? []
  const rawCovered = new Set<string>(session.coveredByUnit[unitId] ?? [])
  for (const item of unitItems) {
    for (const label of item.remediationMeta.coveredNodes ?? []) {
      rawCovered.add(label)
    }
  }

  if (knownNodes.length > 0) {
    const matched = matchCoveredNodes(knownNodes, [...rawCovered])
    const matchedSet = new Set(matched)
    const uncoveredList = knownNodes.filter((pt) => !matchedSet.has(pt))
    const percent = Math.min(100, Math.round((matched.length / knownNodes.length) * 100))
    return {
      unitId,
      totalNodes: knownNodes.length,
      coveredNodes: matched.length,
      uncoveredList,
      percent,
      questionCount: unitItems.length,
      answeredCount: answered.length,
      correctCount: correct.length,
      wrongCount: wrong.length,
    }
  }

  const coveredCount = rawCovered.size
  return {
    unitId,
    totalNodes: coveredCount,
    coveredNodes: coveredCount,
    uncoveredList: [],
    percent: unitItems.length > 0 ? Math.min(100, Math.round((answered.length / unitItems.length) * 100)) : 0,
    questionCount: unitItems.length,
    answeredCount: answered.length,
    correctCount: correct.length,
    wrongCount: wrong.length,
  }
}

export function normalizeStoredPreviewSession(raw: unknown): StoredPreviewSession {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_PREVIEW_SESSION }
  }
  const rec = raw as Record<string, unknown>
  const items = Array.isArray(rec.items) ? (rec.items as RemediationQuestionItem[]) : []
  const states = rec.states && typeof rec.states === 'object' && !Array.isArray(rec.states)
    ? (rec.states as Record<number, QuizRuntimeState>)
    : {}
  const activeIndex = Math.max(0, Math.min(Math.max(0, items.length - 1), Number(rec.activeIndex) || 0))
  const selectedUnitIds = Array.isArray(rec.selectedUnitIds)
    ? rec.selectedUnitIds.map(String).filter(Boolean)
    : []
  const unitNodes: Record<string, string[]> = {}
  if (rec.unitNodes && typeof rec.unitNodes === 'object' && !Array.isArray(rec.unitNodes)) {
    for (const [k, v] of Object.entries(rec.unitNodes as Record<string, unknown>)) {
      if (Array.isArray(v)) unitNodes[k] = v.map(String).filter(Boolean)
    }
  }
  const coveredByUnit: Record<string, string[]> = {}
  if (rec.coveredByUnit && typeof rec.coveredByUnit === 'object' && !Array.isArray(rec.coveredByUnit)) {
    for (const [k, v] of Object.entries(rec.coveredByUnit as Record<string, unknown>)) {
      if (Array.isArray(v)) coveredByUnit[k] = v.map(String).filter(Boolean)
    }
  }
  const anchorRaw = Number(rec.returnAnchorQuestionId)
  const returnAnchorQuestionId = Number.isInteger(anchorRaw) && anchorRaw > 0 ? anchorRaw : null
  return {
    items,
    states,
    activeIndex,
    selectedUnitIds,
    unitNodes,
    coveredByUnit,
    returnAnchorQuestionId,
  }
}

export function hasPreviewSessionData(preview: StoredPreviewSession | undefined): boolean {
  if (!preview) return false
  return (
    preview.items.length > 0
    || Object.keys(preview.coveredByUnit).length > 0
    || preview.selectedUnitIds.length > 0
    || preview.returnAnchorQuestionId != null
  )
}
