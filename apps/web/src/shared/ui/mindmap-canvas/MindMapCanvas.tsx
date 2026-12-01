import {
  ReactFlowProvider,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { MarkColorFlyout } from './MarkColorFlyout'
import { NodeContextMenu } from './NodeContextMenu'
import type { ContextMenuAction } from './NodeContextMenu'
import type { GraphData } from './adapter'
import { MindMapCanvasToolbar } from './MindMapCanvasToolbar'
import { MindMapCanvasViewport } from './MindMapCanvasViewport'
import {
  MINDMAP_DEFAULT_VIEWPORT_X,
  MINDMAP_DEFAULT_VIEWPORT_Y,
  MINDMAP_DEFAULT_ZOOM,
  normalizeMindMapManualZoom,
} from './mindMapViewportConfig'
import { useMindMapCanvasState } from './useMindMapCanvasState'
import { useMindMapViewPanKeys } from './useMindMapViewPanKeys'
import { dispatchGlobalFeedback } from '@/shared/feedback/globalFeedbackModel'
import { cn } from '@/shared/lib/utils'
import { logAppError } from '@/shared/logs/model/appLogs'

export type MindMapMobileViewPolicy = 'auto' | 'map' | 'guided'
export type MindMapNodeClickViewportPolicy = 'preserve' | 'guided-center'
export type MindMapContentChangeViewportPolicy = 'auto-fit' | 'preserve'

export interface MindMapCanvasViewCommand {
  type: 'fit' | 'center' | 'reveal'
  nodeId?: string | null
  /** Cards a reveal command may pan into view. The camera keeps zoom. */
  nodeIds?: readonly string[]
  nonce: number
}

export type MindMapDropMode = 'before' | 'inside' | 'after'

export interface MindMapNodeSelectOptions {
  additive?: boolean
}

export interface MindMapCanvasProps {
  graphData: GraphData
  selectedNodeId: string | null
  /** Multi-select set; when omitted, falls back to [selectedNodeId]. */
  selectedNodeIds?: string[]
  editingNodeId?: string | null
  editingDraft?: string | null
  selectEditingText?: boolean
  onNodeSelect: (nodeId: string | null, options?: MindMapNodeSelectOptions) => void
  onEditingNodeChange?: (nodeId: string | null) => void
  onEditingDraftChange?: (nodeId: string, text: string) => void
  onKeyDownCapture?: (event: KeyboardEvent<HTMLDivElement>) => void
  onAddChild: (parentId: string) => void
  /**
   * Insert a card between `nodeId` and its current children, pushing what were
   * 子级 down to 孙级. Hosts that cannot offer it leave it out (no menu row).
   */
  onInsertChildLayer?: (nodeId: string) => void
  onAddSibling: (nodeId: string) => void
  onDelete: (nodeId: string) => void
  /** Multi-select context-menu delete (Delete key already uses the same handler). */
  onDeleteNodes?: (nodeIds: string[]) => void
  onDeleteNodeOnly?: (nodeId: string) => void
  /** Multi-select context-menu delete while promoting each selected node's children. */
  onDeleteNodesOnly?: (nodeIds: string[]) => void
  /** Mark full card text with yellow emphasis (`data-emphasis="highlight"`). */
  onHighlightNodes?: (nodeIds: string[]) => void
  /**
   * Set or clear editor-only card mark color (`null` clears).
   * Color is a CSS color string stored on node.data.markColor.
   */
  onMarkColorNodes?: (nodeIds: string[], color: string | null) => void
  /** Toggle question-card flag for review auto-reveal. */
  onToggleQuestionCards?: (nodeIds: string[], enabled: boolean) => void
  /** Preferred drop commit for structure moves (supports multi-source). */
  onRelocate?: (sourceIds: string[], targetId: string, mode: MindMapDropMode) => void
  onReparent?: (sourceId: string, targetId: string) => void
  onExtractSelection?: (payload: {
    sourceId: string
    liveText: string
    start: number
    end: number
    placement: { mode: 'inside' | 'before' | 'after'; targetUid: string }
  }) => void
  onEdit?: (nodeId: string, text: string) => void
  canUndo?: boolean
  canRedo?: boolean
  onUndo?: () => void
  onRedo?: () => void
  focusMode?: boolean
  presentationMode?: 'embedded' | 'native' | 'viewport'
  showSystemFullscreenControl?: boolean
  onToggleSystemFullscreen?: () => void
  onToggleWebpageFullscreen?: () => void
  /** @deprecated Prefer dual toggles; kept for single-control callers. */
  onToggleFocusMode?: () => void
  onEdgeDelete?: (edgeId: string, sourceId: string, targetId: string) => void
  onEdgeInsert?: (edgeId: string, sourceId: string, targetId: string) => void
  onReorderSibling?: (sourceId: string, targetId: string, position: 'before' | 'after') => void
  onMoveUp?: (nodeId: string) => void
  onMoveDown?: (nodeId: string) => void
  canMoveUp?: (nodeId: string) => boolean
  canMoveDown?: (nodeId: string) => boolean
  readonly?: boolean
  showToolbar?: boolean
  /** Host paints the outer card: drop the canvas' own border, rounding and shadow. */
  flushChrome?: boolean
  toolbarContent?: ReactNode
  /** Product host chrome after canvas tools (e.g. ladder progress). */
  toolbarCenterContent?: ReactNode
  /** Host content between the canvas toolbar and the canvas itself. Freestyle
   * draws its unit title row here: the toolbar owns the sheet's top edge.
   */
  belowToolbarSlot?: ReactNode
  /** Optional map ↔ article handout quick-switch mode surfaced in the toolbar. */
  viewMode?: 'map' | 'article'
  onViewModeChange?: (mode: 'map' | 'article') => void
  onNodeActivate?: (nodeId: string) => void
  onPaneDoubleClick?: () => void
  onPaneLongPress?: () => void
  onNodeContextAction?: (nodeId: string) => void
  onNodeHover?: (nodeId: string | null) => void
  onCountBadgeClick?: (nodeId: string, kind?: 'objective' | 'subjective') => void
  onStatusChipClick?: (nodeId: string, chipText: string) => void
  buildNodeActions?: (nodeId: string) => ContextMenuAction[]
  buildSelectionToolbarActions?: (nodeId: string) => import('./selectionToolbar').SelectionToolbarAction[]
  selectionToolbarPreferPosition?: import('./selectionToolbar').SelectionToolbarPreferPosition
  practiceModeActive?: boolean
  /** Expand all branches without locking editing. */
  forceExpanded?: boolean
  /**
   * Edit-mode fold seed derived from flip progress. Used when entering edit so
   * unflipped branches stay folded. It is not re-applied while edit stays open.
   */
  revealCollapsedNodeIds?: ReadonlySet<string> | null
  /**
   * Host re-entry identity (e.g. the page activation stamp). When it changes the
   * canvas forgets manual folds and re-seeds the default expansion, so a resident
   * editor page reopened later does not inherit last visit's expanded depth.
   */
  collapseResetKey?: string | number | null
  /** Scene switches fit the current graph instead of re-centering the previous card. */
  sceneTransitionFit?: boolean
  /** Host fallback card when the previous center node is missing after a scene switch. */
  sceneTransitionFallbackNodeId?: string | null
  /**
   * One-shot first camera: center this card on the first measured canvas instead
   * of fitting the whole graph. A host that already knows its target (e.g. the
   * bound card in 查看宫殿) uses it to skip the whole-tree fit and the camera
   * flight that follows it.
   */
  initialFocusNodeId?: string | null
  /** Host English interaction mode: clickable words + long-press selection (no flip). */
  englishInteractionActive?: boolean
  onEnglishWordClick?: (word: string, event: import('react').MouseEvent<HTMLElement>) => void
  /** Host text-selection mode: native copy; no card click, select, or double-tap zoom. */
  textSelectionModeActive?: boolean
  /**
   * Study-surface keyboard pan: hold W/A/S/D to move the camera. Only the surface
   * that owns those keys may enable it, so editors keep their own key contract.
   */
  keyboardViewPan?: boolean
  mobileViewPolicy?: MindMapMobileViewPolicy
  nodeClickViewportPolicy?: MindMapNodeClickViewportPolicy
  contentChangeViewportPolicy?: MindMapContentChangeViewportPolicy
  /**
   * Host-owned manual zoom preference. The canvas keeps each mounted map's
   * local pan while applying this value when it changes.
   */
  preferredZoom?: number
  /** Reports only user-originated zoom changes, never fit/center camera work. */
  onUserZoomChange?: (zoom: number) => void
  /**
   * Product scene identity (edit / review / practice / rating / learn…).
   * When it changes, the canvas re-centers the previous viewport-center card.
   */
  sceneTransitionKey?: string | null
  viewCommand?: MindMapCanvasViewCommand | null
  recoveryKey?: string | number | null
  className?: string
}

interface MindMapCanvasRecoveryPanelProps {
  title: string
  description: string
  onRefresh: () => void
}

function MindMapCanvasRecoveryPanel({
  title,
  description,
  onRefresh,
}: MindMapCanvasRecoveryPanelProps) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-paper/92 p-4 backdrop-blur-sm">
      <div className="max-w-sm mindmap-pop-in rounded-2xl border border-primary/25 bg-paper-card px-4 py-3 text-sm shadow-lift">
        <div className="font-semibold text-paper-ink">{title}</div>
        <div className="mt-1 text-xs leading-5 text-paper-muted">{description}</div>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-3 inline-flex h-9 items-center justify-center ma-pressable rounded-lg border border-paper-line px-3 text-xs font-medium text-paper-ink-soft transition-colors hover:bg-primary-soft"
        >
          刷新脑图
        </button>
      </div>
    </div>
  )
}

interface MindMapCanvasErrorBoundaryProps {
  resetKey: string
  onRecover: () => void
  children: ReactNode
}

interface MindMapCanvasErrorBoundaryState {
  error: Error | null
}

class MindMapCanvasErrorBoundary extends Component<
  MindMapCanvasErrorBoundaryProps,
  MindMapCanvasErrorBoundaryState
> {
  state: MindMapCanvasErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): MindMapCanvasErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logAppError({
      feature: '思维导图',
      stage: 'mindmap_canvas_error_boundary',
      error,
      responseSummary: info.componentStack ?? '',
      meta: {
        componentStack: info.componentStack ?? '',
      },
    })
  }

  componentDidUpdate(previousProps: MindMapCanvasErrorBoundaryProps) {
    if (this.state.error && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  handleRecover = () => {
    // Clear the boundary immediately so a same-tick host remount can render children.
    // Relying only on resetKey updates can leave users stuck if recover re-throws once.
    this.setState({ error: null })
    this.props.onRecover()
  }

  render() {
    if (this.state.error) {
      return (
        <div className="relative h-full min-h-[520px] rounded-2xl border border-paper-line bg-paper">
          <MindMapCanvasRecoveryPanel
            title="脑图渲染异常"
            description="当前脑图区域遇到渲染错误，可以刷新脑图宿主恢复当前翻卡进度。"
            onRefresh={this.handleRecover}
          />
        </div>
      )
    }
    return this.props.children
  }
}

type MindMapCanvasInnerProps = MindMapCanvasProps & {
  onAutoRecover: (reason: string, signature: string) => void
  onHostRefresh: () => void
  /** Bumps on 刷新脑图 so the remounted host can fit the tree once ready. */
  hostRefreshEpoch?: number
  controlledViewport: Viewport
  onControlledViewportChange: (viewport: Viewport) => void
}

function MindMapCanvasInner({
  focusMode = false,
  presentationMode = 'embedded',
  showSystemFullscreenControl = false,
  onToggleSystemFullscreen,
  onToggleWebpageFullscreen,
  onToggleFocusMode,
  showToolbar = true,
  flushChrome = false,
  className,
  onAutoRecover,
  onHostRefresh,
  hostRefreshEpoch = 0,
  ...props
}: MindMapCanvasInnerProps) {
  const state = useMindMapCanvasState({
    ...props,
    focusMode,
    toolbarVisible: showToolbar,
    onHostRefresh,
    hostRefreshEpoch,
  })
  // W/A/S/D pan the camera on a study card. The host opts in per surface (the 随心
  // review card), so the editor keeps its own key contract.
  useMindMapViewPanKeys({
    enabled: Boolean(props.keyboardViewPan),
    panBy: state.panViewportBy,
    endPan: state.endViewportPan,
  })
  const expectedNodeCount = props.graphData.nodes.length
  const [canvasReadyTimedOut, setCanvasReadyTimedOut] = useState(false)
  const blankCanvasDetected =
    state.isCanvasReady && expectedNodeCount > 0 && state.displayNodes.length === 0
  const canvasIssue = useMemo(() => {
    if (canvasReadyTimedOut) {
      return {
        reason: 'size',
        title: '脑图容器尺寸异常',
        description: '脑图数据还在，但容器尺寸暂时不可用。刷新脑图会重建宿主并重新测量画布。',
      }
    }
    if (blankCanvasDetected) {
      return {
        reason: 'empty',
        title: '脑图渲染为空',
        description: '脑图数据还在，但 ReactFlow 当前没有渲染出节点。刷新脑图会重建宿主并保留当前翻卡进度。',
      }
    }
    return null
  }, [blankCanvasDetected, canvasReadyTimedOut])

  useEffect(() => {
    if (expectedNodeCount === 0 || state.isCanvasReady) {
      setCanvasReadyTimedOut(false)
      return undefined
    }

    const timeoutId = window.setTimeout(() => {
      setCanvasReadyTimedOut(true)
    }, 900)
    return () => window.clearTimeout(timeoutId)
  }, [expectedNodeCount, state.isCanvasReady])

  useEffect(() => {
    if (!canvasIssue) return
    onAutoRecover(
      canvasIssue.reason,
      [
        props.recoveryKey ?? '',
        canvasIssue.reason,
        expectedNodeCount,
        state.canvasSize.width,
        state.canvasSize.height,
      ].join(':'),
    )
  }, [
    canvasIssue,
    expectedNodeCount,
    onAutoRecover,
    props.recoveryKey,
    state.canvasSize.height,
    state.canvasSize.width,
  ])

  const dispatchFullscreenFeedback = (label: string, nextActive: boolean) => {
    dispatchGlobalFeedback('mode_switch', {
      origin: 'toolbar',
      label: nextActive ? 'EXIT' : label,
    })
  }

  const handleToggleSystemFullscreen = () => {
    dispatchFullscreenFeedback('SYSTEM_FOCUS', presentationMode === 'native')
    ;(onToggleSystemFullscreen ?? onToggleFocusMode)?.()
  }

  const handleToggleWebpageFullscreen = () => {
    const webpageActive = presentationMode === 'viewport' || (!showSystemFullscreenControl && focusMode)
    dispatchFullscreenFeedback('VIEWPORT_FOCUS', webpageActive)
    ;(onToggleWebpageFullscreen ?? onToggleFocusMode)?.()
  }

  return (
    <div
      ref={state.frameRef}
      tabIndex={-1}
      onKeyDownCapture={props.onKeyDownCapture}
      data-interaction-mode={props.editingNodeId ? 'editing' : props.selectedNodeId ? 'selected' : 'idle'}
      data-testid="mindmap-canvas-frame"
      className={cn(
        // A host that already paints the card (freestyle flip card) asks for flush
        // chrome: a second rounded, bordered sheet inside it reads as two cards.
        flushChrome
          ? 'relative flex h-full min-h-[520px] min-w-0 flex-col overflow-hidden rounded-none border-0 bg-transparent shadow-none'
          : 'relative flex h-full min-h-[520px] min-w-0 flex-col overflow-hidden rounded-2xl border border-paper-line bg-paper shadow-[inset_0_1px_0_color-mix(in_srgb,white_90%,transparent),0_18px_44px_-12px_color-mix(in_srgb,var(--color-paper-ink)_16%,transparent)]',
        className,
      )}
    >
      {showToolbar ? (
        <MindMapCanvasToolbar
          focusMode={focusMode}
          presentationMode={presentationMode}
          showSystemFullscreenControl={showSystemFullscreenControl}
          canUndo={state.canUndo}
          canRedo={state.canRedo}
          showHistoryControls={state.canShowHistoryControls}
          leadingContent={props.toolbarContent}
          centerContent={props.toolbarCenterContent}
          viewMode={props.viewMode}
          onViewModeChange={props.onViewModeChange}
          onRefreshHost={onHostRefresh}
          onFitWholeTree={() => state.runFitView(240)}
          onFitSelectionBranch={state.fitSelectionBranch}
          onExpandSelectionSubtree={
            props.practiceModeActive ? undefined : state.expandSelectionSubtree
          }
          onExpandAllBranches={props.practiceModeActive ? undefined : state.expandAllBranches}
          onCollapseDeepBranches={props.practiceModeActive ? undefined : state.collapseDeepBranches}
          onToggleSystemFullscreen={handleToggleSystemFullscreen}
          onToggleWebpageFullscreen={handleToggleWebpageFullscreen}
          onUndo={props.onUndo}
          onRedo={props.onRedo}
        />
      ) : null}

      {props.belowToolbarSlot}

      <div ref={state.canvasRef} className="min-h-0 flex-1" data-testid="mindmap-canvas-viewport-host">
        {state.isCanvasReady ? (
          <div className="relative h-full">
            <MindMapCanvasViewport
              width={state.canvasSize.width}
              height={state.canvasSize.height}
              nodes={state.displayNodes}
              edges={state.displayEdges}
              isDraggingNode={state.isDraggingNode}
              onNodesChange={state.onNodesChange}
              onEdgesChange={state.onEdgesChange}
              onNodeClick={state.handleNodeClick}
              onNodeDoubleClick={state.handleNodeDoubleClick}
              textSelectionModeActive={Boolean(props.textSelectionModeActive)}
              onNodeContextMenu={state.handleNodeContextMenu}
              onNodeDragStart={state.handleNodeDragStart}
              onNodeDrag={state.handleNodeDrag}
              onNodeDragStop={state.handleNodeDragStop}
              onNodeMouseEnter={state.handleNodeMouseEnter}
              onNodeMouseLeave={state.handleNodeMouseLeave}
              onEdgeClick={state.handleEdgeClick}
              onEdgeDoubleClick={state.handleEdgeDoubleClick}
              onPaneClick={state.handlePaneClick}
              onPaneDoubleClick={props.onPaneDoubleClick}
              onPaneLongPress={props.onPaneLongPress}
              onMoveStart={state.handleMoveStart}
              onMove={state.handleMove}
              onMoveEnd={state.handleMoveEnd}
              viewport={state.controlledViewport}
              onViewportChange={state.handleViewportChange}
              onPanBy={state.panViewportBy}
              onPanEnd={state.endViewportPan}
              readonly={Boolean(props.readonly)}
              mobileGuided={state.mobileGuidedActive}
              yieldOneFingerPan={state.yieldOneFingerPan}
              preserveViewport={state.preserveViewport}
            />
            {canvasIssue ? (
              <MindMapCanvasRecoveryPanel
                title={canvasIssue.title}
                description={canvasIssue.description}
                onRefresh={state.refreshCanvas}
              />
            ) : null}
          </div>
        ) : canvasIssue ? (
          <div className="relative h-full min-h-[360px]">
            <MindMapCanvasRecoveryPanel
              title={canvasIssue.title}
              description={canvasIssue.description}
              onRefresh={state.refreshCanvas}
            />
          </div>
        ) : (
          <div className="flex h-full min-h-[360px] items-center justify-center text-sm text-muted-foreground">
            正在准备画布...
          </div>
        )}
      </div>

      {state.ctxMenu ? (
        <NodeContextMenu
          x={state.ctxMenu.x}
          y={state.ctxMenu.y}
          onClose={state.closeNodeMenu}
          actions={state.nodeActions}
        />
      ) : null}
      {state.edgeMenu ? (
        <NodeContextMenu
          x={state.edgeMenu.x}
          y={state.edgeMenu.y}
          onClose={state.closeEdgeMenu}
          actions={state.edgeActions}
        />
      ) : null}
      {state.markColorFlyout ? (
        <MarkColorFlyout
          x={state.markColorFlyout.x}
          y={state.markColorFlyout.y}
          targetCount={state.markColorFlyout.nodeIds.length}
          currentColor={state.markColorFlyout.currentColor}
          onPick={state.pickMarkColor}
          onClear={state.clearMarkColor}
          onClose={state.closeMarkColorFlyout}
        />
      ) : null}
    </div>
  )
}

const DEFAULT_MINDMAP_VIEWPORT: Viewport = {
  x: MINDMAP_DEFAULT_VIEWPORT_X,
  y: MINDMAP_DEFAULT_VIEWPORT_Y,
  zoom: MINDMAP_DEFAULT_ZOOM,
}

export function MindMapCanvas(props: MindMapCanvasProps) {
  const [hostEpoch, setHostEpoch] = useState(0)
  // Fit-after-ready only for manual 刷新脑图 (not silent auto-recover remounts).
  const [manualRefreshEpoch, setManualRefreshEpoch] = useState(0)
  // 相机状态放在 Provider 外层，容器重建或短暂零尺寸时也不会丢失用户视口。
  const [controlledViewport, setControlledViewport] = useState<Viewport>(() => ({
    ...DEFAULT_MINDMAP_VIEWPORT,
    zoom: normalizeMindMapManualZoom(props.preferredZoom) ?? DEFAULT_MINDMAP_VIEWPORT.zoom,
  }))
  const autoRecoveredSignaturesRef = useRef<Set<string>>(new Set())
  const hostResetKey = `${String(props.recoveryKey ?? '')}:${hostEpoch}`
  const remountHost = useCallback((options?: { resetViewport?: boolean; manual?: boolean }) => {
    if (options?.resetViewport) {
      // Manual 刷新脑图 / error-boundary recover: drop a far-off camera so the map
      // is not blank after edit↔review document switches, while retaining the
      // host's shared zoom preference.
      const preferredZoom = normalizeMindMapManualZoom(props.preferredZoom)
      setControlledViewport({
        ...DEFAULT_MINDMAP_VIEWPORT,
        zoom: preferredZoom ?? DEFAULT_MINDMAP_VIEWPORT.zoom,
      })
    }
    if (options?.manual) {
      setManualRefreshEpoch((version) => version + 1)
    }
    setHostEpoch((version) => version + 1)
  }, [props.preferredZoom])
  const refreshHost = useCallback(() => {
    dispatchGlobalFeedback('toolbar_action', {
      origin: 'toolbar',
      label: 'HOST_REFRESH',
    })
    // Manual refresh may retry after a previous auto-recover of the same signature.
    autoRecoveredSignaturesRef.current.clear()
    remountHost({ resetViewport: true, manual: true })
  }, [remountHost])
  const handleAutoRecover = useCallback(
    (_reason: string, signature: string) => {
      if (autoRecoveredSignaturesRef.current.has(signature)) return
      autoRecoveredSignaturesRef.current.add(signature)
      // Keep the user's camera — blank displayNodes recover by remount alone.
      remountHost({ resetViewport: false, manual: false })
    },
    [remountHost],
  )

  return (
    <MindMapCanvasErrorBoundary resetKey={hostResetKey} onRecover={refreshHost}>
      <ReactFlowProvider key={hostResetKey}>
        <MindMapCanvasInner
          {...props}
          controlledViewport={controlledViewport}
          onControlledViewportChange={setControlledViewport}
          onAutoRecover={handleAutoRecover}
          onHostRefresh={refreshHost}
          hostRefreshEpoch={manualRefreshEpoch}
        />
      </ReactFlowProvider>
    </MindMapCanvasErrorBoundary>
  )
}
