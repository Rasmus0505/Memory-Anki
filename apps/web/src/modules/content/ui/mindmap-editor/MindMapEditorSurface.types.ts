import type { ReactNode } from 'react'
import type {
  MindMapEditorState,
  MindMapHostSegmentRangeDraft,
  MindMapHostSegmentSummary,
} from '@/shared/api/contracts'
import type { MindMapSelection } from '@/modules/content/domain/mindmap-document-entity'
import type { MindMapCountBadge, MindMapNodeProgress } from '@/shared/ui/mindmap-canvas/adapter'
import type { MindMapFeedbackFxPayload, MindMapReviewFxPayload } from './hostBridgeUtils'
import type {
  MindMapContentChangeViewportPolicy,
  MindMapMobileViewPolicy,
  MindMapNodeClickViewportPolicy,
} from '@/shared/ui/mindmap-canvas'
import { normalizeEditorDoc } from './hostBridgeUtils'
import type { MindMapCapability } from './capabilities'
import type { MindMapPresentationStrategy } from './useMindMapFullscreen'

export const HOST_FRAME_RUNTIME_VERSION = '2026-07-10-editor-interactions-v2'
const MIND_MAP_FRAME_BASE_CLASS = 'memory-anki-mindmap-frame relative'

export function buildMindMapEditorSurfaceClassName(className?: string) {
  return `${MIND_MAP_FRAME_BASE_CLASS} ${className ?? 'h-full w-full border-0'}`
}

export function buildLocalEditorStateFingerprint(editorState: MindMapEditorState) {
  return JSON.stringify({
    editor_doc: normalizeEditorDoc(editorState.editor_doc),
    editor_config: editorState.editor_config,
    editor_local_config: editorState.editor_local_config,
    lang: editorState.lang || 'zh',
  })
}

export interface MindMapEditorSurfaceProps {
  editorState: MindMapEditorState
  capabilities?: readonly MindMapCapability[]
  readonly?: boolean
  practiceModeActive?: boolean
  /** Expand all branches without locking editing. */
  forceExpanded?: boolean
  /**
   * Edit-mode fold seed derived from flip progress. Applied only on entry,
   * where it wins over `forceExpanded`. Card edits after that use the ordinary
   * editor fold reconcile and must not re-apply this set.
   */
  revealCollapsedNodeIds?: ReadonlySet<string> | null
  /** Changing this forgets manual folds and re-seeds the default expansion. */
  collapseResetKey?: string | number | null
  /** Keep palace-root → branch spine + subtree in the canvas; persist still uses the full doc. */
  scopeBranchUid?: string | null
  /**
   * A structure action landed outside the scoped branch (a spine card). The host
   * widens the projection so the card that appears or disappears stays visible;
   * the menu itself never shrinks.
   */
  onRequestFullScope?: () => void
  /** Host English interaction mode: clickable words + long-press selection (no flip). */
  englishInteractionActive?: boolean
  onEnglishWordClick?: (word: string, event: import('react').MouseEvent<HTMLElement>) => void
  /** Host text-selection mode: keep node text selectable and disable touch actions. */
  textSelectionModeActive?: boolean
  /**
   * Study-surface keyboard pan (W/A/S/D move the camera). Only the surface that
   * owns those keys enables it; editors and pickers leave it off.
   */
  keyboardViewPan?: boolean
  viewMemoryScope?: string | null
  immersiveModeActive?: boolean
  presentationStrategy?: MindMapPresentationStrategy
  syncOnPropChange?: boolean
  syncIntent?: 'soft' | 'replace'
  syncReason?: string | null
  externalSyncKey?: string | number | null
  forceSyncKey?: string | number | null
  forceSyncIntent?: 'soft' | 'replace'
  preserveViewOnSync?: boolean
  initialViewPolicy?: 'preserve' | 'reset'
  /** Re-center this card when the previous viewport-center node is gone. */
  sceneTransitionFallbackNodeId?: string | null
  mobileViewPolicy?: MindMapMobileViewPolicy
  nodeClickViewportPolicy?: MindMapNodeClickViewportPolicy
  contentChangeViewportPolicy?: MindMapContentChangeViewportPolicy
  /** Optional host-owned zoom preference; pan remains local to each canvas instance. */
  preferredZoom?: number
  /** Reports manual user zoom changes without coupling the canvas to host persistence. */
  onUserZoomChange?: (zoom: number) => void
  className?: string
  /** The host paints the outer card; the canvas skips its own border/rounding/shadow. */
  flushCanvas?: boolean
  /** Generic frame chrome key; hosts map product modes (edit/review/practice/rating). */
  sceneChrome?: 'default' | 'edit' | 'review' | 'practice' | 'rating'
  /**
   * Optional explicit scene identity for viewport re-anchor.
   * Defaults to sceneChrome + practice/edit flags when omitted.
   */
  sceneTransitionKey?: string | null
  toolbarContent?: ReactNode
  /** Injected after canvas tool icons; hosts own product UI. */
  toolbarCenterContent?: ReactNode
  /** Host content between the canvas toolbar and the canvas (e.g. unit title row). */
  belowToolbarSlot?: ReactNode
  segments?: MindMapHostSegmentSummary[]
  activeSegmentId?: number | null
  segmentColorMode?: 'all' | 'active-only' | 'all-with-active-emphasis'
  segmentRangeDraft?: MindMapHostSegmentRangeDraft
  highlightedNodeUids?: string[]
  /** Explicit node outline emphasis supplied by the host (e.g. current review path). */
  outlinedNodeUids?: string[]
  mutedNodeUids?: string[]
  masteryByNodeUid?: Record<string, { status: string; manualLabel?: string | null; masteryScore?: number | null }>
  statusChipsByNodeUid?: Record<
    string,
    Array<{ text: string; tone: 'danger' | 'success' | 'warning' | 'info' | 'neutral'; style: 'filled' | 'outline' }>
  >
  countBadgeByNodeUid?: Record<string, MindMapCountBadge[]>
  /** Bottom progress strip per node: subtree question share plus the 第一次学 / 复习 type colour. */
  nodeProgressByNodeUid?: Record<string, MindMapNodeProgress>
  onCountBadgeClick?: (nodeUid: string, kind?: MindMapCountBadge['kind']) => void
  /** Click on a host status chip (e.g. a permanent mark) without selecting the node. */
  onStatusChipClick?: (nodeUid: string, chipText: string) => void
  focusRequestNodeUid?: string | null
  focusRequestNonce?: number
  /**
   * One-shot first camera for a freshly mounted surface: center this card on the
   * first measured canvas instead of fitting the whole tree. Used by 查看宫殿 so
   * a large palace opens already on the bound card, without a fly-in that mounts
   * every card along the way.
   */
  initialFocusNodeUid?: string | null
  /**
   * Minimal pan that brings these cards fully into view. Does not select or
   * recenter. Hosts use it for Enter reveal follow.
   */
  revealFollowNodeIds?: readonly string[]
  revealFollowNonce?: number
  reviewFxSignal?: MindMapReviewFxPayload | null
  feedbackFxSignal?: MindMapFeedbackFxPayload | null
  buildSelectionToolbarActions?: (
    nodeId: string,
  ) => Array<{
    id: string
    label: string
    variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost'
    disabled?: boolean
    onClick: () => void
  }>
  selectionToolbarPreferPosition?: 'top' | 'bottom' | 'auto'
  /** Rendered inside the fullscreen frame root so overlays remain visible under native fullscreen. */
  frameOverlay?: ReactNode
  onEditorStateChange: (nextState: MindMapEditorState) => void
  /**
   * Asked before cards are deleted, with every uid that goes away. Hosts that own
   * quiz bindings use it to let the user re-home or drop the affected questions.
   * Resolve false to abort the delete.
   */
  confirmDeleteNodes?: (removedNodeUids: readonly string[]) => Promise<boolean>
  onNodeActive?: (nodes: MindMapSelection[]) => void
  onNodeClick?: (nodes: MindMapSelection[]) => void
  onNodeContextMenu?: (nodes: MindMapSelection[]) => void
  onPaneDoubleClick?: () => void
  onPaneLongPress?: () => void
  onNodeHover?: (nodes: MindMapSelection[]) => void
  onSegmentSelect?: (segmentId: number | null) => void
  onCreateSegmentFromSelection?: () => void
  onSegmentRangeDraftChange?: (payload: {
    selectedNodeUids: string[]
    overriddenConflictNodeUids: string[]
  }) => void
  onSegmentRangeModeToggle?: (payload: {
    active: boolean
    targetSegmentId: number | 'new' | null
  }) => void
  onSegmentRangeConfirm?: () => void
  onFullscreenChange?: (active: boolean) => void
  onFullscreenToggle?: (active?: boolean) => void
  /** When true, both canvas fullscreen toolbar actions are owned by the host. */
  delegateFullscreenToHost?: boolean
  onUiClearedChange?: (active: boolean) => void
  /** Initial view mode: 'map' (2D mind map) or 'article' (formatted handout reader). */
  defaultViewMode?: 'map' | 'article'
  /** Called whenever the user toggles between 'map' and 'article'. */
  onViewModeChange?: (mode: 'map' | 'article') => void
  onReady?: () => void
  onReadyTimeout?: () => void
}

export interface MindMapEditorSurfaceHandle {
  setUiCleared: (nextValue: boolean) => void
  toggleUiCleared: () => void
  setViewMode: (mode: 'map' | 'article') => void
  getViewMode: () => 'map' | 'article'
  focusNode: (nodeUid: string | null) => void
  fitView: () => void
  enterFullscreen: () => Promise<void>
  exitFullscreen: () => Promise<void>
  enterNativeFullscreen: () => Promise<void>
  exitNativeFullscreen: () => Promise<void>
}
