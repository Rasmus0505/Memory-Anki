import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type PalaceReviewUnitChangeHighlight } from '@/modules/memory/ui/review/components/PalaceReviewUnitsPanel'
import { triggerHaptic } from '@/shared/feedback/haptics'
import { ReviewLevelBar } from '@/modules/memory/ui/review/components/ReviewLevelBar'
import { useRevealSession, type FreestyleFlipMode, type RevealState } from '@/modules/memory/public'
import { useFlipCardRevealSettings } from '@/modules/settings/public'
import { FreestyleUnitReviewFlipDialogs, FreestyleUnitReviewStatusBanner } from './FreestyleUnitReviewFlipCanvas'
import { buildReviewToolbarExtensions, useFreestyleUnitReviewNodeQuiz } from './freestyleUnitReviewFlipToolbar'
import { useFreestyleTextToMindMap } from './useFreestyleTextToMindMap'
import type { FreestyleReviewUnitCard, MindMapEditorState } from '@/shared/api/contracts'
import type { MindMapSelection } from '@/modules/content/public'
import { unitFlipTargetUids } from '@/modules/memory/ui/freestyle/model/unitFlipProgress'
import { useFreestyleFlipCardShortcuts } from './useFreestyleFlipCardShortcuts'
import {
  buildEditorParentMap,
  buildSplitMarkStatusChips,
  collectPermanentMarkUids,
  collectRootUid,
  togglePermanentMarkInDoc,
  type EditorDoc,
} from '@/shared/lib/mindmap-split-marks/splitMarks'
import { computeRevealCollapsedNodeIdsFromParentMap } from '@/shared/ui/mindmap-canvas/mindMapCollapse'
import { FlipCardMindMapPanel } from './freestyleBranchCardSupport'
import { useFreestyleUnitReviewPersistence } from './useFreestyleUnitReviewPersistence'

type FlipUnit = Pick<FreestyleReviewUnitCard, 'unit_id' | 'palace_id' | 'palace_title' | 'anchor_uid' | 'node_uids'> & {
  stage_index?: number
  interval_days?: number
  due_date?: string | null
  due?: boolean
}

export function FreestyleUnitReviewFlipPanel({
  unit,
  editorState,
  freestyleFlipMode = 'free',
  onFreestyleFlipModeChange,
  preferredZoom,
  onUserZoomChange,
  onUnitsReconciled,
}: {
  unit: FlipUnit
  editorState: MindMapEditorState
  freestyleFlipMode?: FreestyleFlipMode
  onFreestyleFlipModeChange?: (value: FreestyleFlipMode) => void
  preferredZoom?: number
  onUserZoomChange?: (zoom: number) => void
  onUnitsReconciled: () => void | Promise<void>
}) {
  const palaceId = unit.palace_id
  const palaceTitle = unit.palace_title || `宫殿 ${palaceId}`
  const flipCardRevealSettings = useFlipCardRevealSettings()
  const [displayMode, setDisplayMode] = useState<'review' | 'edit'>('review')
  const [editEditorState, setEditEditorState] = useState<MindMapEditorState>(editorState)
  const editEditorStateRef = useRef(editorState)
  const displayModeRef = useRef<'review' | 'edit'>('review')
  const isEditMode = displayMode === 'edit'
  const [fullPalaceEdit, setFullPalaceEdit] = useState(false)
  const scopedEdit = isEditMode && flipCardRevealSettings.settings.editScope !== 'palace' && !fullPalaceEdit
  useEffect(() => { setFullPalaceEdit(false) }, [isEditMode, unit.anchor_uid, flipCardRevealSettings.settings.editScope])
  editEditorStateRef.current = editEditorState
  displayModeRef.current = displayMode

  const flipTargetUids = useMemo(
    () => unitFlipTargetUids(unit.node_uids, unit.anchor_uid),
    [unit.anchor_uid, unit.node_uids],
  )
  const allowedRevealNodeIds = useMemo(() => {
    if (freestyleFlipMode !== 'focused') return undefined
    const parentByUid = buildEditorParentMap(editorState.editor_doc as EditorDoc)
    const allowed = new Set<string>()
    const seeds = new Set(flipTargetUids)
    for (const seed of seeds) {
      let current: string | null = String(seed)
      while (current) {
        if (allowed.has(current)) break
        allowed.add(current)
        current = parentByUid.get(current) ?? null
      }
    }
    return [...allowed]
  }, [editorState.editor_doc, flipTargetUids, freestyleFlipMode])
  const reveal = useRevealSession({
    title: palaceTitle,
    editorState: editEditorState,
    revealConfig: flipCardRevealSettings.settings,
    pendingAdvancePolicy: 'latest-only',
    allowedNodeIds: allowedRevealNodeIds,
  })
  const editRevealCollapsedNodeIds = useMemo(() => {
    if (!isEditMode) return null
    const doc = editEditorState.editor_doc as EditorDoc
    const parentByUid = buildEditorParentMap(doc)
    if (parentByUid.size === 0) return null
    return computeRevealCollapsedNodeIdsFromParentMap(parentByUid, reveal.revealMap, { rootId: collectRootUid(doc) })
  }, [editEditorState, isEditMode, reveal.revealMap])

  const revealedCount = Object.values(reveal.revealMap).filter((state) => state === 'revealed').length
  const revealBaselineRef = useRef(revealedCount)

  useEffect(() => {
    if (revealedCount > revealBaselineRef.current) triggerHaptic('tap')
    revealBaselineRef.current = revealedCount
  }, [revealedCount])

  const [modeSyncVersion, setModeSyncVersion] = useState(0)
  const [permanentMarkMode, setPermanentMarkMode] = useState(false)
  const [quietStatus, setQuietStatus] = useState<string | null>(null)
  const quietStatusTimerRef = useRef<number | null>(null)
  const [reviewUnitsPanelOpen, setReviewUnitsPanelOpen] = useState(false)
  const [lastUndoToken, setLastUndoToken] = useState<string | null>(null)
  const [recentUnitChanges, setRecentUnitChanges] = useState<PalaceReviewUnitChangeHighlight[]>([])
  const editBaselineRef = useRef(editorState)
  const editRevealSnapshotRef = useRef<Record<string, RevealState> | null>(null)
  const revealApiRef = useRef(reveal)
  revealApiRef.current = reveal
  const revealFollow = useFreestyleFlipCardShortcuts({
    isEditMode,
    palaceTitle: unit.palace_title || '',
    anchorUid: unit.anchor_uid || '',
    revealApiRef,
    followEnabled: flipCardRevealSettings.settings.enterRevealFollow !== false,
  })

  // While reviewing, external/session replacement wins. During edit, the local
  // document stays authoritative until the card leaves the editing session.
  useEffect(() => {
    if (displayModeRef.current !== 'review') return
    if (editEditorStateRef.current === editorState) return
    setEditEditorState(editorState)
    editBaselineRef.current = editorState
    editEditorStateRef.current = editorState
  }, [editorState])

  // Session reload (stale rebuild) refreshes the edit baseline only while learning.
  useEffect(() => {
    if (isEditMode) return
    setEditEditorState(editorState)
    editBaselineRef.current = editorState
  }, [editorState, isEditMode])

  const showQuietStatus = useCallback((message: string) => {
    if (quietStatusTimerRef.current != null) { window.clearTimeout(quietStatusTimerRef.current) }
    setQuietStatus(message)
    quietStatusTimerRef.current = window.setTimeout(() => {
      quietStatusTimerRef.current = null
      setQuietStatus(null)
    }, 2_400)
  }, [])

  useEffect(() => {
    return () => {
      if (quietStatusTimerRef.current != null) { window.clearTimeout(quietStatusTimerRef.current) }
    }
  }, [])

  const notifyUnitReconcile = useCallback((
    unitReconcile: import('@/shared/api/contracts').PalaceUnitReconcileResult | null | undefined,
    refreshQueue = false,
  ): void | Promise<void> => {
    if (unitReconcile?.changed || refreshQueue) {
      const token = unitReconcile?.undo_token ?? unitReconcile?.schedule_batch_id ?? null
      if (token) setLastUndoToken(token)
      if (Array.isArray(unitReconcile?.changes) && unitReconcile.changes.length > 0) {
        setRecentUnitChanges(
          unitReconcile.changes.flatMap((item) => {
            const row = item as PalaceReviewUnitChangeHighlight & { unit_id?: string }
            if (!row.unit_id) return []
            return [{
              unit_id: row.unit_id,
              action: row.action || 'update',
              before: row.before ?? null,
              after: row.after ?? null,
            }]
          }),
        )
      }
      showQuietStatus('复习进度已更新')
      return onUnitsReconciled()
    }
  }, [onUnitsReconciled, showQuietStatus])

  const handlePersistReconcile = useCallback((
    result: import('./freestyleBranchCardSupport').PersistPalaceEditorResult,
    refreshQueue = false,
  ) => notifyUnitReconcile(result.unitReconcile, refreshQueue), [notifyUnitReconcile])

  const {
    savingEdit, saveState, persistGenerationRef, editedSinceReconcileRef,
    persistEdit, reconcileReturn, retrySave, lastSavedFingerprintRef,
  } = useFreestyleUnitReviewPersistence({
    palaceId,
    editorState,
    editEditorStateRef,
    displayModeRef,
    onReconcile: handlePersistReconcile,
  })

  const restoreRevealSnapshot = useCallback((map: Record<string, RevealState> | null) => {
    if (!map) return
    revealApiRef.current.setRevealMap(map)
  }, [])

  const handleToggleMode = useCallback(() => {
    const currentReveal = revealApiRef.current.revealMap
    if (!isEditMode) {
      editRevealSnapshotRef.current = { ...currentReveal }
      setEditEditorState(editBaselineRef.current)
      setPermanentMarkMode(false)
      setDisplayMode('edit')
      setModeSyncVersion((value) => value + 1)
      return
    }
    restoreRevealSnapshot(editRevealSnapshotRef.current)
    setPermanentMarkMode(false)

    // Local-first return: adopt the latest committed document before any HTTP work.
    const localState = {
      ...editEditorStateRef.current,
      editor_fingerprint: lastSavedFingerprintRef.current || editEditorStateRef.current.editor_fingerprint || '',
    }
    editBaselineRef.current = localState
    displayModeRef.current = 'review'
    setDisplayMode('review')
    setModeSyncVersion((value) => value + 1)
    reconcileReturn()
  }, [isEditMode, reconcileReturn, restoreRevealSnapshot, lastSavedFingerprintRef])

  const handleEditorStateChange = useCallback((nextState: MindMapEditorState) => {
    persistGenerationRef.current += 1
    setEditEditorState(nextState)
    editBaselineRef.current = nextState
    editEditorStateRef.current = nextState
    editedSinceReconcileRef.current = true
    void persistEdit(nextState)
  }, [editedSinceReconcileRef, persistEdit, persistGenerationRef])

  /**
   * Permanent-mark toggles update locally and save immediately as plain document
   * writes. Schedule reconcile waits until the card leaves this editing session.
   */
  const handlePermanentMarkClick = useCallback((nodes: MindMapSelection[]) => {
    const uid = nodes[0]?.uid
    if (!uid) return
    const doc = editEditorStateRef.current.editor_doc as EditorDoc
    const result = togglePermanentMarkInDoc(doc, String(uid))
    if (result.doc === doc) return
    handleEditorStateChange({ ...editEditorStateRef.current, editor_doc: result.doc })
    // Per-node feedback: the chip on the node already shows the mark; a toast per
    // toggle turned a marking pass into a stream of interruptions.
    showQuietStatus(result.marked ? '已标记' : '已取消标记')
  }, [handleEditorStateChange, showQuietStatus])

  const handleTogglePermanentMarkMode = useCallback(() => {
    setPermanentMarkMode((current) => {
      const next = !current
      showQuietStatus(next ? '永久标记：点击节点标记 / 取消' : '已退出永久标记')
      return next
    })
  }, [showQuietStatus])

  const permanentMarkChips = useMemo(() => {
    const doc = editEditorState.editor_doc as EditorDoc
    const marked = collectPermanentMarkUids(doc)
    const parentMap = buildEditorParentMap(doc)
    const rootUid = collectRootUid(doc)
    return buildSplitMarkStatusChips(marked, parentMap, rootUid)
  }, [editEditorState])

  const permanentMarkHighlights = useMemo(() => Object.keys(permanentMarkChips), [permanentMarkChips])

  const {
    quizNodeBindings,
    nodeQuizOpen,
    setNodeQuizOpen,
    nodeQuizNodeUid,
    nodeQuizQuestionIds,
    handleOpenNodeQuiz,
    handleQuestionDeleted,
  } = useFreestyleUnitReviewNodeQuiz({
    palaceId,
    editorDoc: (isEditMode ? editEditorState : editorState).editor_doc,
  })
  const textToMindMap = useFreestyleTextToMindMap({
    palaceId, palaceTitle, isEditMode,
    editorState, editEditorState, handleToggleMode, setReviewUnitsPanelOpen,
    revealApiRef,
    displayModeRef, editRevealSnapshotRef, setPermanentMarkMode, setDisplayMode,
    setModeSyncVersion, handleEditorStateChange,
  })

  return (
    <>
      <span hidden data-recorder-current="true" data-recorder-context="review" data-recorder-count={flipTargetUids.length} />
      <FreestyleUnitReviewStatusBanner saveState={saveState} onRetry={retrySave} quietStatus={quietStatus ?? ''} />

      <FlipCardMindMapPanel
        viewMemoryScope={`palace:${palaceId}`}
        fullscreen={false}
        displayMode={displayMode}
        keyboardViewPan
        sessionKind="review"
        chromeDensity="compact"
        hidePresentationOverflowActions
        hostFullscreenControl
        modeSyncVersion={modeSyncVersion}
        onToggleFullscreen={() => undefined}
        visibleEditorState={ isEditMode ? editEditorState : (reveal.visibleEditorState ?? editorState) }
        editableEditorState={editEditorState}
        visibleEditorSyncKey={
          isEditMode
            ? `freestyle-edit:${palaceId}:${modeSyncVersion}`
            : reveal.visibleEditorSyncKey
        }
        unitScopeEditorState={editorState}
        activeUnitNodeUids={flipTargetUids}
        scopeBranchUid={scopedEdit ? (unit.anchor_uid || null) : null}
        // The escape widens to the whole palace, so keep it unfolded: the card
        // the learner just created or removed must be on screen.
        forceExpanded={isEditMode && (flipCardRevealSettings.settings.editScope !== 'palace' || fullPalaceEdit)}
        onRequestFullScope={isEditMode ? () => {
          if (!fullPalaceEdit) showQuietStatus('已展开整座宫殿')
          setFullPalaceEdit(true)
        } : undefined}
        revealCollapsedNodeIds={editRevealCollapsedNodeIds}
        countBadgeByNodeUid={quizNodeBindings.countBadgeByNodeUid}
        nodeProgressByNodeUid={quizNodeBindings.nodeProgressByNodeUid}
        onCountBadgeClick={handleOpenNodeQuiz}
        onEditorStateChange={isEditMode ? handleEditorStateChange : undefined}
        onNodeClick={isEditMode ? () => undefined : reveal.handleNodeClick}
        onNodeContextMenu={ isEditMode ? () => undefined : reveal.handleNodeContextMenu }
        onEditNodeClick={ permanentMarkMode ? handlePermanentMarkClick : undefined }
        onEditNodeContextMenu={ permanentMarkMode ? handlePermanentMarkClick : undefined }
        statusChipsByNodeUid={
          isEditMode && (permanentMarkMode || permanentMarkHighlights.length > 0) ? permanentMarkChips : undefined
        }
        highlightedNodeUids={ isEditMode && permanentMarkHighlights.length > 0 ? permanentMarkHighlights : undefined }
        toolbarExtensions={buildReviewToolbarExtensions({
          moreActions: textToMindMap.moreActions, isEditMode, permanentMarkMode,
          markedCount: permanentMarkHighlights.length, savingEdit,
          onTogglePermanentMarkMode: handleTogglePermanentMarkMode,
        })}
        textActionLabel="文字"
        revealSettings={flipCardRevealSettings}
        freestyleFlipMode={onFreestyleFlipModeChange
          ? { value: freestyleFlipMode, onChange: onFreestyleFlipModeChange }
          : undefined}
        preferredZoom={preferredZoom}
        onUserZoomChange={onUserZoomChange}
        toolbarCenterContent={
          <ReviewLevelBar
            unitId={unit.unit_id}
            stageIndex={unit.stage_index ?? 0}
            intervalDays={unit.interval_days ?? 0}
            dueDate={unit.due_date ?? null}
            due={unit.due ?? false}
            adjustable
            onScheduleAdjusted={() => void onUnitsReconciled()}
          />
        }
        onNodeActive={textToMindMap.onNodeActive}
        onNodeHover={isEditMode ? undefined : reveal.handleNodeHover}
        revealFollowNodeIds={revealFollow.nodeIds}
        revealFollowNonce={revealFollow.nonce}
        onPaneDoubleClick={handleToggleMode}
        preserveViewOnSync
        initialViewPolicy="preserve"
        sceneTransitionFallbackNodeId={unit.anchor_uid || null}
        className="min-h-0 flex-1"
        surfaceClassName="h-full min-h-0 freestyle-review-map-surface"
      />
      <FreestyleUnitReviewFlipDialogs
        nodeQuizOpen={nodeQuizOpen}
        setNodeQuizOpen={setNodeQuizOpen}
        palaceId={palaceId}
        nodeQuizNodeUid={nodeQuizNodeUid}
        nodeQuizQuestionIds={nodeQuizQuestionIds}
        questionStates={quizNodeBindings.questionStates}
        updateQuestionState={quizNodeBindings.updateQuestionState}
        markQuestionCompleted={quizNodeBindings.markQuestionCompleted}
        onQuestionDeleted={handleQuestionDeleted}
        reviewUnitsPanelOpen={reviewUnitsPanelOpen}
        setReviewUnitsPanelOpen={setReviewUnitsPanelOpen}
        lastUndoToken={lastUndoToken}
        recentUnitChanges={recentUnitChanges}
        onUnitsReconciled={onUnitsReconciled}
      />
      {textToMindMap.drawer}
    </>
  )
}
