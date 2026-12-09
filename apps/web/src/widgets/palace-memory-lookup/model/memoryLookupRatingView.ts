import type { MindMapEditorState } from '@/shared/api/contracts'
import { coerceEditorDoc, type EditorDoc, type EditorDocNode } from '@/shared/lib/mindmap-split-marks/splitMarks'

export type PermanentMarkRatingRow = {
  nodeUid: string
  text: string
  /** Null when no review unit covers this node yet. */
  unitId: string | null
  /** 1 忘记 · 2 困难 · 3 记得 · 4 轻松; null while the unit has no rating. */
  rating: number | null
  revision: number | null
}

export const RATING_WORDS: Record<number, string> = { 1: '忘记', 2: '困难', 3: '记得', 4: '轻松' }

function nodeUidOf(node: EditorDocNode): string {
  const data = node.data ?? {}
  return String(data.uid || data.memoryAnkiId || '').trim()
}

function isPermanentMark(node: EditorDocNode): boolean {
  return node.data?.permanentSplitMark === true
}

/** Keeps permanent-mark descendants, lifting them over any unmarked node in between. */
function keepPermanentMarks(node: EditorDocNode): EditorDocNode[] {
  const kept = (node.children ?? []).flatMap(keepPermanentMarks)
  if (isPermanentMark(node)) return [{ ...node, children: kept }]
  return kept
}

export function pruneToPermanentMarks(
  doc: EditorDoc | string | null | undefined,
): EditorDoc | null {
  const resolved = coerceEditorDoc(doc)
  if (!resolved?.root) return null
  const root = resolved.root
  return {...resolved, root: { ...root, children: (root.children ?? []).flatMap(keepPermanentMarks) } }
}

/** Derived editor state for the rating view. The source state is not mutated. */
export function buildRatingEditorState(
  state: MindMapEditorState,
): MindMapEditorState {
  const pruned = pruneToPermanentMarks(state.editor_doc as EditorDoc | string | null)
  return { ...state, editor_doc: pruned ? (pruned as Record<string, unknown>) : state.editor_doc }
}

function collectMarkedNodes(node: EditorDocNode, out: EditorDocNode[]) {
  if (isPermanentMark(node)) out.push(node)
  for (const child of node.children ?? []) collectMarkedNodes(child, out)
}

export function buildPermanentMarkRatingRows(
  doc: EditorDoc | string | null | undefined,
  unitIdByNode: Record<string, string>,
  ratings: Record<string, { rating: number; revision: number }>,
  palaceUnit?: { unitId: string; anchorUid: string },
): PermanentMarkRatingRow[] {
  const resolved = coerceEditorDoc(doc)
  if (!resolved?.root) return []
  const marked: EditorDocNode[] = []
  collectMarkedNodes(resolved.root, marked)
  return marked.map((node) => {
    const nodeUid = nodeUidOf(node)
    const isRoot = node === resolved.root
    const unitId = (isRoot && palaceUnit?.anchorUid === nodeUid ? palaceUnit.unitId : null) ?? unitIdByNode[nodeUid]
      ?? null
    const current = unitId ? ratings[unitId] : undefined
    return {
      nodeUid,
      text: String(node.data?.text ?? '').trim() || nodeUid,
      unitId,
      rating: current?.rating ?? null,
      revision: current?.revision ?? null,
    }
  })
}

export function descendantPermanentMarkUids(
  doc: EditorDoc | string | null | undefined,
  nodeUid: string,
): string[] {
  const resolved = coerceEditorDoc(doc)
  if (!resolved?.root) return []
  let target: EditorDocNode | null = null
  const find = (node: EditorDocNode) => {
    if (target) return
    if (nodeUidOf(node) === nodeUid) target = node
    else for (const child of node.children ?? []) find(child)
  }
  find(resolved.root)
  if (!target) return []
  const out: string[] = []
  const collect = (node: EditorDocNode, isStart: boolean) => {
    if (!isStart && isPermanentMark(node)) out.push(nodeUidOf(node))
    for (const child of node.children ?? []) collect(child, false)
  }
  collect(target, true)
  return out
}

export function ratingMasteryByNode(
  rows: PermanentMarkRatingRow[],
): Record<string, { status: string; manualLabel: null; masteryScore: null }> {
  const statusByRating: Record<number, string> = {
    1: 'rating-forgot',
    2: 'rating-hard',
    3: 'rating-good',
    4: 'rating-easy',
  }
  const out: Record<string, { status: string; manualLabel: null; masteryScore: null }> = {}
  for (const row of rows) {
    if (row.rating == null) continue
    out[row.nodeUid] = { status: statusByRating[row.rating], manualLabel: null, masteryScore: null }
  }
  return out
}

/** Node uid → unit id, from the unit-pass-states response (one unit covers several nodes). */
export function unitIdByNodeFromPassStates(
  items: Array<{ unit_id: string; node_uids: string[]; anchor_uid?: string; unit_kind?: string }>,
): Record<string, string> {
  const map: Record<string, string> = {}
  for (const item of items) {
    for (const uid of item.node_uids) map[uid] = item.unit_id
    if (item.unit_kind === 'palace' && item.anchor_uid) map[item.anchor_uid] = item.unit_id
  }
  return map
}
