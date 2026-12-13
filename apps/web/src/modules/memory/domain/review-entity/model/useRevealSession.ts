import * as React from 'react'
import type { RevealState } from './revealState'
import type { MindMapEditorState } from '@/shared/api/contracts'
import type { MindMapSelection } from '@/modules/content/public'
import {
  advanceBulkRevealState,
  advanceRevealStateForNodeClick,
  planTargetRevealAdvances,
  buildInitialRevealState,
  buildSelectionNodeId,
  buildVisibleEditorState,
  buildReviewTree,
  countRevealedInMap,
  flattenNodes,
  revealTopologyKey,
  hasPendingBulkReveal,
  hideRevealStateBranch,
  parseEditorDoc,
  retractRevealStateBranch,
  DEFAULT_FLIP_CARD_REVEAL_CONFIG,
  type BulkRevealScope,
  type FlipCardRevealConfig,
  type RevealFlowOptions,
  sanitizeRedNodeIds,
} from '@/modules/memory/domain/review-entity/model/review-flow-tree'

interface UseRevealSessionOptions {
  title: string
  editorState: MindMapEditorState | null
  focusNodeIds?: Iterable<string>
  /** Optional freestyle-only scope for cards that may be revealed. */
  allowedNodeIds?: Iterable<string>
  revealConfig?: FlipCardRevealConfig
  pendingAdvancePolicy?: 'queue' | 'latest-only'
  /** Remote live-study reveal map. Replaces local state when the JSON changes. */
  syncedRevealMap?: Record<string, RevealState> | null
}

const EMPTY_FOCUS_NODE_IDS: string[] = []

type RevealAction =
  | { type: 'advance'; nodeId: string }
  | { type: 'hide'; nodeId: string }
  | { type: 'bulk'; nodeId: string; scope: BulkRevealScope }

export function useRevealSession({
  title,
  editorState,
  focusNodeIds = EMPTY_FOCUS_NODE_IDS,
  allowedNodeIds,
  revealConfig = DEFAULT_FLIP_CARD_REVEAL_CONFIG,
  pendingAdvancePolicy = 'queue',
  syncedRevealMap = null,
}: UseRevealSessionOptions) {
  const parsedDoc = React.useMemo(() => parseEditorDoc(editorState?.editor_doc ?? null), [editorState?.editor_doc])
  const root = React.useMemo(() => buildReviewTree(parsedDoc, title), [parsedDoc, title])
  const nodeMap = React.useMemo(() => flattenNodes(root), [root])
  const docFingerprint = React.useMemo(() => JSON.stringify(parsedDoc ?? {}), [parsedDoc])
  const focusNodeIdsKey = React.useMemo(
    () => JSON.stringify(Array.from(focusNodeIds, (value) => String(value || '').trim())),
    [focusNodeIds],
  )
  const normalizedFocusNodeIds = React.useMemo(() => JSON.parse(focusNodeIdsKey) as string[], [focusNodeIdsKey])
  const allowedNodeIdsKey = React.useMemo(
    () => allowedNodeIds == null
      ? null
      : JSON.stringify(Array.from(allowedNodeIds, (value) => String(value || '').trim())),
    [allowedNodeIds],
  )
  const normalizedAllowedNodeIds = React.useMemo(
    () => allowedNodeIdsKey == null ? undefined : JSON.parse(allowedNodeIdsKey) as string[],
    [allowedNodeIdsKey],
  )
  const revealGranularity = revealConfig.granularity
  const revealStage = revealConfig.stage
  const revealOptions = React.useMemo<RevealFlowOptions>(
    () => ({
      focusNodeIds: normalizedFocusNodeIds,
      allowedNodeIds: normalizedAllowedNodeIds,
      revealGranularity,
      revealStage,
    }),
    [normalizedAllowedNodeIds, normalizedFocusNodeIds, revealGranularity, revealStage],
  )
  const [revealMap, setRevealMap] = React.useState<Record<string, RevealState>>(
    () => buildInitialRevealState(root, syncedRevealMap, revealOptions),
  )
  const [redNodeIds, setRedNodeIds] = React.useState(() => new Set<string>())
  const [docVersion, setDocVersion] = React.useState(0)
  const [hoveredNodeId, setHoveredNodeId] = React.useState<string | null>(null)
  const revealMapRef = React.useRef(revealMap)
  /** Live hover (cleared on mouseleave). */
  const hoveredNodeIdRef = React.useRef<string | null>(null)
  const stickyBulkTargetNodeIdRef = React.useRef<string | null>(null)
  const lockedBulkTargetNodeIdRef = React.useRef<string | null>(null)
  const revealActionQueueRef = React.useRef<RevealAction[]>([])
  const revealActionFrameRef = React.useRef<number | null>(null)

  const clearLockedBulkTarget = React.useCallback(() => { lockedBulkTargetNodeIdRef.current = null }, [])

  React.useEffect(() => { revealMapRef.current = revealMap }, [revealMap])

  const syncedRevealKey = JSON.stringify(syncedRevealMap ?? null)
  React.useEffect(() => {
    if (syncedRevealMap == null) return
    const normalized = buildInitialRevealState(root, syncedRevealMap, revealOptions)
    if (JSON.stringify(revealMapRef.current) === JSON.stringify(normalized)) return
    const currentRevealed = countRevealedInMap(revealMapRef.current)
    const incomingRevealed = countRevealedInMap(normalized)
    if (currentRevealed > 0 && incomingRevealed < currentRevealed) return
    revealMapRef.current = normalized
    setRevealMap(normalized)
  }, [revealOptions, root, syncedRevealKey, syncedRevealMap])

  React.useEffect(() => { hoveredNodeIdRef.current = hoveredNodeId }, [hoveredNodeId])

  React.useEffect(() => {
    return () => {
      if (revealActionFrameRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(revealActionFrameRef.current)
      }
      revealActionFrameRef.current = null
      revealActionQueueRef.current = []
    }
  }, [])

  const topologyKey = React.useMemo(() => revealTopologyKey(root), [root])
  const lastTopologyKeyRef = React.useRef(topologyKey)
  React.useEffect(() => {
    if (lastTopologyKeyRef.current === topologyKey) return
    lastTopologyKeyRef.current = topologyKey
    const nextRevealMap = buildInitialRevealState(root, revealMapRef.current, revealOptions)
    revealMapRef.current = nextRevealMap
    setRevealMap(nextRevealMap)
    setRedNodeIds((current) => sanitizeRedNodeIds(root, current))
  }, [revealOptions, root, topologyKey])

  React.useEffect(() => { setDocVersion((current) => current + 1) }, [docFingerprint])

  const visibleEditorState = React.useMemo(() => {
    if (!editorState) return null
    return buildVisibleEditorState(editorState, parsedDoc, revealMap, nodeMap, title, redNodeIds)
  }, [editorState, nodeMap, parsedDoc, redNodeIds, revealMap, title])

  const visibleEditorSyncKey = React.useMemo(
    () =>
      JSON.stringify({ docVersion, revealMap, redNodeIds: [...redNodeIds].sort() }),
    [docVersion, redNodeIds, revealMap],
  )

  const flushRevealActions = React.useCallback(() => {
    revealActionFrameRef.current = null
    const actions = revealActionQueueRef.current
    revealActionQueueRef.current = []
    if (actions.length === 0) return

    // Urgent update: flip-card multi-click must paint on the next frame.
    // Do not wrap in startTransition — that deprioritizes reveal under load.
    setRevealMap((current) => {
      const nextMap = actions.reduce((nextRevealMap, action) => {
        if (action.type === 'advance') {
          return advanceRevealStateForNodeClick(action.nodeId, nodeMap, nextRevealMap, revealOptions, root)
        }
        if (action.type === 'bulk') {
          const nextBulkMap = advanceBulkRevealState(
            action.nodeId,
            nodeMap,
            nextRevealMap,
            action.scope,
            revealOptions,
            root,
          )
          if (
            lockedBulkTargetNodeIdRef.current === action.nodeId &&
            !hasPendingBulkReveal(action.nodeId, nodeMap, nextBulkMap, action.scope, revealOptions, root)
          ) { lockedBulkTargetNodeIdRef.current = null }
          return nextBulkMap
        }
        return hideRevealStateBranch(action.nodeId, nodeMap, nextRevealMap, revealOptions, root)
      }, current)
      // Keep bulk lock / pending checks current before the next React commit.
      revealMapRef.current = nextMap
      return nextMap
    })
  }, [nodeMap, revealOptions, root])

  const enqueueRevealAction = React.useCallback(
    (action: RevealAction, replacePendingAdvance = true) => {
      if (
        replacePendingAdvance && pendingAdvancePolicy === 'latest-only' && action.type === 'advance'
      ) { revealActionQueueRef.current = revealActionQueueRef.current.filter((queued) => queued.type !== 'advance') }
      revealActionQueueRef.current.push(action)
      if (revealActionFrameRef.current !== null) return

      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        flushRevealActions()
        return
      }

      let frameFlushedSynchronously = false
      revealActionFrameRef.current = 0
      const frameId = window.requestAnimationFrame((time) => {
        frameFlushedSynchronously = true
        flushRevealActions()
        void time
      })
      if (!frameFlushedSynchronously) { revealActionFrameRef.current = frameId }
    },
    [flushRevealActions, pendingAdvancePolicy],
  )

  const handleNodeClick = React.useCallback((nodes: MindMapSelection[]) => {
    const nodeId = buildSelectionNodeId(nodes[0] ?? null)
    if (!nodeId) return
    // Explicit click = new intent; drop an incomplete bulk lock so the next bulk can retarget.
    clearLockedBulkTarget()
    // Due and non-due both advance/expand one step at a time (same flip ops as freestyle).
    enqueueRevealAction({ type: 'advance', nodeId })
  }, [clearLockedBulkTarget, enqueueRevealAction])

  const applyTargetRevealFrom = React.useCallback((baseMap: Record<string, RevealState>, nodes: MindMapSelection[]) => {
    const targetId = buildSelectionNodeId(nodes[0] ?? null)
    if (!targetId) return null
    const plan = planTargetRevealAdvances(root, targetId, nodeMap, baseMap, revealOptions)
    if (!plan.recognized) return null
    clearLockedBulkTarget()
    plan.advanceNodeIds.forEach((nodeId, index) => { enqueueRevealAction({ type: 'advance', nodeId }, index === 0) })
    return plan
  }, [clearLockedBulkTarget, enqueueRevealAction, nodeMap, revealOptions, root])

  const handleTargetNodeClick = React.useCallback((nodes: MindMapSelection[]) => {
    applyTargetRevealFrom(revealMapRef.current, nodes)
  }, [applyTargetRevealFrom])

  const clearPendingRevealActions = React.useCallback(() => {
    revealActionQueueRef.current = []
    if (revealActionFrameRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(revealActionFrameRef.current)
    }
    revealActionFrameRef.current = null
  }, [])

  const retractTarget = React.useCallback((nodes: MindMapSelection[]) => {
    const nodeId = buildSelectionNodeId(nodes[0] ?? null)
    if (!nodeId) return false
    clearPendingRevealActions()
    clearLockedBulkTarget()
    const next = retractRevealStateBranch(nodeId, nodeMap, revealMapRef.current, revealOptions)
    if (next === revealMapRef.current) return false
    revealMapRef.current = next
    setRevealMap(next)
    return true
  }, [clearLockedBulkTarget, clearPendingRevealActions, nodeMap, revealOptions])

  const handleNodeContextMenu = React.useCallback((nodes: MindMapSelection[]) => {
    const nodeId = buildSelectionNodeId(nodes[0] ?? null)
    if (!nodeId) return
    // Hide works on every card (including non-due / root). Formal due-scope only
    // soft-dims non-due via rateableNodeUids — it must not block flip/hide ops.
    clearLockedBulkTarget()
    enqueueRevealAction({ type: 'hide', nodeId })
  }, [clearLockedBulkTarget, enqueueRevealAction])

  const handleNodeHover = React.useCallback((nodes: MindMapSelection[]) => {
    const nodeId = buildSelectionNodeId(nodes[0] ?? null)
    hoveredNodeIdRef.current = nodeId
    // Only advance sticky on enter; mouseleave must not wipe the bulk-flip anchor.
    // Locked bulk target is NOT updated here — child enter after phase-1 must not steal.
    if (nodeId) stickyBulkTargetNodeIdRef.current = nodeId
    setHoveredNodeId(nodeId)
  }, [])

  const handleBulkReveal = React.useCallback(
    (scope: BulkRevealScope, fallbackNodeId: string | null = null): boolean => {
      const lockedId = lockedBulkTargetNodeIdRef.current
      const revealSnapshot = revealMapRef.current
      const targetId =
        lockedId && hasPendingBulkReveal(lockedId, nodeMap, revealSnapshot, scope, revealOptions, root)
          ? lockedId
          : (() => {
              if (lockedId) clearLockedBulkTarget()
              return (hoveredNodeIdRef.current ?? fallbackNodeId ?? stickyBulkTargetNodeIdRef.current)
            })()

      if (!targetId) return false
      if (!hasPendingBulkReveal(targetId, nodeMap, revealSnapshot, scope, revealOptions, root)) {
        clearLockedBulkTarget()
        return false
      }

      stickyBulkTargetNodeIdRef.current = targetId
      lockedBulkTargetNodeIdRef.current = targetId
      enqueueRevealAction({ type: 'bulk', nodeId: targetId, scope })
      return true
    },
    [clearLockedBulkTarget, enqueueRevealAction, nodeMap, revealOptions, root],
  )

  const handleBulkRevealSubtree = React.useCallback(
    (fallbackNodeId: string | null = null): boolean => { return handleBulkReveal('subtree', fallbackNodeId) },
    [handleBulkReveal],
  )

  const handleBulkRevealDirectChildren = React.useCallback(
    (fallbackNodeId: string | null = null): boolean => { return handleBulkReveal('direct-children', fallbackNodeId) },
    [handleBulkReveal],
  )

  const reset = React.useCallback(() => {
    setRevealMap(buildInitialRevealState(root, null, revealOptions))
    setRedNodeIds(new Set<string>())
    hoveredNodeIdRef.current = null
    stickyBulkTargetNodeIdRef.current = null
    lockedBulkTargetNodeIdRef.current = null
    setHoveredNodeId(null)
  }, [revealOptions, root])

  return {
    docFingerprint,
    hoveredNodeId,
    redNodeIds,
    reset,
    revealMap,
    root,
    setRedNodeIds,
    setRevealMap,
    visibleEditorState,
    visibleEditorSyncKey,
    handleNodeClick,
    handleTargetNodeClick,
    applyTargetRevealFrom,
    retractTarget,
    handleNodeContextMenu,
    handleNodeHover,
    handleBulkReveal,
    handleBulkRevealSubtree,
    handleBulkRevealDirectChildren,
  }
}
