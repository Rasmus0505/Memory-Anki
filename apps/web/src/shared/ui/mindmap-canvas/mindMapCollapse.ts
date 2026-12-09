import type { MindMapNode } from './adapter'

/** Auto-collapse deep branches once a palace exceeds this many nodes. */
export const AUTO_COLLAPSE_MIN_NODES = 36

export const AUTO_COLLAPSE_MAX_EXPANDED_DEPTH = 1

export interface CollapseTreeIndex {
  byId: Map<string, MindMapNode>
  childrenByParent: Map<string, string[]>
  depthById: Map<string, number>
}

export function buildCollapseTreeIndex(nodes: readonly MindMapNode[]): CollapseTreeIndex {
  const byId = new Map<string, MindMapNode>()
  const childrenByParent = new Map<string, string[]>()
  for (const node of nodes) {
    byId.set(node.id, node)
    if (!node.parentId) continue
    const list = childrenByParent.get(node.parentId) ?? []
    list.push(node.id)
    childrenByParent.set(node.parentId, list)
  }

  const depthById = new Map<string, number>()
  const roots = nodes.filter((node) => node.parentId == null)
  const stack: Array<{ id: string; depth: number }> = roots.map((root) => ({ id: root.id, depth: 0 }))
  while (stack.length > 0) {
    const current = stack.pop()!
    depthById.set(current.id, current.depth)
    for (const childId of childrenByParent.get(current.id) ?? []) {
      stack.push({ id: childId, depth: current.depth + 1 })
    }
  }

  return { byId, childrenByParent, depthById }
}

export function countDescendants(
  nodeId: string,
  childrenByParent: ReadonlyMap<string, readonly string[]>,
): number {
  let count = 0
  const stack = [...(childrenByParent.get(nodeId) ?? [])]
  while (stack.length > 0) {
    const current = stack.pop()!
    count += 1
    stack.push(...(childrenByParent.get(current) ?? []))
  }
  return count
}

/** Nodes whose children should start collapsed for large maps. */
export function computeDefaultCollapsedNodeIds(
  nodes: readonly MindMapNode[],
  options?: { minNodes?: number; maxExpandedDepth?: number },
): Set<string> {
  const minNodes = options?.minNodes ?? AUTO_COLLAPSE_MIN_NODES
  const maxExpandedDepth = options?.maxExpandedDepth ?? AUTO_COLLAPSE_MAX_EXPANDED_DEPTH
  if (nodes.length < minNodes) return new Set()

  const { childrenByParent, depthById } = buildCollapseTreeIndex(nodes)
  const collapsed = new Set<string>()
  for (const node of nodes) {
    const children = childrenByParent.get(node.id)
    if (!children?.length) continue
    const depth = depthById.get(node.id) ?? 0
    if (depth >= maxExpandedDepth) collapsed.add(node.id)
  }
  return collapsed
}

export function reconcileCollapsedNodeIds(
  previous: ReadonlySet<string>,
  nodes: readonly MindMapNode[],
  options?: {
    practiceModeActive?: boolean
    /** Expand every branch without locking editing (unlike practiceModeActive). */
    forceExpanded?: boolean
    minNodes?: number
    maxExpandedDepth?: number
    forceDefault?: boolean
    /** Node ids present on the previous tree; used to detect brand-new parents. */
    knownNodeIds?: ReadonlySet<string>
  },
): Set<string> {
  if (options?.practiceModeActive || options?.forceExpanded) return new Set()

  const minNodes = options?.minNodes ?? AUTO_COLLAPSE_MIN_NODES
  const maxExpandedDepth = options?.maxExpandedDepth ?? AUTO_COLLAPSE_MAX_EXPANDED_DEPTH
  const { childrenByParent, depthById, byId } = buildCollapseTreeIndex(nodes)

  if (options?.forceDefault) {
    return computeDefaultCollapsedNodeIds(nodes, { minNodes, maxExpandedDepth })
  }

  // Preserve collapse choices for surviving branch parents. Empty `previous`
  // (expand-all) stays empty for those parents.
  const next = new Set<string>()
  for (const id of previous) {
    if (!byId.has(id)) continue
    if ((childrenByParent.get(id) ?? []).length === 0) continue
    next.add(id)
  }

  if (nodes.length < minNodes) return next

  const knownNodeIds = options?.knownNodeIds
  for (const node of nodes) {
    if (previous.has(node.id) || next.has(node.id)) continue
    // Already-known nodes keep the user's expand/collapse decision.
    if (knownNodeIds?.has(node.id)) continue
    // Without a known set, empty previous means expand-all: do not re-seed
    // every deep parent (that was the auto-collapse-after-expand-all bug).
    if (!knownNodeIds && previous.size === 0) continue
    const children = childrenByParent.get(node.id)
    if (!children?.length) continue
    if (knownNodeIds && children.some((childId) => knownNodeIds.has(childId))) continue
    const depth = depthById.get(node.id) ?? 0
    if (depth >= maxExpandedDepth) next.add(node.id)
  }

  return next
}

export function computeRevealCollapsedNodeIds(
  nodes: readonly MindMapNode[],
  revealMap: Readonly<Record<string, string>>,
  options?: { rootId?: string | null },
): Set<string> {
  const { childrenByParent } = buildCollapseTreeIndex(nodes)
  return computeRevealCollapsedFromChildren(childrenByParent, revealMap, options)
}

export function computeRevealCollapsedNodeIdsFromParentMap(
  parentByUid: ReadonlyMap<string, string | null>,
  revealMap: Readonly<Record<string, string>>,
  options?: { rootId?: string | null },
): Set<string> {
  const childrenByParent = new Map<string, string[]>()
  for (const [uid, parent] of parentByUid) {
    // Register every uid so leaves resolve to an empty child list rather than
    // being skipped as unknown parents.
    if (!childrenByParent.has(uid)) childrenByParent.set(uid, [])
    if (!parent) continue
    const list = childrenByParent.get(parent) ?? []
    list.push(uid)
    childrenByParent.set(parent, list)
  }
  return computeRevealCollapsedFromChildren(childrenByParent, revealMap, options)
}

function computeRevealCollapsedFromChildren(
  childrenByParent: ReadonlyMap<string, readonly string[]>,
  revealMap: Readonly<Record<string, string>>,
  options?: { rootId?: string | null },
): Set<string> {
  const collapsed = new Set<string>()
  for (const [uid, children] of childrenByParent) {
    if (children.length === 0) continue
    if (children.some((childId) => cardSlotHasAppeared(revealMap[childId]))) continue
    collapsed.add(uid)
  }
  const rootId = options?.rootId
  if (rootId) collapsed.delete(rootId)
  return collapsed
}

function cardSlotHasAppeared(state: string | undefined) {
  return state === 'placeholder' || state === 'revealed'
}

/** Hide every descendant under a collapsed ancestor (not the collapsed node itself). */
export function collectHiddenNodeIds(
  nodes: readonly MindMapNode[],
  collapsedNodeIds: ReadonlySet<string>,
): Set<string> {
  if (collapsedNodeIds.size === 0) return new Set()

  const { childrenByParent } = buildCollapseTreeIndex(nodes)
  const hidden = new Set<string>()
  for (const collapsedId of collapsedNodeIds) {
    const stack = [...(childrenByParent.get(collapsedId) ?? [])]
    while (stack.length > 0) {
      const current = stack.pop()!
      if (hidden.has(current)) continue
      hidden.add(current)
      stack.push(...(childrenByParent.get(current) ?? []))
    }
  }
  return hidden
}

export function isNodeCollapsed(
  nodeId: string,
  collapsedNodeIds: ReadonlySet<string>,
): boolean {
  return collapsedNodeIds.has(nodeId)
}

export function toggleCollapsedNodeId(
  nodes: readonly MindMapNode[],
  collapsedNodeIds: ReadonlySet<string>,
  nodeId: string,
): Set<string> {
  const next = new Set(collapsedNodeIds)
  if (next.has(nodeId)) {
    // Expanding one level: show direct children, keep grandchildren folded.
    next.delete(nodeId)
    const { childrenByParent, byId } = buildCollapseTreeIndex(nodes)
    if (!byId.has(nodeId)) return next
    for (const childId of childrenByParent.get(nodeId) ?? []) {
      if ((childrenByParent.get(childId) ?? []).length > 0) {
        next.add(childId)
      }
    }
    return next
  }
  next.add(nodeId)
  return next
}

/** Expand every ancestor so `nodeId` becomes visible. */
export function expandAncestorsForNode(
  nodes: readonly MindMapNode[],
  collapsedNodeIds: ReadonlySet<string>,
  nodeId: string,
): Set<string> {
  if (collapsedNodeIds.size === 0) return new Set(collapsedNodeIds)

  const { byId } = buildCollapseTreeIndex(nodes)
  if (!byId.has(nodeId)) return new Set(collapsedNodeIds)

  const next = new Set(collapsedNodeIds)
  const seen = new Set<string>()
  let current = byId.get(nodeId) ?? null
  while (current?.parentId) {
    if (seen.has(current.id)) break
    seen.add(current.id)
    next.delete(current.parentId)
    current = byId.get(current.parentId) ?? null
  }
  return next
}

/** Visible nodes + direct children under a focus node (for fit-branch). */
export function collectBranchNodeIds(
  nodes: readonly MindMapNode[],
  focusNodeId: string | null | undefined,
  collapsedNodeIds: ReadonlySet<string>,
): string[] {
  if (!focusNodeId) return []
  const { childrenByParent, byId } = buildCollapseTreeIndex(nodes)
  if (!byId.has(focusNodeId)) return []

  const hidden = collectHiddenNodeIds(nodes, collapsedNodeIds)
  const ids: string[] = []
  const stack = [focusNodeId]
  while (stack.length > 0) {
    const current = stack.pop()!
    if (hidden.has(current) && current !== focusNodeId) continue
    ids.push(current)
    if (collapsedNodeIds.has(current)) continue
    for (const childId of childrenByParent.get(current) ?? []) {
      stack.push(childId)
    }
  }
  return ids
}

export type CollapseModeKey = 'p' | 'r' | 'x' | 'e'

export interface CollapseTransitionInput {
  previousCollapsed: ReadonlySet<string>
  previousSignature: string
  nodes: readonly MindMapNode[]
  knownNodeIds: ReadonlySet<string>
  practiceModeActive?: boolean
  forceExpanded?: boolean
  revealCollapsedNodeIds?: ReadonlySet<string> | null
}

export interface CollapseTransitionResult {
  signature: string
  /** `null` means the tree identity did not change; keep the current folds. */
  collapsed: Set<string> | null
  knownNodeIds: Set<string>
}

export function collapseModeKey(options: {
  practiceModeActive?: boolean
  forceExpanded?: boolean
  revealCollapsedNodeIds?: ReadonlySet<string> | null
}): CollapseModeKey {
  if (options.practiceModeActive) return 'p'
  if (options.revealCollapsedNodeIds) return 'r'
  if (options.forceExpanded) return 'x'
  return 'e'
}

export function collapseNodeSignature(nodes: readonly MindMapNode[]): string {
  return nodes.map((node) => node.id).join(',')
}

export function resolveCollapseTransition(
  input: CollapseTransitionInput,
): CollapseTransitionResult {
  const modeKey = collapseModeKey(input)
  const currentIds = input.nodes.map((node) => node.id)
  const signature = `${modeKey}:${collapseNodeSignature(input.nodes)}`
  const knownNodeIds = new Set(currentIds)
  if (!input.previousSignature) {
    const collapsed = input.revealCollapsedNodeIds && modeKey === 'r'
      ? new Set(input.revealCollapsedNodeIds)
      : reconcileCollapsedNodeIds(new Set(), input.nodes, {
          practiceModeActive: input.practiceModeActive,
          forceExpanded: input.forceExpanded,
          forceDefault: true,
        })
    return { signature, collapsed, knownNodeIds }
  }
  if (input.previousSignature === signature) {
    return { signature, collapsed: null, knownNodeIds: new Set(input.knownNodeIds) }
  }
  const previousMode = input.previousSignature.charAt(0)
  const modeChanged = previousMode !== modeKey
  if (modeChanged && modeKey === 'r' && input.revealCollapsedNodeIds) {
    return { signature, collapsed: new Set(input.revealCollapsedNodeIds), knownNodeIds }
  }
  return {
    signature,
    collapsed: reconcileCollapsedNodeIds(input.previousCollapsed, input.nodes, {
      practiceModeActive: input.practiceModeActive,
      // Unit-scope edit passes forceExpanded together with the flip seed.
      // Honoring it after entry would wipe the seed on the next card edit.
      forceExpanded: modeKey === 'r' ? false : input.forceExpanded,
      forceDefault: modeChanged,
      knownNodeIds: input.knownNodeIds,
    }),
    knownNodeIds,
  }
}

/**
 * Expand `rootId` and every descendant: remove them from the collapsed set.
 * Other collapsed branches stay collapsed.
 */
export function expandSubtreeCollapsedIds(
  nodes: readonly MindMapNode[],
  collapsedNodeIds: ReadonlySet<string>,
  rootId: string,
): Set<string> {
  if (!rootId) return new Set(collapsedNodeIds)
  const { childrenByParent, byId } = buildCollapseTreeIndex(nodes)
  if (!byId.has(rootId)) return new Set(collapsedNodeIds)

  const next = new Set(collapsedNodeIds)
  next.delete(rootId)
  const stack = [...(childrenByParent.get(rootId) ?? [])]
  while (stack.length > 0) {
    const current = stack.pop()!
    next.delete(current)
    stack.push(...(childrenByParent.get(current) ?? []))
  }
  return next
}
