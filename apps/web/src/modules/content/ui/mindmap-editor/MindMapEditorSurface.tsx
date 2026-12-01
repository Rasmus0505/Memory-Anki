import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import type { MindMapEditorState } from '@/shared/api/contracts'
import {
  MindMapCanvas,
  mindMapSceneChromeClassName,
  mindMapSceneChromeLabel,
} from '@/shared/ui/mindmap-canvas'
import { WidgetErrorBoundary } from '@/shared/components/widget-error-boundary'
import { collectMindMapBranchScope } from '@/modules/content/domain/mindmap-document-entity'
import {
  buildSelectionFromDoc,
  editorDocToGraph,
  normalizeEditorDocTree,
} from './documentGraphProjection'
import { dispatchGlobalFeedback } from '@/shared/feedback/globalFeedbackModel'
import {
  buildMindMapEditorSurfaceClassName,
  type MindMapEditorSurfaceHandle,
  type MindMapEditorSurfaceProps,
} from './MindMapEditorSurface.types'
import { useMindMapEditHistory } from './useMindMapEditHistory'
import { useMindMapNodeEditing } from './useMindMapNodeEditing'
import { MindMapTextStats, useMindMapTextStats } from './MindMapTextStats'
import { MindMapEditingStatsStore } from './mindMapEditingStatsStore'
import { useMindMapEditorDocActions } from './useMindMapEditorDocActions'
import { useMindMapFullscreen } from './useMindMapFullscreen'
import { useMindMapFullscreenToggles } from './hooks/useMindMapFullscreenToggles'
import { useMindMapScopeEscapeActions } from './hooks/useMindMapScopeEscapeActions'
import { buildMindMapNodeActions } from './model/mindMapNodeActions'
import { useMindMapSurfaceViewCommands } from './useMindMapSurfaceViewCommands'
import { createMindMapCapabilities } from './capabilities'
import { useMindMapGraphOptionsSignature } from './useMindMapGraphOptionsSignature'
import { detectClientSource } from '@/shared/lib/clientSource'
import {
  collectRevealMap,
  focusMindMapNodeText,
} from './mindMapEditorSurfaceDom'
import { useMindMapSelection } from './hooks/useMindMapSelection'
import { useMindMapViewMode } from './hooks/useMindMapViewMode'
import { MindMapArticleView } from './article'
import {
  createMindMapCanvasKeyDownHandler,
  type MindMapInteractionState,
} from './mindMapEditorSurfaceKeyboard'
import {
  EMPTY_MASTERY_BY_UID,
  EMPTY_SEGMENT_RANGE_DRAFT,
  EMPTY_SEGMENTS,
  EMPTY_UIDS,
} from './model/mindMapSurfaceDefaults'
export const MindMapEditorSurface = forwardRef<MindMapEditorSurfaceHandle, MindMapEditorSurfaceProps>(function MindMapEditorSurface({
  editorState,
  capabilities: providedCapabilities,
  readonly = false,
  practiceModeActive = false,
  forceExpanded = false,
  revealCollapsedNodeIds = null,
  collapseResetKey = null,
  scopeBranchUid = null,
  immersiveModeActive = false,
  englishInteractionActive = false,
  onEnglishWordClick,
  textSelectionModeActive = false,
  keyboardViewPan = false,
  presentationStrategy = detectClientSource() === 'pwa' ? 'viewport-only' : 'native-preferred',
  externalSyncKey = null,
  forceSyncKey = null,
  preserveViewOnSync = false,
  initialViewPolicy = 'preserve',
  sceneTransitionFallbackNodeId = null,
  mobileViewPolicy = 'auto',
  nodeClickViewportPolicy,
  contentChangeViewportPolicy,
  preferredZoom, onUserZoomChange,
  className,
  flushCanvas = false,
  sceneChrome = 'default',
  sceneTransitionKey = null,
  toolbarContent,
  toolbarCenterContent,
  belowToolbarSlot,
  segments = EMPTY_SEGMENTS,
  activeSegmentId = null,
  segmentColorMode = 'all',
  segmentRangeDraft = EMPTY_SEGMENT_RANGE_DRAFT,
  highlightedNodeUids = EMPTY_UIDS,
  outlinedNodeUids = EMPTY_UIDS,
  mutedNodeUids = EMPTY_UIDS,
  masteryByNodeUid = EMPTY_MASTERY_BY_UID,
  statusChipsByNodeUid,
  countBadgeByNodeUid,
  nodeProgressByNodeUid,
  onCountBadgeClick,
  onStatusChipClick,
  focusRequestNodeUid = null,
  focusRequestNonce = 0,
  initialFocusNodeUid = null,
  revealFollowNodeIds = EMPTY_UIDS,
  revealFollowNonce = 0,
  reviewFxSignal = null,
  feedbackFxSignal = null,
  buildSelectionToolbarActions,
  selectionToolbarPreferPosition = 'auto',
  frameOverlay = null,
  onEditorStateChange,
  onRequestFullScope,
  confirmDeleteNodes,
  onNodeActive,
  onNodeClick,
  onNodeContextMenu,
  onPaneDoubleClick,
  onPaneLongPress,
  onNodeHover,
  onCreateSegmentFromSelection,
  onSegmentRangeDraftChange,
  onFullscreenChange,
  onFullscreenToggle,
  delegateFullscreenToHost = false,
  onUiClearedChange,
  defaultViewMode = 'map',
  onViewModeChange,
  onReady,
}: MindMapEditorSurfaceProps, ref) {
  const frameRef = useRef<HTMLDivElement | null>(null)
  const [interaction, setInteraction] = useState<MindMapInteractionState>({ mode: 'idle' })
  const interactionRef = useRef<MindMapInteractionState>(interaction)
  // Hosts often pass inline lambdas; keep latest callbacks in refs so effects do not
  // re-fire (and nest setState) solely because the prop identity changed.
  const onNodeActiveRef = useRef(onNodeActive)
  const onReadyRef = useRef(onReady)
  const onUiClearedChangeRef = useRef(onUiClearedChange)
  // Action callbacks must not rebuild capabilities/graphData on parent re-renders.
  const onNodeClickRef = useRef(onNodeClick)
  const onNodeContextMenuRef = useRef(onNodeContextMenu)
  const onCreateSegmentFromSelectionRef = useRef(onCreateSegmentFromSelection)
  const onSegmentRangeDraftChangeRef = useRef(onSegmentRangeDraftChange)
  // Set for the synchronous span of one menu action that lands outside the
  // scoped branch. The edit layer reads it once, before the host re-projects.
  const scopeEscapeRef = useRef(false)
  onNodeActiveRef.current = onNodeActive
  onReadyRef.current = onReady
  onUiClearedChangeRef.current = onUiClearedChange
  onNodeClickRef.current = onNodeClick
  onNodeContextMenuRef.current = onNodeContextMenu
  onCreateSegmentFromSelectionRef.current = onCreateSegmentFromSelection
  onSegmentRangeDraftChangeRef.current = onSegmentRangeDraftChange
  const selectedNodeId =
    interaction.mode === 'selected'
      ? interaction.primaryId
      : interaction.mode === 'editing'
        ? interaction.nodeId
        : null
  const selectedNodeIds = useMemo(
    () =>
      interaction.mode === 'selected'
        ? interaction.nodeIds
        : interaction.mode === 'editing'
          ? [interaction.nodeId]
          : [],
    [interaction],
  )
  const editingNodeId = interaction.mode === 'editing' ? interaction.nodeId : null
  const editingDraft = interaction.mode === 'editing' ? interaction.draftText : null
  // 编辑按键只进 interactionRef（见 useMindMapNodeEditing），这里用外部 store
  // 把实时字数喂给右下角统计，避免逐键重建编辑面。
  const editingStatsStoreRef = useRef<MindMapEditingStatsStore | null>(null)
  if (!editingStatsStoreRef.current) editingStatsStoreRef.current = new MindMapEditingStatsStore()
  const editingStatsStore = editingStatsStoreRef.current
  const [uiCleared, setUiCleared] = useState(false)
  const pendingKeyboardFocusNodeIdRef = useRef<string | null>(null)
  const editorDoc = editorState.editor_doc
  const editorConfig = editorState.editor_config
  const editorLocalConfig = editorState.editor_local_config
  const editorLang = editorState.lang
  // Depend on document/config pieces, not the whole editorState object — hosts often
  // pass a fresh shell every render while editor_doc stays referentially stable.
  const normalizedEditorDoc = useMemo(
    () => normalizeEditorDocTree(editorDoc),
    [editorDoc],
  )
  const textStats = useMindMapTextStats(normalizedEditorDoc)
  const normalizedEditorState = useMemo<MindMapEditorState>(
    () => ({
      editor_doc: normalizedEditorDoc,
      editor_config: editorConfig ?? {},
      editor_local_config: editorLocalConfig ?? {},
      lang: editorLang || 'zh',
    }),
    [editorConfig, editorLang, editorLocalConfig, normalizedEditorDoc],
  )
  const revealMap = useMemo(() => collectRevealMap(normalizedEditorState), [normalizedEditorState])
  const capabilities = useMemo(
    () => providedCapabilities ?? createMindMapCapabilities({
      segments,
      activeSegmentId,
      segmentColorMode,
      segmentRangeDraft,
      highlightedNodeUids,
      outlinedNodeUids,
      mutedNodeUids,
      masteryByNodeUid,
      statusChipsByNodeUid,
      countBadgeByNodeUid,
      nodeProgressByNodeUid,
      practiceModeActive,
      revealMap: practiceModeActive ? revealMap : undefined,
      onCreateSegmentFromSelection: () => onCreateSegmentFromSelectionRef.current?.(),
      onSegmentRangeDraftChange: (payload) => onSegmentRangeDraftChangeRef.current?.(payload),
      onNodeClick: (nodes) => onNodeClickRef.current?.(nodes),
      onNodeContextMenu: (nodes) => onNodeContextMenuRef.current?.(nodes),
        }),
    [
      activeSegmentId, countBadgeByNodeUid, nodeProgressByNodeUid, highlightedNodeUids, masteryByNodeUid,
      outlinedNodeUids,
      mutedNodeUids, practiceModeActive, providedCapabilities, revealMap, segmentColorMode,
      segmentRangeDraft, segments, statusChipsByNodeUid,
    ],
  )
  const { graphOptions, graphOptionsSignature } = useMindMapGraphOptionsSignature({
    capabilities, segments, activeSegmentId, segmentColorMode, segmentRangeDraft,
    highlightedNodeUids, outlinedNodeUids, mutedNodeUids, masteryByNodeUid,
    statusChipsByNodeUid, countBadgeByNodeUid, nodeProgressByNodeUid, practiceModeActive, providedCapabilities,
  })
  const branchScope = useMemo(
    () => scopeBranchUid
      ? collectMindMapBranchScope(normalizedEditorState.editor_doc, scopeBranchUid)
      : null,
    [normalizedEditorState.editor_doc, scopeBranchUid],
  )
  const graphData = useMemo(
    () =>
      editorDocToGraph(normalizedEditorState.editor_doc, {
        ...graphOptions,
        readonly,
        scopeBranchUid,
      }),
    // graphOptions is read from the latest closure when signature changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signature tracks decoration content
    [graphOptionsSignature, normalizedEditorState.editor_doc, readonly, scopeBranchUid],
  )
  // Host remounts only on intentional document-identity changes.
  // Mode switches (build/learn, flip syncReason, preserveView flag) must not rebuild ReactFlow.
  const canvasRecoveryKey = useMemo(() => {
    if (forceSyncKey != null && String(forceSyncKey) !== '') return String(forceSyncKey)
    if (preserveViewOnSync) return ''
    return String(externalSyncKey ?? '')
  }, [externalSyncKey, forceSyncKey, preserveViewOnSync])

  useEffect(() => {
    onReadyRef.current?.()
  }, [])

  useEffect(() => {
    if (!reviewFxSignal) return
    // Visual only: the reveal cascade already sounds these (one layered pop per
    // card). Letting the relay play them too would double every flip here.
    dispatchGlobalFeedback(reviewFxSignal.type, {
      origin: 'review',
      label: reviewFxSignal.nodeUid ?? undefined,
      silentAudio: true,
    })
  }, [reviewFxSignal])

  useEffect(() => {
    if (!feedbackFxSignal) return
    dispatchGlobalFeedback(feedbackFxSignal.type, {
      origin: feedbackFxSignal.origin ?? 'system',
      label: feedbackFxSignal.nodeUid ?? feedbackFxSignal.source ?? undefined,
    })
  }, [feedbackFxSignal])

  useEffect(() => {
    onUiClearedChangeRef.current?.(uiCleared)
  }, [uiCleared])

  // 进入/退出编辑会话时把那张卡的已提交文本交给统计；键盘输入不经过 state，
  // 后续按键由 handleEditingDraftChange 逐次写入同一个 store。
  useEffect(() => {
    if (editingNodeId) editingStatsStore.publish(editingNodeId, editingDraft ?? '')
    else editingStatsStore.clear()
  }, [editingDraft, editingNodeId, editingStatsStore])

  const publishEditorDoc = useCallback(
    (nextEditorDoc: MindMapEditorState['editor_doc']) => {
      if (readonly) return
      onEditorStateChange({
        ...normalizedEditorState,
        editor_doc: nextEditorDoc,
      })
    },
    [normalizedEditorState, onEditorStateChange, readonly],
  )
  const editHistory = useMindMapEditHistory(
    normalizedEditorState.editor_doc,
    publishEditorDoc,
  )
  const {
    canUndo,
    canRedo,
    commit: commitEditorDoc,
    stage: stageEditorDoc,
    commitFrom: commitEditorDocFrom,
    undo: undoEditorDoc,
    redo: redoEditorDoc,
    getCurrentEditorDoc,
  } = editHistory

  const replaceInteraction = useCallback((next: MindMapInteractionState) => {
    interactionRef.current = next
    setInteraction(next)
  }, [])

  useEffect(() => {
    const nodeId = pendingKeyboardFocusNodeIdRef.current
    if (!nodeId) return
    const timer = window.setTimeout(() => {
      const frame = frameRef.current
      if (!frame) return
      focusMindMapNodeText(frame, nodeId)
      pendingKeyboardFocusNodeIdRef.current = null
    }, 0)
    return () => window.clearTimeout(timer)
  }, [graphData.nodes])

  const { commitEditingDraft, cancelEditing, beginEditingNode, updateEditingDraft } =
    useMindMapNodeEditing({
      interactionRef,
      replaceInteraction,
      getCurrentEditorDoc,
      commitEditorDoc,
      commitEditorDocFrom,
      stageEditorDoc,
      onNodeActive,
    })
  const handleEditingDraftChange = useCallback(
    (nodeId: string, draftText: string) => {
      updateEditingDraft(nodeId, draftText)
      editingStatsStore.publish(nodeId, draftText)
    },
    [editingStatsStore, updateEditingDraft],
  )

  const selectNode = useMindMapSelection({
    interactionRef, replaceInteraction, commitEditingDraft, getCurrentEditorDoc,
    nodes: graphData.nodes, selectedNodeId, selectedNodeIds, onNodeActive, onNodeActiveRef,
  })

  const { viewCommand, requestFocusNode, requestFitView } = useMindMapSurfaceViewCommands({
    focusRequestNodeUid,
    focusRequestNonce,
    initialFocusNodeUid,
    revealFollowNodeIds,
    revealFollowNonce,
    interactionRef,
    onNodeActiveRef,
    commitEditingDraft,
    replaceInteraction,
    getCurrentEditorDoc,
  })

  const fullscreen = useMindMapFullscreen({
    getFullscreenTarget: () => frameRef.current,
    presentationStrategy,
    onFullscreenChange,
  })
  const nativeFullscreenActive = fullscreen.active
  const enterNativeFullscreen = fullscreen.enter
  const exitNativeFullscreen = fullscreen.exit
  const toggleNativeFullscreen = fullscreen.toggleNative
  const toggleViewportFullscreen = fullscreen.toggleViewport
  const toggleCanvasFullscreen = fullscreen.toggle
  const showSystemFullscreenControl = !delegateFullscreenToHost && presentationStrategy !== 'viewport-only'

  const activateNode = useCallback(
    (nodeId: string) => {
      const selection = buildSelectionFromDoc(normalizedEditorState.editor_doc, nodeId)
      onNodeActive?.(selection)
      onNodeClick?.(selection)
    },
    [normalizedEditorState.editor_doc, onNodeActive, onNodeClick],
  )

  const contextNode = useCallback(
    (nodeId: string) => {
      const selection = buildSelectionFromDoc(normalizedEditorState.editor_doc, nodeId)
      onNodeActive?.(selection)
      onNodeContextMenu?.(selection)
    },
    [normalizedEditorState.editor_doc, onNodeActive, onNodeContextMenu],
  )

  const hoverNode = useCallback(
    (nodeId: string | null) => {
      onNodeHover?.(buildSelectionFromDoc(normalizedEditorState.editor_doc, nodeId))
    },
    [normalizedEditorState.editor_doc, onNodeHover],
  )

  const buildNodeActions = useCallback(
    (nodeId: string) => buildMindMapNodeActions({
      nodeId,
      editorDoc: normalizedEditorState.editor_doc,
      nodes: graphData.nodes,
      capabilities,
      readonly,
      practiceModeActive,
    }),
    [capabilities, graphData.nodes, normalizedEditorState.editor_doc, practiceModeActive, readonly],
  )

  const {
    viewMode, viewModeRef, switchViewMode, articleLocateTarget, mapReturnFocusNodeId,
    locateInArticle, trackArticleReadingNode,
  } = useMindMapViewMode({
    defaultViewMode, onViewModeChange, frameRef, interactionRef, commitEditingDraft, selectNode,
    selectedNodeId, focusRequestNodeUid, focusRequestNonce, initialFocusNodeUid, highlightedNodeUids,
  })

  useImperativeHandle(
    ref,
    () => ({
      setUiCleared: setUiCleared,
      toggleUiCleared: () => setUiCleared((current) => !current),
      setViewMode: (mode) => switchViewMode(mode),
      getViewMode: () => viewModeRef.current,
      focusNode: (nodeUid) => {
        if (viewModeRef.current === 'article' && nodeUid) locateInArticle(nodeUid)
        requestFocusNode(nodeUid)
      },
      fitView: requestFitView,
      enterFullscreen: enterNativeFullscreen,
      exitFullscreen: exitNativeFullscreen,
      enterNativeFullscreen,
      exitNativeFullscreen,
    }),
    [enterNativeFullscreen, exitNativeFullscreen, locateInArticle, requestFitView, requestFocusNode, switchViewMode, viewModeRef],
  )

  const canEdit = !readonly && !practiceModeActive && !capabilities.some((capability) => capability.locksEditing)
  const resolvedNodeClickViewportPolicy =
    nodeClickViewportPolicy ?? 'preserve'
  const resolvedContentChangeViewportPolicy =
    contentChangeViewportPolicy ?? 'preserve'
  // Scene identity for center-card re-anchor across edit/review/practice/rating.
  const resolvedSceneTransitionKey =
    sceneTransitionKey
    ?? `${sceneChrome}:${readonly ? 'ro' : 'rw'}:${practiceModeActive ? 'practice' : 'plain'}`
  const sceneLabel = mindMapSceneChromeLabel(sceneChrome)
  const frameClassName = [
    buildMindMapEditorSurfaceClassName(className),
    mindMapSceneChromeClassName(sceneChrome),
    nativeFullscreenActive ? 'memory-anki-mindmap-native-fullscreen' : '',
  ].filter(Boolean).join(' ')
  const {
    handleAddChild,
    handleAddChildWithoutFocus,
    handleAddSibling,
    handleInsertChildLayer,
    handleDeleteNode,
    handleDeleteNodes,
    handleDeleteNodeOnly,
    handleDeleteNodesOnly,
    handleHighlightNodes,
    handleMarkColorNodes,
    handleToggleQuestionCards,
    handleEditNode: commitEditedNodeText,
    handleRelocateNodes,
    handleExtractSelection,
    handleMoveUp,
    handleMoveDown,
    canMoveNodeUp,
    canMoveNodeDown,
  } = useMindMapEditorDocActions({
    canEdit,
    getCurrentEditorDoc,
    commitEditorDoc,
    commitEditorDocFrom,
    stageEditorDoc,
    replaceInteraction,
    onNodeActive,
    undoEditorDoc,
    confirmDeleteNodes,
    branchScope,
    canEscapeScope: Boolean(onRequestFullScope),
    isScopeEscaping: () => scopeEscapeRef.current,
  })
  const {
    addChildOutsideScope,
    addChildWithoutFocusOutsideScope,
    insertChildLayerOutsideScope,
    addSiblingOutsideScope,
    deleteNodeOutsideScope,
    deleteNodesOutsideScope,
    deleteNodeOnlyOutsideScope,
    deleteNodesOnlyOutsideScope,
    moveUpOutsideScope,
    moveDownOutsideScope,
    relocateOutsideScope,
    reorderSiblingOutsideScope,
  } = useMindMapScopeEscapeActions({
    branchScope,
    onRequestFullScope,
    scopeEscapeRef,
    handleAddChild,
    handleAddChildWithoutFocus,
    handleInsertChildLayer,
    handleAddSibling,
    handleDeleteNode,
    handleDeleteNodes,
    handleDeleteNodeOnly,
    handleDeleteNodesOnly,
    handleMoveUp,
    handleMoveDown,
    handleRelocateNodes,
  })
  const handleEditNode = useCallback(
    (nodeId: string, text: string) => {
      commitEditedNodeText(nodeId, text, interactionRef.current)
    },
    [commitEditedNodeText],
  )

  const handleCanvasKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      createMindMapCanvasKeyDownHandler({
        canEdit,
        selectedNodeId,
        selectedNodeIds,
        editingNodeId,
        graphNodes: graphData.nodes,
        undoEditorDoc,
        redoEditorDoc,
        handleAddChildWithoutFocus: addChildWithoutFocusOutsideScope,
        handleAddSibling: addSiblingOutsideScope,
        beginEditingNode,
        selectNode: (nodeId) => selectNode(nodeId),
        handleDeleteNodes: deleteNodesOutsideScope,
        pendingKeyboardFocusNodeIdRef,
      })(event)
    },
    [
      addChildWithoutFocusOutsideScope,
      addSiblingOutsideScope,
      deleteNodesOutsideScope,
      beginEditingNode,
      canEdit,
      editingNodeId,
      graphData.nodes,
      redoEditorDoc,
      selectNode,
      selectedNodeId,
      selectedNodeIds,
      undoEditorDoc,
    ],
  )
  const handleEditingNodeChange = useCallback(
    (nodeId: string | null) => {
      if (nodeId) beginEditingNode(nodeId)
      else cancelEditing()
    },
    [beginEditingNode, cancelEditing],
  )

  const { handleSystemFullscreenToggle, handleWebpageFullscreenToggle } = useMindMapFullscreenToggles({
    capabilities,
    delegateFullscreenToHost,
    onFullscreenToggle,
    toggleNativeFullscreen,
    presentationStrategy,
    toggleCanvasFullscreen,
    toggleViewportFullscreen,
  })
  const resolvedInitialFocusNodeId = mapReturnFocusNodeId ?? initialFocusNodeUid

  const canvas = (
    <WidgetErrorBoundary label="思维导图">
      <MindMapCanvas
        graphData={graphData}
        selectedNodeId={selectedNodeId} selectedNodeIds={selectedNodeIds}
        editingNodeId={editingNodeId} editingDraft={editingDraft}
        selectEditingText={interaction.mode === 'editing' && Boolean(interaction.selectAllOnStart)}
        readonly={!canEdit} practiceModeActive={practiceModeActive} forceExpanded={forceExpanded}
        revealCollapsedNodeIds={revealCollapsedNodeIds}
        collapseResetKey={collapseResetKey}
        sceneTransitionFit={initialViewPolicy === 'reset' && !mapReturnFocusNodeId}
        sceneTransitionFallbackNodeId={sceneTransitionFallbackNodeId}
        initialFocusNodeId={resolvedInitialFocusNodeId}
        englishInteractionActive={englishInteractionActive} onEnglishWordClick={onEnglishWordClick}
        textSelectionModeActive={textSelectionModeActive}
        keyboardViewPan={keyboardViewPan}
        focusMode={nativeFullscreenActive}
        presentationMode={delegateFullscreenToHost ? (immersiveModeActive ? 'viewport' : 'embedded') : fullscreen.mode}
        showSystemFullscreenControl={showSystemFullscreenControl}
        showToolbar={!uiCleared} flushChrome={flushCanvas} toolbarContent={toolbarContent} toolbarCenterContent={toolbarCenterContent}
        belowToolbarSlot={belowToolbarSlot}
        viewMode="map"
        onViewModeChange={(nextMode) => switchViewMode(nextMode)}
        mobileViewPolicy={mobileViewPolicy}
        nodeClickViewportPolicy={resolvedNodeClickViewportPolicy}
        contentChangeViewportPolicy={resolvedContentChangeViewportPolicy}
        preferredZoom={preferredZoom} onUserZoomChange={onUserZoomChange}
        sceneTransitionKey={resolvedSceneTransitionKey} viewCommand={viewCommand} recoveryKey={canvasRecoveryKey}
        onNodeSelect={selectNode} onEditingNodeChange={handleEditingNodeChange}
        onEditingDraftChange={handleEditingDraftChange} onKeyDownCapture={handleCanvasKeyDown}
        onNodeActivate={activateNode} onPaneDoubleClick={onPaneDoubleClick} onPaneLongPress={onPaneLongPress}
        onNodeContextAction={contextNode} onNodeHover={hoverNode} onCountBadgeClick={onCountBadgeClick}
        onStatusChipClick={onStatusChipClick}
        buildNodeActions={buildNodeActions} buildSelectionToolbarActions={buildSelectionToolbarActions}
        selectionToolbarPreferPosition={selectionToolbarPreferPosition}
        onAddChild={addChildOutsideScope} onInsertChildLayer={insertChildLayerOutsideScope}
        onAddSibling={addSiblingOutsideScope}
        onDelete={deleteNodeOutsideScope} onDeleteNodes={deleteNodesOutsideScope}
        onDeleteNodeOnly={deleteNodeOnlyOutsideScope} onDeleteNodesOnly={deleteNodesOnlyOutsideScope}
        onHighlightNodes={handleHighlightNodes} onMarkColorNodes={handleMarkColorNodes}
        onToggleQuestionCards={handleToggleQuestionCards} onEdit={handleEditNode}
        canUndo={canUndo} canRedo={canRedo}
        // Read-only review has no edit history; passing the handlers anyway
        // renders two permanently disabled buttons in the flip-card toolbar.
        onUndo={canEdit ? undoEditorDoc : undefined}
        onRedo={canEdit ? redoEditorDoc : undefined}
        onRelocate={relocateOutsideScope} onExtractSelection={handleExtractSelection}
        onReorderSibling={reorderSiblingOutsideScope}
        onMoveUp={moveUpOutsideScope} onMoveDown={moveDownOutsideScope}
        canMoveUp={canMoveNodeUp} canMoveDown={canMoveNodeDown}
        onToggleSystemFullscreen={handleSystemFullscreenToggle}
        onToggleWebpageFullscreen={handleWebpageFullscreenToggle}
        className="h-full min-h-0 w-full border-0 bg-transparent shadow-none"
      />
    </WidgetErrorBoundary>
  )

  const articleView = (
    <WidgetErrorBoundary label="讲义文章视图">
      <MindMapArticleView
        editorDoc={normalizedEditorState.editor_doc}
        scopeBranchUid={scopeBranchUid}
        practiceModeActive={practiceModeActive}
        revealMap={practiceModeActive ? revealMap : undefined}
        highlightedNodeUids={highlightedNodeUids}
        outlinedNodeUids={outlinedNodeUids}
        mutedNodeUids={mutedNodeUids}
        statusChipsByNodeUid={statusChipsByNodeUid}
        countBadgeByNodeUid={countBadgeByNodeUid}
        nodeProgressByNodeUid={nodeProgressByNodeUid}
        masteryByNodeUid={masteryByNodeUid}
        selectedNodeId={selectedNodeId}
        editingNodeId={editingNodeId}
        canEdit={canEdit}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={canEdit ? undoEditorDoc : undefined}
        onRedo={canEdit ? redoEditorDoc : undefined}
        englishInteractionActive={englishInteractionActive}
        onEnglishWordClick={onEnglishWordClick}
        showToolbar={!uiCleared}
        flushChrome={flushCanvas}
        toolbarContent={toolbarContent}
        toolbarCenterContent={toolbarCenterContent}
        belowToolbarSlot={belowToolbarSlot}
        focusMode={nativeFullscreenActive}
        presentationMode={delegateFullscreenToHost ? (immersiveModeActive ? 'viewport' : 'embedded') : fullscreen.mode}
        showSystemFullscreenControl={showSystemFullscreenControl}
        onToggleSystemFullscreen={handleSystemFullscreenToggle}
        onToggleWebpageFullscreen={handleWebpageFullscreenToggle}
        locateNodeUid={articleLocateTarget.uid}
        locateNonce={articleLocateTarget.nonce}
        onSelectNode={(uid) => selectNode(uid)}
        onActivateNode={activateNode}
        onBeginEditNode={beginEditingNode}
        onCommitEditNode={handleEditNode}
        onCancelEditNode={cancelEditing}
        onDraftChange={handleEditingDraftChange}
        onHighlightNode={(uid) => handleHighlightNodes([uid])}
        onCountBadgeClick={onCountBadgeClick}
        onStatusChipClick={onStatusChipClick}
        onActiveReadingNodeChange={trackArticleReadingNode}
        onSwitchToMap={(focusUid) => switchViewMode('map', focusUid)}
        className="h-full min-h-0 w-full border-0 shadow-none"
      />
    </WidgetErrorBoundary>
  )

  return (
    <div
      ref={frameRef}
      className={frameClassName}
      data-fullscreen={nativeFullscreenActive ? 'true' : 'false'}
      data-presentation-mode={fullscreen.mode}
      data-scene-chrome={sceneChrome}
      data-view-mode={viewMode}
      data-mindmap-view-host="true"
      data-testid="mindmap-frame-native"
    >
      {sceneLabel && viewMode === 'map' ? (
        <span className="memory-anki-mindmap-scene-label" data-testid="mindmap-scene-label">
          {sceneLabel}
        </span>
      ) : null}
      <div className="h-full w-full">{viewMode === 'article' ? articleView : canvas}</div>
      {uiCleared || viewMode === 'article' ? null : (
        <MindMapTextStats stats={textStats} editingStore={editingStatsStore} />
      )}
      {frameOverlay}
    </div>
  )
})
MindMapEditorSurface.displayName = 'MindMapEditorSurface'
export type { MindMapEditorSurfaceHandle, MindMapEditorSurfaceProps } from './MindMapEditorSurface.types'
