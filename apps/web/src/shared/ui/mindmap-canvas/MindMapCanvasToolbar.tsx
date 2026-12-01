import {
  BookOpenText,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Expand,
  Focus,
  GitBranchPlus,
  Maximize2,
  Minimize2,
  Network,
  PanelLeft,
  Redo2,
  RefreshCw,
  Scan,
  Shrink,
  Undo2,
} from 'lucide-react'
import type { ReactNode } from 'react'

export type MindMapToolbarViewMode = 'map' | 'article'

export interface MindMapToolbarArticleControls {
  tocOpen: boolean
  hasToc: boolean
  onToggleToc: () => void
  fontScale: 'compact' | 'comfortable' | 'large'
  onFontScaleChange: (scale: 'compact' | 'comfortable' | 'large') => void
  allCollapsed: boolean
  onExpandAll: () => void
  onCollapseAll: () => void
  onCopyMarkdown: () => void
}

interface MindMapCanvasToolbarProps {
  /** True when either system or webpage fullscreen presentation is active. */
  focusMode: boolean
  /** Presentation mode for dual-button active styling. */
  presentationMode?: 'embedded' | 'native' | 'viewport'
  /**
   * When true, show both system fullscreen and webpage fullscreen controls
   * (desktop). When false, only webpage/viewport fullscreen is shown (PWA).
   */
  showSystemFullscreenControl?: boolean
  canUndo: boolean
  canRedo: boolean
  showHistoryControls: boolean
  leadingContent?: ReactNode
  /**
   * Fills remaining toolbar width after canvas tools (e.g. palace ladder progress).
   * Hosts inject product UI; generic canvas stays free of palace/stage fields.
   */
  centerContent?: ReactNode
  /** Optional map ↔ article handout quick-switch mode. */
  viewMode?: MindMapToolbarViewMode
  onViewModeChange?: (mode: MindMapToolbarViewMode) => void
  /** Reading comfort tools shown instead of camera tools when viewMode === 'article'. */
  articleControls?: MindMapToolbarArticleControls | null
  /** Remount host and fit the tree after ready. */
  onRefreshHost: () => void
  /** Fit the whole currently visible (collapse-aware) tree into the viewport. */
  onFitWholeTree?: () => void
  /** Fit the selected branch (or root) into the viewport. */
  onFitSelectionBranch?: () => void
  /** Expand selected node and all of its descendants; leave other branches alone. */
  onExpandSelectionSubtree?: () => void
  onExpandAllBranches?: () => void
  onCollapseDeepBranches?: () => void
  onToggleSystemFullscreen?: () => void
  onToggleWebpageFullscreen?: () => void
  /** @deprecated Prefer dual toggles; kept for single-control callers. */
  onToggleFocusMode?: () => void
  onUndo?: () => void
  onRedo?: () => void
}

/**
 * Phone width (393px) fits ~4 icon buttons next to the host's leading controls.
 * The row keeps `overflow-x-auto` as a safety valve, but a scrolled-off tool is an
 * invisible tool, so small screens get a denser box instead of a wider one.
 */
const TOOLBAR_BUTTON_BASE =
  'flex size-8 shrink-0 items-center justify-center rounded-xl border transition-colors sm:size-9'
const TOOLBAR_BUTTON_IDLE =
  'border-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-primary'

type FontScale = MindMapToolbarArticleControls['fontScale']
const FONT_SCALE_LABEL: Record<FontScale, string> = { compact: '小', comfortable: '中', large: '大' }
const NEXT_FONT_SCALE: Record<FontScale, FontScale> = { compact: 'comfortable', comfortable: 'large', large: 'compact' }

function toolbarButtonClass(active: boolean) {
  return `${TOOLBAR_BUTTON_BASE} ${
    active
      ? 'border-info/30 bg-info/5 text-info hover:border-info/50 hover:bg-info/10'
      : TOOLBAR_BUTTON_IDLE
  }`
}

function plainToolbarButtonClass(extra = '') {
  return `${TOOLBAR_BUTTON_BASE} ${TOOLBAR_BUTTON_IDLE}${extra ? ` ${extra}` : ''}`
}

export function MindMapCanvasToolbar({
  focusMode,
  presentationMode = 'embedded',
  showSystemFullscreenControl = false,
  canUndo,
  canRedo,
  showHistoryControls,
  leadingContent,
  centerContent,
  viewMode = 'map',
  onViewModeChange,
  articleControls = null,
  onRefreshHost,
  onFitWholeTree,
  onFitSelectionBranch,
  onExpandSelectionSubtree,
  onExpandAllBranches,
  onCollapseDeepBranches,
  onToggleSystemFullscreen,
  onToggleWebpageFullscreen,
  onToggleFocusMode,
  onUndo,
  onRedo,
}: MindMapCanvasToolbarProps) {
  const systemActive = presentationMode === 'native'
  const webpageActive = presentationMode === 'viewport' || (!showSystemFullscreenControl && focusMode)
  const handleSystemToggle = onToggleSystemFullscreen ?? onToggleFocusMode
  const handleWebpageToggle = onToggleWebpageFullscreen ?? onToggleFocusMode
  const isArticleMode = viewMode === 'article'

  return (
    <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-1 border-b border-border bg-background px-2 py-1.5 sm:h-10 sm:flex-nowrap sm:gap-2 sm:overflow-x-auto sm:px-3">
      {leadingContent}
      {leadingContent ? <div className="h-5 w-px shrink-0 bg-border" /> : null}
      {onViewModeChange ? (
        <>
          <div
            role="group"
            aria-label="视图切换"
            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border/80 bg-muted/70 p-0.5"
          >
            <button
              type="button"
              aria-pressed={!isArticleMode}
              title="脑图视图 (Alt+R)"
              onClick={() => onViewModeChange('map')}
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
                !isArticleMode
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Network className="size-3.5" aria-hidden />
              <span className="max-sm:sr-only">脑图</span>
            </button>
            <button
              type="button"
              aria-pressed={isArticleMode}
              title="文章讲义视图 (Alt+R)"
              onClick={() => onViewModeChange('article')}
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
                isArticleMode
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpenText className="size-3.5" aria-hidden />
              <span className="max-sm:sr-only">文章</span>
            </button>
          </div>
          <div className="h-5 w-px shrink-0 bg-border" />
        </>
      ) : null}
      {isArticleMode && articleControls ? (
        <>
          {articleControls.hasToc ? (
            <button
              type="button"
              onClick={articleControls.onToggleToc}
              className={toolbarButtonClass(articleControls.tocOpen)}
              title={articleControls.tocOpen ? '收起讲义目录' : '展开讲义目录'}
              aria-label={articleControls.tocOpen ? '收起讲义目录' : '展开讲义目录'}
            >
              <PanelLeft className="size-4" />
            </button>
          ) : null}
          {/* 手机放不下三档并排：一个按钮点一下换一档。 */}
          <button
            type="button"
            onClick={() => articleControls.onFontScaleChange(NEXT_FONT_SCALE[articleControls.fontScale])}
            className={plainToolbarButtonClass('text-xs font-semibold sm:hidden')}
            aria-label={`字号：${FONT_SCALE_LABEL[articleControls.fontScale]}，点按切换`}
          >
            {FONT_SCALE_LABEL[articleControls.fontScale]}
          </button>
          <div
            role="group"
            aria-label="文章字号"
            className="hidden h-8 shrink-0 sm:inline-flex items-center rounded-lg border border-border/75 bg-muted/50 p-0.5"
          >
            {(
              [
                ['compact', '小', '紧凑字号'],
                ['comfortable', '中', '舒适字号'],
                ['large', '大', '大号阅读'],
              ] as const
            ).map(([scale, shortLabel, title]) => (
              <button
                key={scale}
                type="button"
                aria-pressed={articleControls.fontScale === scale}
                title={title}
                onClick={() => articleControls.onFontScaleChange(scale)}
                className={`inline-flex h-7 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-medium transition-colors ${
                  articleControls.fontScale === scale
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {shortLabel}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={
              articleControls.allCollapsed
                ? articleControls.onExpandAll
                : articleControls.onCollapseAll
            }
            className={plainToolbarButtonClass()}
            title={articleControls.allCollapsed ? '展开全部章节' : '折叠全部章节'}
          >
            {articleControls.allCollapsed ? (
              <ChevronsUpDown className="size-4" />
            ) : (
              <ChevronsDownUp className="size-4" />
            )}
          </button>
          <button
            type="button"
            onClick={articleControls.onCopyMarkdown}
            className={plainToolbarButtonClass()}
            title="复制讲义文本"
          >
            <Copy className="size-4" />
          </button>
        </>
      ) : (
        <>
          {/* Recovery tool for a blank canvas. Phones keep it too: a stranded PWA has
              no other way back, and the row wraps instead of scrolling a tool off. */}
          <button
            type="button"
            onClick={onRefreshHost}
            className={plainToolbarButtonClass()}
            title="刷新脑图"
          >
            <RefreshCw className="size-4" />
          </button>
          {onFitWholeTree ? (
            <button
              type="button"
              onClick={onFitWholeTree}
              className={plainToolbarButtonClass()}
              title="适应整树"
            >
              <Scan className="size-4" />
            </button>
          ) : null}
          {onFitSelectionBranch ? (
            <button
              type="button"
              onClick={onFitSelectionBranch}
              /* Branch-scoped fit needs a selected node first; on phone that costs a tap
                 the row cannot afford, so it yields to 适应整树 under sm. */
              className={plainToolbarButtonClass('max-sm:hidden')}
              title="适应当前分支"
            >
              <Focus className="size-4" />
            </button>
          ) : null}
          {onExpandSelectionSubtree ? (
            <button
              type="button"
              onClick={onExpandSelectionSubtree}
              className={plainToolbarButtonClass('max-sm:hidden')}
              title="展开本支整树"
            >
              <GitBranchPlus className="size-4" />
            </button>
          ) : null}
          {onExpandAllBranches ? (
            <button
              type="button"
              onClick={onExpandAllBranches}
              className={plainToolbarButtonClass()}
              title="展开全部"
            >
              <ChevronsUpDown className="size-4" />
            </button>
          ) : null}
          {onCollapseDeepBranches ? (
            <button
              type="button"
              onClick={onCollapseDeepBranches}
              className={plainToolbarButtonClass()}
              title="折叠深层"
            >
              <ChevronsDownUp className="size-4" />
            </button>
          ) : null}
        </>
      )}
      {showSystemFullscreenControl ? (
        <button
          type="button"
          onClick={handleSystemToggle}
          className={toolbarButtonClass(systemActive)}
          title={systemActive ? '退出系统全屏' : '进入系统全屏'}
        >
          {systemActive ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
      ) : null}
      <button
        type="button"
        onClick={handleWebpageToggle}
        className={toolbarButtonClass(webpageActive)}
        title={
          showSystemFullscreenControl
            ? webpageActive
              ? '退出网页全屏'
              : '进入网页全屏'
            : webpageActive
              ? '退出全屏'
              : '进入全屏'
        }
      >
        {webpageActive ? <Shrink className="size-4" /> : <Expand className="size-4" />}
      </button>
      {showHistoryControls ? <div className="mx-1 h-5 w-px shrink-0 bg-border" /> : null}
      {/* Read-only review has no history to offer; rendering two permanently
          disabled buttons was pure noise in the flip-card toolbar. */}
      {showHistoryControls && onUndo ? (
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className={plainToolbarButtonClass('disabled:opacity-30')}
          title="撤销"
        >
          <Undo2 className="size-4" />
        </button>
      ) : null}
      {showHistoryControls && onRedo ? (
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className={plainToolbarButtonClass('disabled:opacity-30')}
          title="重做"
        >
          <Redo2 className="size-4" />
        </button>
      ) : null}
      {centerContent ? (
        /* Hosts inject a wide progress widget here (freestyle: palace ladder). Its
           intrinsic min-width is ~230px, which on phone pushed the whole row 286px
           past the viewport and left the widget itself measuring 0 off-screen.
           Divider and slot hide together under sm so no orphan rule remains. */
        <div className="hidden min-w-0 flex-1 items-center gap-2 sm:flex">
          <div className="mx-1 h-5 w-px shrink-0 bg-border" />
          <div className="flex min-w-0 flex-1 items-center">{centerContent}</div>
        </div>
      ) : null}
    </div>
  )
}
