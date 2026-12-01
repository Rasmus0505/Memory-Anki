import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, CornerUpLeft, Eye, Network } from 'lucide-react'
import {
  MindMapEditorSurface,
  type MindMapEditorSurfaceHandle,
  type MindMapEditorSurfaceProps,
  type MindMapPageToolbarProps,
  type MindMapSelection,
} from '@/modules/content/public'
import type { MindMapEditorState } from '@/shared/api/contracts'
import { DEFAULT_FLIP_CARD_REVEAL_CONFIG, type FlipCardRevealConfig } from '@/shared/preferences/flipCardRevealConfig'
import type { MindMapReviewFxPayload } from '@/modules/content/public'
import { FlipCardRevealSettingsDialog } from '@/modules/settings/public'
import { cn } from '@/shared/lib/utils'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { detectClientSource } from '@/shared/lib/clientSource'
import { resolveMindMapSceneChrome } from '@/shared/ui/mindmap-canvas'
import { stripMindMapHtml } from '@/shared/lib/mindmapRichText'
import { buildFlipCardToolbar } from './buildFlipCardToolbar'
import {
  buildGuidedMindMapModel,
  getGuidedPath,
  toGuidedSelection,
} from './flipCardGuidedModel'
import { useMindMapEnglishMode } from './useMindMapEnglishMode'

type FlipCardToolbarExtensions = Pick<
  MindMapPageToolbarProps,
  | 'embedded'
  | 'taskControl'
  | 'searchControl'
  | 'focusAction'
  | 'fitAction'
  | 'moreActions'
  | 'segmentControl'
  | 'importMindMapAction'
  | 'importTextAction'
  | 'englishAction'
  | 'textAction'
  | 'permanentMarkAction'
  | 'quizAction'
>

type FlipCardSurfaceExtensions = Pick<
  MindMapEditorSurfaceProps,
  | 'keyboardViewPan'
  | 'segments'
  | 'activeSegmentId'
  | 'segmentColorMode'
  | 'segmentRangeDraft'
  | 'highlightedNodeUids'
  | 'outlinedNodeUids'
  | 'statusChipsByNodeUid'
  | 'mutedNodeUids'
  | 'masteryByNodeUid'
  | 'countBadgeByNodeUid'
  | 'nodeProgressByNodeUid'
  | 'onCountBadgeClick'
  | 'onStatusChipClick'
  | 'confirmDeleteNodes'
  | 'focusRequestNodeUid'
  | 'focusRequestNonce'
  | 'onRequestFullScope'
  | 'revealFollowNodeIds'
  | 'revealFollowNonce'
  | 'feedbackFxSignal'
  | 'presentationStrategy'
  | 'mobileViewPolicy'
  | 'preferredZoom'
  | 'onUserZoomChange'
  | 'onSegmentSelect'
  | 'onCreateSegmentFromSelection'
  | 'onSegmentRangeDraftChange'
  | 'onSegmentRangeModeToggle'
  | 'onSegmentRangeConfirm'
>

export interface FlipCardMindMapPanelProps extends FlipCardSurfaceExtensions {
  fullscreen: boolean
  displayMode?: 'review' | 'edit'
  /** Host persistence conflict locks editing without changing the current view. */
  editorReadonly?: boolean
  sessionKind?: 'review' | 'practice'
  modeSyncVersion?: number
  viewMemoryScope?: string | null
  className?: string
  surfaceClassName?: string
  toolbarExtensions?: FlipCardToolbarExtensions
  revealSettings?: {
    settings: FlipCardRevealConfig
    updateSettings: (next: FlipCardRevealConfig) => void
  }
  /** Freestyle-only mode selector; formal palace review leaves this unset. */
  freestyleFlipMode?: {
    value: 'free' | 'focused'
    onChange: (value: 'free' | 'focused') => void
  }
  /** Delegate canvas fullscreen buttons to the enclosing freestyle page. */
  hostFullscreenControl?: boolean
  /** Host chrome after canvas tools (e.g. palace ladder progress). */
  toolbarCenterContent?: ReactNode
  /**
   * Host row rendered between the map toolbar and the canvas. Freestyle puts the
   * unit title here so the toolbar, not the title, owns the sheet's top edge.
   */
  belowToolbarSlot?: ReactNode
  /** When true, hide 网页内全屏 / 系统全屏 / 清屏 from the overflow menu only (features stay available). */
  hidePresentationOverflowActions?: boolean
  /**
   * compact: freestyle/PWA — denser mobile guided rail so the map keeps height.
   */
  chromeDensity?: 'default' | 'compact'
  onToggleFullscreen: (active?: boolean) => void
  onToggleMode?: () => void
  /** Defaults: enter edit "编辑", leave edit "复习". Freestyle uses "返回随心". */
  modeToggleLabels?: {
    enterEdit?: string
    leaveEdit?: string
  }
  /** Freestyle shortens the text toggle to 文字. Other hosts leave this unset. */
  textActionLabel?: string
  visibleEditorState: MindMapEditorState
  editableEditorState?: MindMapEditorState | null
  visibleEditorSyncKey?: string | number | null
  /** Shared host identity across build/learn so ReactFlow/fullscreen are not rebuilt on mode switch. */
  hostForceSyncKey?: string | number | null
  hostExternalSyncKey?: string | number | null
  preserveViewOnSync?: boolean
  initialViewPolicy?: 'preserve' | 'reset'
  /** Re-center this card if the previous viewport-center node is gone after a mode switch. */
  sceneTransitionFallbackNodeId?: string | null
  forceSyncIntent?: 'soft' | 'replace'
  /** Full palace state used to resolve hidden review-card ancestors. */
  unitScopeEditorState?: MindMapEditorState | null
  reviewFxSignal?: MindMapReviewFxPayload | null
  onEditorStateChange?: (nextState: MindMapEditorState) => void
  onNodeClick: (nodes: MindMapSelection[]) => void
  onNodeContextMenu: (nodes: MindMapSelection[]) => void
  onEditNodeClick?: (nodes: MindMapSelection[]) => void
  onEditNodeContextMenu?: (nodes: MindMapSelection[]) => void
  onNodeActive?: (nodes: MindMapSelection[]) => void
  onNodeHover?: (nodes: MindMapSelection[]) => void
  onPaneDoubleClick?: () => void
  onPaneLongPress?: () => void
  onNativeFullscreenChange?: (active: boolean) => void
  onUiClearedChange?: (active: boolean) => void
  /**
   * Current permanent-mark unit membership. Nodes outside the unit are dimmed,
   * while ancestors remain visible as path context.
   */
  activeUnitNodeUids?: string[] | null
  /** Freestyle inline edit: keep palace-root → unit spine + subtree. */
  scopeBranchUid?: string | null
  /** Freestyle inline edit: do not auto-collapse the scoped branch. */
  forceExpanded?: boolean
  /**
   * Edit-mode fold seed from flip progress. Applied only when entering edit,
   * and it wins over `forceExpanded` for that entry. Later card edits keep
   * the canvas folds; they do not re-apply this set.
   */
  revealCollapsedNodeIds?: ReadonlySet<string> | null
  /** Changing this forgets manual folds and re-seeds the default expansion. */
  collapseResetKey?: string | number | null
}

export const FlipCardMindMapPanel = forwardRef<MindMapEditorSurfaceHandle, FlipCardMindMapPanelProps>(function FlipCardMindMapPanel({
  fullscreen,
  displayMode = 'review',
  editorReadonly = false,
  sessionKind = 'practice',
  modeSyncVersion = 0,
  viewMemoryScope = null,
  className,
  surfaceClassName,
  toolbarExtensions,
  revealSettings: revealSettingsControl,
  freestyleFlipMode,
  hostFullscreenControl = false,
  toolbarCenterContent,
  belowToolbarSlot,
  hidePresentationOverflowActions = false,
  chromeDensity = 'default',
  onToggleFullscreen,
  onToggleMode,
  modeToggleLabels,
  textActionLabel,
  visibleEditorState,
  editableEditorState = null,
  visibleEditorSyncKey = null,
  hostForceSyncKey = null,
  hostExternalSyncKey = null,
  preserveViewOnSync,
  initialViewPolicy,
  sceneTransitionFallbackNodeId = null,
  forceSyncIntent,
  unitScopeEditorState = null,
  reviewFxSignal = null,
  onEditorStateChange,
  onNodeClick,
  onNodeContextMenu,
  onEditNodeClick,
  onEditNodeContextMenu,
  onNodeActive,
  onNodeHover,
  onPaneDoubleClick,
  onPaneLongPress,
  onNativeFullscreenChange,
  onUiClearedChange,
  masteryByNodeUid,
  countBadgeByNodeUid,
  nodeProgressByNodeUid,
  onCountBadgeClick,
  onStatusChipClick,
  confirmDeleteNodes,
  focusRequestNodeUid,
  focusRequestNonce,
  onRequestFullScope,
  revealFollowNodeIds,
  revealFollowNonce,
  feedbackFxSignal,
  presentationStrategy,
  mobileViewPolicy,
  preferredZoom,
  onUserZoomChange,
  onSegmentSelect,
  onCreateSegmentFromSelection,
  onSegmentRangeDraftChange,
  onSegmentRangeModeToggle,
  onSegmentRangeConfirm,
  activeUnitNodeUids = null,
  segments,
  activeSegmentId,
  segmentColorMode,
  segmentRangeDraft,
  highlightedNodeUids,
  outlinedNodeUids: outlinedNodeUidsProp,
  statusChipsByNodeUid: hostStatusChipsByNodeUid,
  mutedNodeUids: mutedNodeUidsProp,
  scopeBranchUid = null,
  forceExpanded = false,
  revealCollapsedNodeIds = null,
  collapseResetKey = null,
  keyboardViewPan = false,
}: FlipCardMindMapPanelProps, forwardedRef) {
  const resolvedPresentationStrategy = presentationStrategy
    ?? (detectClientSource() === 'pwa' ? 'viewport-only' : 'native-preferred')
  const frameRef = useRef<MindMapEditorSurfaceHandle | null>(null)
  const onNativeFullscreenChangeRef = useRef(onNativeFullscreenChange)
  const onUiClearedChangePropRef = useRef(onUiClearedChange)
  onNativeFullscreenChangeRef.current = onNativeFullscreenChange
  onUiClearedChangePropRef.current = onUiClearedChange
  const [nativeFullscreenActive, setNativeFullscreenActive] = useState(false)
  const [uiCleared, setUiCleared] = useState(false)
  const [hostReadyTimedOut, setHostReadyTimedOut] = useState(false)
  const [activeGuidedUid, setActiveGuidedUid] = useState<string | null>(null)
  const isEditMode = displayMode === 'edit'
  const [revealSettingsOpen, setRevealSettingsOpen] = useState(false)
  const {
    englishModeActive,
    handleToggleEnglishMode,
    handleEnglishWordClick,
    readingContentRef,
    handleReadingContentPointerDown,
    englishChrome,
    aiRunConfigDialog,
  } = useMindMapEnglishMode()
  const sceneChrome = resolveMindMapSceneChrome({
    mode: isEditMode ? 'edit' : sessionKind === 'review' ? 'review' : 'practice',
    ratingMode: false,
  })

  const resolvedToolbarExtensions = useMemo(() => {
    if ((!revealSettingsControl && !freestyleFlipMode) || isEditMode) return toolbarExtensions
    return {
      ...toolbarExtensions,
      moreActions: [
        ...(toolbarExtensions?.moreActions ?? []),
        {
          label: '翻卡设置',
          onClick: () => setRevealSettingsOpen(true),
          separatorBefore: true,
          opensOverlay: true,
        },
      ],
    }
  }, [freestyleFlipMode, isEditMode, revealSettingsControl, toolbarExtensions])

  useImperativeHandle(forwardedRef, () => ({
    setUiCleared: (nextValue) => frameRef.current?.setUiCleared(nextValue),
    toggleUiCleared: () => frameRef.current?.toggleUiCleared(),
    setViewMode: (mode) => frameRef.current?.setViewMode(mode),
    getViewMode: () => frameRef.current?.getViewMode() ?? 'map',
    focusNode: (nodeUid) => frameRef.current?.focusNode(nodeUid),
    fitView: () => frameRef.current?.fitView(),
    enterFullscreen: () => frameRef.current?.enterFullscreen() ?? Promise.resolve(),
    exitFullscreen: () => frameRef.current?.exitFullscreen() ?? Promise.resolve(),
    enterNativeFullscreen: () => frameRef.current?.enterNativeFullscreen() ?? Promise.resolve(),
    exitNativeFullscreen: () => frameRef.current?.exitNativeFullscreen() ?? Promise.resolve(),
  }), [])

  const [textModeActive, setTextModeActive] = useState(false)
  const frameEditorState = isEditMode && editableEditorState
    ? editableEditorState
    : visibleEditorState
  // Prefer a host-stable key so review/edit/learn toggles do not remount the canvas provider.
  // modeSyncVersion only bumps soft content identity — never force a ReactFlow recovery remount.
  const frameForceSyncKey = hostForceSyncKey ?? undefined
  const frameExternalSyncKey = isEditMode
    ? (hostExternalSyncKey ?? (modeSyncVersion > 0 ? `mode-sync:${modeSyncVersion}` : null))
    : (visibleEditorSyncKey ?? hostExternalSyncKey ?? (modeSyncVersion > 0 ? `mode-sync:${modeSyncVersion}` : null))
  // Mode switches re-layout the tree; keep camera continuity and re-anchor the center card.
  const framePreserveViewOnSync = preserveViewOnSync ?? true
  const frameInitialViewPolicy = initialViewPolicy ?? 'preserve'
  const frameForceSyncIntent = forceSyncIntent ?? 'soft'
  const frameSceneTransitionKey = `${sceneChrome}:${isEditMode ? 'edit' : 'review'}:${sessionKind}`
  const guidedModel = useMemo(() => buildGuidedMindMapModel(frameEditorState), [frameEditorState])
  const unitScopeModel = useMemo(
    () => buildGuidedMindMapModel(unitScopeEditorState ?? frameEditorState),
    [frameEditorState, unitScopeEditorState],
  )
  const guidedCurrentUid =
    activeGuidedUid && guidedModel.byUid.has(activeGuidedUid)
      ? activeGuidedUid
      : guidedModel.rootUid
  const guidedCurrentIndex = guidedCurrentUid
    ? guidedModel.nodes.findIndex((node) => node.uid === guidedCurrentUid)
    : -1
  const guidedCurrentNode = guidedCurrentUid
    ? guidedModel.byUid.get(guidedCurrentUid) ?? null
    : null
  const guidedParentNode = guidedCurrentNode?.parentUid
    ? guidedModel.byUid.get(guidedCurrentNode.parentUid) ?? null
    : null
  const guidedNextNode =
    guidedCurrentIndex >= 0
      ? guidedModel.nodes[guidedCurrentIndex + 1] ?? null
      : guidedModel.nodes[0] ?? null
  const guidedPath = useMemo(
    () => getGuidedPath(guidedModel.byUid, guidedCurrentUid),
    [guidedCurrentUid, guidedModel.byUid],
  )

  const selectGuidedNode = useCallback((nodeUid: string | null, options?: { syncCanvas?: boolean }) => {
    if (!nodeUid) return
    setActiveGuidedUid(nodeUid)
    if (options?.syncCanvas) frameRef.current?.focusNode?.(nodeUid)
    const node = guidedModel.byUid.get(nodeUid)
    if (node) onNodeActive?.([toGuidedSelection(node)])
  }, [guidedModel.byUid, onNodeActive])

  const activeUnitUidSet = useMemo(() => {
    if (!activeUnitNodeUids || activeUnitNodeUids.length === 0) return null
    return new Set(activeUnitNodeUids.filter(Boolean))
  }, [activeUnitNodeUids])

  const unitScopeContextUids = useMemo(() => {
    if (isEditMode || !activeUnitUidSet) return new Set<string>()
    const keepFullOpacity = new Set<string>()
    for (const uid of activeUnitUidSet) {
      let current = unitScopeModel.byUid.get(uid)
      if (!current) continue
      keepFullOpacity.add(current.uid)
      const seen = new Set<string>([current.uid])
      while (current?.parentUid) {
        if (seen.has(current.parentUid)) break
        seen.add(current.parentUid)
        keepFullOpacity.add(current.parentUid)
        current = unitScopeModel.byUid.get(current.parentUid)
      }
    }
    return keepFullOpacity
  }, [
    activeUnitUidSet,
    isEditMode,
    unitScopeModel.byUid,
  ])

  const unitScopeMutedUids = useMemo(() => {
    if (isEditMode || unitScopeContextUids.size === 0) return [] as string[]
    return guidedModel.nodes
      .map((node) => node.uid)
      .filter((uid) => uid !== guidedModel.rootUid && !unitScopeContextUids.has(uid))
  }, [
    guidedModel.nodes,
    guidedModel.rootUid,
    unitScopeContextUids,
    isEditMode,
  ])

  const resolvedOutlinedNodeUids = useMemo(() => {
    const hostOutlinedUids = outlinedNodeUidsProp ?? []
    if (unitScopeContextUids.size === 0) return hostOutlinedUids
    const unitPathUids = guidedModel.nodes
      .map((node) => node.uid)
      .filter((uid) => unitScopeContextUids.has(uid))
    return [...new Set([...hostOutlinedUids, ...unitPathUids])]
  }, [guidedModel.nodes, outlinedNodeUidsProp, unitScopeContextUids])

  const resolvedMutedNodeUids = useMemo(() => {
    if (!mutedNodeUidsProp?.length) return unitScopeMutedUids
    if (!unitScopeMutedUids.length) return mutedNodeUidsProp
    return [...new Set([...mutedNodeUidsProp, ...unitScopeMutedUids])]
  }, [mutedNodeUidsProp, unitScopeMutedUids])

  useEffect(() => {
    if (!guidedCurrentUid || activeGuidedUid === guidedCurrentUid) return
    setActiveGuidedUid(guidedCurrentUid)
  }, [activeGuidedUid, guidedCurrentUid])

  const handleGuidedGlobal = useCallback(() => {
    selectGuidedNode(guidedModel.rootUid, { syncCanvas: true })
    frameRef.current?.fitView?.()
  }, [guidedModel.rootUid, selectGuidedNode])

  const handleGuidedReveal = useCallback(() => {
    if (!guidedCurrentNode) return
    setActiveGuidedUid(guidedCurrentNode.uid)
    onNodeClick([toGuidedSelection(guidedCurrentNode)])
  }, [guidedCurrentNode, onNodeClick])

  const handleGuidedNext = useCallback(() => {
    if (!guidedNextNode) return
    selectGuidedNode(guidedNextNode.uid, { syncCanvas: true })
  }, [guidedNextNode, selectGuidedNode])

  const handlePanelNodeClick = useCallback((nodes: MindMapSelection[]) => {
    if (englishModeActive || textModeActive) return
    onNodeClick(nodes)
  }, [englishModeActive, onNodeClick, textModeActive])

  const handleNodeActive = useCallback(
    (nodes: MindMapSelection[]) => {
      const nextUid = nodes[0]?.uid ?? null
      if (nextUid) setActiveGuidedUid(nextUid)
      onNodeActive?.(nodes)
    },
    [onNodeActive],
  )

  const handleToggleTextMode = useCallback(() => {
    const next = !textModeActive
    setTextModeActive(next)
    if (next && englishModeActive) handleToggleEnglishMode()
  }, [englishModeActive, handleToggleEnglishMode, textModeActive])

  const handleToggleEnglishModeFromToolbar = useCallback(() => {
    setTextModeActive(false)
    handleToggleEnglishMode()
  }, [handleToggleEnglishMode])

  const handleSurfaceFullscreenChange = useCallback((active: boolean) => {
    setNativeFullscreenActive(active)
    onNativeFullscreenChangeRef.current?.(active)
  }, [])

  const handleSurfaceUiClearedChange = useCallback((active: boolean) => {
    setUiCleared(active)
    onUiClearedChangePropRef.current?.(active)
  }, [])

  const handleSurfaceReady = useCallback(() => {
    setHostReadyTimedOut(false)
  }, [])

  const handleSurfaceReadyTimeout = useCallback(() => {
    setHostReadyTimedOut(true)
  }, [])

  const compactChrome = chromeDensity === 'compact'

  return (
    <div
      className={cn('flex h-full min-h-0 flex-col', fullscreen && 'flex h-full flex-col', className)}
      data-english-mode={englishModeActive ? 'true' : 'false'}
      data-text-mode={!isEditMode && textModeActive ? 'true' : 'false'}
    >
      {/* compact freestyle: no second guided rail — tap nodes to reveal; map toolbar is enough.
          default density keeps the mobile guided path + 上级/下一个/揭示/全局 rail. */}
      {/* Stays mounted in text mode: removing it would resize the canvas on toggle. */}
      {!isEditMode && !compactChrome ? (
        <div
          className={cn(
            // text-foreground: avoid inheriting light shell text onto light chrome (PWA freestyle).
            'mb-3 shrink-0 space-y-2 rounded-xl border border-border/70 bg-background/95 p-2 text-foreground shadow-sm md:hidden',
          )}
        >
          <div className="flex min-h-9 items-center gap-1 overflow-hidden px-1 text-xs text-muted-foreground">
            {guidedPath.length > 0 ? (
              guidedPath.map((node, index) => (
                <span key={node.uid} className="inline-flex min-w-0 items-center gap-1">
                  {index > 0 ? <span className="shrink-0 text-muted-foreground/50">/</span> : null}
                  <span
                    className={cn(
                      'max-w-[8rem] truncate',
                      index === guidedPath.length - 1 && 'font-medium text-foreground',
                    )}
                  >
                    {stripMindMapHtml(node.text)}
                  </span>
                </span>
              ))
            ) : (
              <span className="truncate">未命名导图</span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 px-1 text-xs"
              disabled={!guidedParentNode}
              onClick={() => selectGuidedNode(guidedParentNode?.uid ?? null, { syncCanvas: true })}
            >
              <CornerUpLeft className="size-4" />上级
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 px-1 text-xs"
              disabled={!guidedNextNode}
              onClick={handleGuidedNext}
            >
              <ArrowRight className="size-4" />下一个
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-11 px-1 text-xs"
              disabled={!guidedCurrentNode}
              onClick={handleGuidedReveal}
            >
              <Eye className="size-4" />揭示
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 px-1 text-xs"
              onClick={handleGuidedGlobal}
            >
              <Network className="size-4" />全局
            </Button>
          </div>
        </div>
      ) : null}
      {hostReadyTimedOut ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
          <span>脑图宿主初始化偏慢，已继续等待。若长时间不显示，可先返回后重新进入。</span>
          <Badge className="bg-warning text-white hover:bg-warning">宿主超时</Badge>
        </div>
      ) : null}
      <div
        ref={readingContentRef}
        className="flex min-h-0 flex-1 flex-col"
        onPointerDown={englishModeActive ? handleReadingContentPointerDown : undefined}
      >
      <MindMapEditorSurface
        ref={frameRef}
        editorState={frameEditorState}
        presentationStrategy={resolvedPresentationStrategy}
        readonly={!isEditMode || editorReadonly}
        practiceModeActive={!isEditMode}
        forceExpanded={isEditMode && forceExpanded}
        revealCollapsedNodeIds={isEditMode ? revealCollapsedNodeIds : null}
        collapseResetKey={collapseResetKey}
        scopeBranchUid={isEditMode ? scopeBranchUid : null}
        onRequestFullScope={isEditMode ? onRequestFullScope : undefined}
        englishInteractionActive={englishModeActive}
        onEnglishWordClick={englishModeActive ? handleEnglishWordClick : undefined}
        textSelectionModeActive={!isEditMode && textModeActive}
        keyboardViewPan={!isEditMode && keyboardViewPan && !textModeActive && !englishModeActive}
        sceneChrome={sceneChrome}
        sceneTransitionKey={frameSceneTransitionKey}
        viewMemoryScope={viewMemoryScope}
        immersiveModeActive={fullscreen}
        toolbarContent={buildFlipCardToolbar({
          toolbarExtensions: resolvedToolbarExtensions,
          isEditMode,
          englishModeActive,
          textModeActive,
          fullscreen,
          uiCleared,
          nativeFullscreenActive,
          hostFullscreenControl: Boolean(hostFullscreenControl && !isEditMode),
          hidePresentationOverflowActions,
          resolvedPresentationStrategy,
          modeToggleLabels,
          frameRef,
          onToggleMode,
          onToggleEnglishMode: handleToggleEnglishModeFromToolbar,
          onToggleTextMode: handleToggleTextMode,
          onToggleFullscreen,
          textActionLabel,
        })}
        toolbarCenterContent={toolbarCenterContent}
        belowToolbarSlot={belowToolbarSlot}
        syncOnPropChange
        syncIntent="soft"
        preserveViewOnSync={framePreserveViewOnSync}
        syncReason={isEditMode ? null : 'review_flip'}
        flushCanvas
        externalSyncKey={frameExternalSyncKey}
        forceSyncKey={frameForceSyncKey}
        forceSyncIntent={frameForceSyncIntent}
        initialViewPolicy={frameInitialViewPolicy}
        sceneTransitionFallbackNodeId={sceneTransitionFallbackNodeId}
        mobileViewPolicy={isEditMode ? 'map' : (mobileViewPolicy ?? 'auto')}
        nodeClickViewportPolicy={isEditMode ? 'guided-center' : 'preserve'}
        preferredZoom={preferredZoom}
        onUserZoomChange={onUserZoomChange}
        reviewFxSignal={reviewFxSignal}
        feedbackFxSignal={feedbackFxSignal}
        segments={segments}
        activeSegmentId={activeSegmentId}
        segmentColorMode={segmentColorMode}
        segmentRangeDraft={segmentRangeDraft}
        highlightedNodeUids={highlightedNodeUids}
        outlinedNodeUids={resolvedOutlinedNodeUids}
        mutedNodeUids={resolvedMutedNodeUids}
        masteryByNodeUid={masteryByNodeUid}
        statusChipsByNodeUid={hostStatusChipsByNodeUid}
        countBadgeByNodeUid={countBadgeByNodeUid}
        nodeProgressByNodeUid={nodeProgressByNodeUid}
        onCountBadgeClick={onCountBadgeClick}
        onStatusChipClick={onStatusChipClick}
        selectionToolbarPreferPosition="bottom"
        focusRequestNodeUid={focusRequestNodeUid}
        focusRequestNonce={focusRequestNonce}
        revealFollowNodeIds={revealFollowNodeIds}
        revealFollowNonce={revealFollowNonce}
        onEditorStateChange={isEditMode && onEditorStateChange ? onEditorStateChange : () => {}}
        confirmDeleteNodes={isEditMode ? confirmDeleteNodes : undefined}
        onNodeActive={handleNodeActive}
        onNodeClick={isEditMode ? onEditNodeClick : handlePanelNodeClick}
        onNodeContextMenu={
          isEditMode
            ? onEditNodeContextMenu
            : onNodeContextMenu
        }
        onNodeHover={isEditMode ? undefined : onNodeHover}
        onPaneDoubleClick={englishModeActive || (!isEditMode && textModeActive) ? undefined : onPaneDoubleClick}
        onPaneLongPress={englishModeActive || (!isEditMode && textModeActive) ? undefined : onPaneLongPress}
        onSegmentSelect={onSegmentSelect}
        onCreateSegmentFromSelection={onCreateSegmentFromSelection}
        onSegmentRangeDraftChange={onSegmentRangeDraftChange}
        onSegmentRangeModeToggle={onSegmentRangeModeToggle}
        onSegmentRangeConfirm={onSegmentRangeConfirm}
        onFullscreenToggle={onToggleFullscreen}
        delegateFullscreenToHost={Boolean(hostFullscreenControl && !isEditMode)}
        onFullscreenChange={handleSurfaceFullscreenChange}
        onUiClearedChange={handleSurfaceUiClearedChange}
        onReady={handleSurfaceReady}
        onReadyTimeout={handleSurfaceReadyTimeout}
        className={cn(
          // Fill the host. A fixed 64vh card leaves the page color showing
          // under the map — the sheet this surface is not allowed to paint.
          'h-full min-h-0 w-full flex-1',
          surfaceClassName,
        )}
      />
      </div>
      {englishChrome}
      {aiRunConfigDialog}
      {revealSettingsControl || freestyleFlipMode ? (
        <FlipCardRevealSettingsDialog
          open={revealSettingsOpen}
          onOpenChange={setRevealSettingsOpen}
          value={revealSettingsControl?.settings ?? DEFAULT_FLIP_CARD_REVEAL_CONFIG}
          onChange={revealSettingsControl?.updateSettings ?? (() => undefined)}
          freestyleFlipMode={freestyleFlipMode}
        />
      ) : null}
    </div>
  )
})
