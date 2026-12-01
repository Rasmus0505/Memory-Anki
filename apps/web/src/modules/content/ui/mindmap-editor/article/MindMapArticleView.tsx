import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import {
  BookOpenText,
  LocateFixed,
  X,
} from 'lucide-react'
import type { MindMapEditorState } from '@/shared/api/contracts'
import type { MindMapCountBadge, MindMapNodeProgress } from '@/shared/ui/mindmap-canvas/adapter'
import { MindMapCanvasToolbar } from '@/shared/ui/mindmap-canvas/MindMapCanvasToolbar'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { ArticleEditableText } from './ArticleEditableText'
import { createArticleNodeRenderers } from './articleNodeRenderers'
import { cssEscape, FONT_SCALE_VARS } from './articleViewStyles'
import {
  readArticleFontScale,
  readArticleTocOpen,
  saveArticleFontScale,
  saveArticleTocOpen,
} from './articleReaderPreferences'
import {
  buildMindMapArticleMarkdown,
  buildMindMapArticleModel,
  type ArticleFontScale,
  type ArticleMasteryInfo,
  type ArticleStatusChip,
  type MindMapArticleNode,
} from './mindMapArticleModel'

export interface MindMapArticleViewProps {
  editorDoc: MindMapEditorState['editor_doc']
  scopeBranchUid?: string | null
  practiceModeActive?: boolean
  revealMap?: Record<string, 'hidden' | 'placeholder' | 'revealed'>
  highlightedNodeUids?: readonly string[]
  outlinedNodeUids?: readonly string[]
  mutedNodeUids?: readonly string[]
  statusChipsByNodeUid?: Record<string, ArticleStatusChip[]>
  countBadgeByNodeUid?: Record<string, MindMapCountBadge[]>
  nodeProgressByNodeUid?: Record<string, MindMapNodeProgress>
  masteryByNodeUid?: Record<string, ArticleMasteryInfo>
  selectedNodeId: string | null
  editingNodeId: string | null
  canEdit: boolean
  canUndo: boolean
  canRedo: boolean
  onUndo?: () => void
  onRedo?: () => void
  englishInteractionActive?: boolean
  onEnglishWordClick?: (word: string, event: ReactMouseEvent<HTMLElement>) => void
  showToolbar?: boolean
  flushChrome?: boolean
  toolbarContent?: ReactNode
  toolbarCenterContent?: ReactNode
  belowToolbarSlot?: ReactNode
  focusMode: boolean
  presentationMode?: 'embedded' | 'native' | 'viewport'
  showSystemFullscreenControl?: boolean
  onToggleSystemFullscreen?: () => void
  onToggleWebpageFullscreen?: () => void
  /** Initial or explicit locate target (e.g. from map selection or lookup dialog binding). */
  locateNodeUid?: string | null
  locateNonce?: number
  onSelectNode: (nodeUid: string) => void
  onActivateNode?: (nodeUid: string) => void
  onBeginEditNode?: (nodeUid: string) => void
  onCommitEditNode?: (nodeUid: string, nextText: string) => void
  onCancelEditNode?: () => void
  onDraftChange?: (nodeUid: string, draftText: string) => void
  onHighlightNode?: (nodeUid: string) => void
  onCountBadgeClick?: (nodeUid: string, kind?: MindMapCountBadge['kind']) => void
  onStatusChipClick?: (nodeUid: string, chipText: string) => void
  onActiveReadingNodeChange?: (nodeUid: string | null) => void
  onSwitchToMap: (focusNodeUid?: string | null) => void
  className?: string
}

const WIDE_CONTAINER_THRESHOLD = 840

export function MindMapArticleView({
  editorDoc,
  scopeBranchUid = null,
  practiceModeActive = false,
  revealMap,
  highlightedNodeUids,
  outlinedNodeUids,
  mutedNodeUids,
  statusChipsByNodeUid,
  countBadgeByNodeUid,
  nodeProgressByNodeUid,
  masteryByNodeUid,
  selectedNodeId,
  editingNodeId,
  canEdit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  englishInteractionActive = false,
  onEnglishWordClick,
  showToolbar = true,
  flushChrome = false,
  toolbarContent,
  toolbarCenterContent,
  belowToolbarSlot,
  focusMode,
  presentationMode = 'embedded',
  showSystemFullscreenControl = false,
  onToggleSystemFullscreen,
  onToggleWebpageFullscreen,
  locateNodeUid = null,
  locateNonce = 0,
  onSelectNode,
  onActivateNode,
  onBeginEditNode,
  onCommitEditNode,
  onCancelEditNode,
  onDraftChange,
  onHighlightNode,
  onCountBadgeClick,
  onStatusChipClick,
  onActiveReadingNodeChange,
  onSwitchToMap,
  className,
}: MindMapArticleViewProps) {
  const bodyHostRef = useRef<HTMLDivElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const activeReadingUidRef = useRef<string | null>(selectedNodeId ?? locateNodeUid ?? null)
  const [containerWidth, setContainerWidth] = useState(960)
  const [fontScale, setFontScale] = useState<ArticleFontScale>(readArticleFontScale)
  const [tocOpen, setTocOpen] = useState<boolean>(readArticleTocOpen)
  const [narrowTocOpen, setNarrowTocOpen] = useState(false)
  const [collapsedUids, setCollapsedUids] = useState<Set<string>>(() => new Set())
  const [activeTocUid, setActiveTocUid] = useState<string | null>(null)
  const [pulsingNodeUid, setPulsingNodeUid] = useState<string | null>(null)
  const [scrollProgress, setScrollProgress] = useState(0)

  const article = useMemo(
    () =>
      buildMindMapArticleModel(editorDoc, {
        scopeBranchUid,
        revealMap: practiceModeActive ? revealMap : undefined,
        highlightedNodeUids,
        outlinedNodeUids,
        mutedNodeUids,
        statusChipsByNodeUid,
        countBadgeByNodeUid,
        nodeProgressByNodeUid,
        masteryByNodeUid,
      }),
    [
      countBadgeByNodeUid,
      editorDoc,
      highlightedNodeUids,
      masteryByNodeUid,
      mutedNodeUids,
      nodeProgressByNodeUid,
      outlinedNodeUids,
      practiceModeActive,
      revealMap,
      scopeBranchUid,
      statusChipsByNodeUid,
    ],
  )

  const isWide = containerWidth >= WIDE_CONTAINER_THRESHOLD
  const hasToc = article.tocItems.length > 1
  const scale = FONT_SCALE_VARS[fontScale]

  useEffect(() => {
    const el = bodyHostRef.current
    if (!el) return
    const updateWidth = () => {
      const next = el.clientWidth
      if (next > 0) setContainerWidth(next)
    }
    updateWidth()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const updateReadingAnchor = useCallback(
    (uid: string | null) => {
      activeReadingUidRef.current = uid
      onActiveReadingNodeChange?.(uid)
    },
    [onActiveReadingNodeChange],
  )

  const handleFontScaleChange = useCallback((next: ArticleFontScale) => {
    setFontScale(next)
    saveArticleFontScale(next)
  }, [])

  const handleToggleToc = useCallback(() => {
    if (isWide) {
      setTocOpen((current) => {
        const next = !current
        saveArticleTocOpen(next)
        return next
      })
      return
    }
    setNarrowTocOpen((current) => !current)
  }, [isWide])

  const toggleCollapseNode = useCallback((uid: string) => {
    setCollapsedUids((current) => {
      const next = new Set(current)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }, [])

  const allSectionsCollapsed = useMemo(() => {
    if (article.collapsibleUids.length === 0) return false
    const topCollapsible = article.root.children
      .filter((section) => section.children.length > 0)
      .map((section) => section.uid)
    if (topCollapsible.length === 0) return false
    return topCollapsible.every((uid) => collapsedUids.has(uid))
  }, [article.collapsibleUids.length, article.root.children, collapsedUids])

  const handleExpandAll = useCallback(() => {
    setCollapsedUids(new Set())
  }, [])

  const handleCollapseAll = useCallback(() => {
    const topCollapsible = article.root.children
      .filter((section) => section.children.length > 0)
      .map((section) => section.uid)
    setCollapsedUids(new Set(topCollapsible))
  }, [article.root.children])

  const handleCopyMarkdown = useCallback(async () => {
    const markdown = buildMindMapArticleMarkdown(article)
    if (!markdown) {
      toast.error('当前导图还没有可复制的内容。')
      return
    }
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('当前环境不支持写入剪贴板。')
      }
      await navigator.clipboard.writeText(markdown)
      toast.success('已复制精排讲义文本（Markdown 格式）。')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '复制讲义失败。')
    }
  }, [article])

  const scrollToArticleNode = useCallback(
    (uid: string, behavior: ScrollBehavior = 'smooth') => {
      const ancestors = article.ancestorMap[uid] ?? []
      if (ancestors.length > 0) {
        setCollapsedUids((current) => {
          let changed = false
          const next = new Set(current)
          for (const ancestorUid of ancestors) {
            if (next.delete(ancestorUid)) changed = true
          }
          return changed ? next : current
        })
      }
      setPulsingNodeUid(uid)
      updateReadingAnchor(uid)
      const performScroll = () => {
        const scroller = scrollContainerRef.current
        if (!scroller) return
        const target = scroller.querySelector<HTMLElement>(
          `[data-article-node-uid="${cssEscape(uid)}"]`,
        )
        if (!target) return
        if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior, block: 'center' })
        }
      }
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(performScroll)
        })
      } else {
        performScroll()
      }
    },
    [article.ancestorMap, updateReadingAnchor],
  )

  // Clear pulse indicator cleanly after animation settles.
  useEffect(() => {
    if (!pulsingNodeUid) return
    const timer = window.setTimeout(() => setPulsingNodeUid(null), 1800)
    return () => window.clearTimeout(timer)
  }, [pulsingNodeUid])

  // Locate target node on entry or whenever host emits a focus request.
  const lastLocatedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    const candidate = locateNodeUid || highlightedNodeUids?.[0] || null
    if (!candidate || !article.nodeByUid[candidate]) return
    const key = `${candidate}:${locateNonce}`
    if (lastLocatedKeyRef.current === key) return
    lastLocatedKeyRef.current = key
    scrollToArticleNode(candidate, locateNonce > 0 ? 'smooth' : 'auto')
  }, [article.nodeByUid, highlightedNodeUids, locateNodeUid, locateNonce, scrollToArticleNode])

  // Track reading progress + active section while scrolling.
  const handleScroll = useCallback(() => {
    const scroller = scrollContainerRef.current
    if (!scroller) return
    const maxScroll = scroller.scrollHeight - scroller.clientHeight
    setScrollProgress(maxScroll > 4 ? Math.min(1, Math.max(0, scroller.scrollTop / maxScroll)) : 0)

    const scrollerRect = scroller.getBoundingClientRect()
    const thresholdY = scrollerRect.top + Math.min(140, scrollerRect.height * 0.28)
    const sectionNodes = Array.from(
      scroller.querySelectorAll<HTMLElement>('[data-article-toc-target="true"]'),
    )
    let currentToc: string | null = null
    for (const el of sectionNodes) {
      const rect = el.getBoundingClientRect()
      if (rect.top <= thresholdY) {
        currentToc = el.dataset.articleNodeUid ?? null
      } else {
        break
      }
    }
    if (!currentToc && sectionNodes.length > 0) {
      currentToc = sectionNodes[0]?.dataset.articleNodeUid ?? null
    }
    if (currentToc) {
      setActiveTocUid(currentToc)
      if (!selectedNodeId) {
        updateReadingAnchor(currentToc)
      }
    }
  }, [selectedNodeId, updateReadingAnchor])

  const handleNodeSelectClick = useCallback(
    (node: MindMapArticleNode, event: ReactMouseEvent) => {
      event.stopPropagation()
      updateReadingAnchor(node.uid)
      onSelectNode(node.uid)
      if (practiceModeActive || node.revealState === 'placeholder') {
        onActivateNode?.(node.uid)
      }
    },
    [onActivateNode, onSelectNode, practiceModeActive, updateReadingAnchor],
  )

  const handleNodeDoubleClick = useCallback(
    (node: MindMapArticleNode, event: ReactMouseEvent) => {
      if (!canEdit || node.revealState === 'placeholder') return
      event.stopPropagation()
      updateReadingAnchor(node.uid)
      onBeginEditNode?.(node.uid)
    },
    [canEdit, onBeginEditNode, updateReadingAnchor],
  )

  const { renderNode, renderNodeMeta, renderHoverActions, nodeHighlightClasses } = createArticleNodeRenderers({
    scale,
    selectedNodeId,
    editingNodeId,
    pulsingNodeUid,
    collapsedUids,
    canEdit,
    englishInteractionActive,
    onEnglishWordClick,
    onBeginEditNode,
    onCommitEditNode,
    onCancelEditNode,
    onDraftChange,
    onHighlightNode,
    onCountBadgeClick,
    onStatusChipClick,
    onSwitchToMap,
    updateReadingAnchor,
    toggleCollapseNode,
    handleNodeSelectClick,
    handleNodeDoubleClick,
  })

  const renderTocList = (onPickAfter?: () => void) => (
    <nav aria-label="讲义目录" className="space-y-0.5">
      {article.tocItems.map((item) => {
        const active = activeTocUid === item.uid
        return (
          <button
            key={item.uid}
            type="button"
            onClick={() => {
              setActiveTocUid(item.uid)
              scrollToArticleNode(item.uid, 'smooth')
              onPickAfter?.()
            }}
            className={cn(
              'flex w-full items-baseline gap-1.5 rounded-md px-2 py-1.5 text-left transition-colors',
              item.depth === 1 ? 'text-[13px] font-medium' : 'pl-5 text-xs',
              active
                ? 'bg-primary-soft text-primary font-medium'
                : 'text-muted-foreground hover:bg-muted/80 hover:text-foreground',
            )}
          >
            {item.number ? (
              <span className="shrink-0 font-[var(--font-display)] text-[11px] tabular-nums opacity-70">
                {item.number}
              </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            {item.hasHighlightInSubtree ? (
              <span
                className="size-1.5 shrink-0 rounded-[2px] bg-primary"
                title="包含关联定位点"
              />
            ) : null}
          </button>
        )
      })}
    </nav>
  )

  return (
    <div
      data-testid="mindmap-article-frame"
      className={cn(
        'mindmap-article-surface relative flex h-full min-h-[360px] min-w-0 flex-col overflow-hidden bg-background text-foreground',
        !flushChrome && 'rounded-2xl border border-border shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {showToolbar ? (
        <MindMapCanvasToolbar
          focusMode={focusMode}
          presentationMode={presentationMode}
          showSystemFullscreenControl={showSystemFullscreenControl}
          canUndo={canUndo}
          canRedo={canRedo}
          showHistoryControls={canEdit && Boolean(onUndo || onRedo)}
          leadingContent={toolbarContent}
          centerContent={toolbarCenterContent}
          viewMode="article"
          onViewModeChange={(nextMode) => {
            if (nextMode === 'map') {
              onSwitchToMap(selectedNodeId ?? activeReadingUidRef.current)
            }
          }}
          articleControls={{
            tocOpen: isWide ? tocOpen : narrowTocOpen,
            hasToc,
            onToggleToc: handleToggleToc,
            fontScale,
            onFontScaleChange: handleFontScaleChange,
            allCollapsed: allSectionsCollapsed,
            onExpandAll: handleExpandAll,
            onCollapseAll: handleCollapseAll,
            onCopyMarkdown: () => {
              void handleCopyMarkdown()
            },
          }}
          onRefreshHost={() => {
            scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onToggleSystemFullscreen={onToggleSystemFullscreen}
          onToggleWebpageFullscreen={onToggleWebpageFullscreen}
          onUndo={onUndo}
          onRedo={onRedo}
        />
      ) : null}

      {belowToolbarSlot}

      {/* Razor-thin reading progress hairline */}
      <div className="h-[2px] w-full shrink-0 bg-border/40" aria-hidden>
        <div
          className="h-full bg-primary/75 transition-[width] duration-150 ease-out"
          style={{ width: `${Math.round(scrollProgress * 100)}%` }}
        />
      </div>

      <div ref={bodyHostRef} className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop left TOC rail */}
        {isWide && hasToc && tocOpen ? (
          <aside
            aria-label="讲义章节目录"
            className="flex w-56 shrink-0 flex-col border-r border-border/80 bg-card/60"
          >
            <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
              <span className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground">
                <BookOpenText className="size-3.5" aria-hidden />
                <span>目录</span>
              </span>
              <span className="text-[11px] tabular-nums text-muted-foreground/80">
                {article.sectionCount} 节
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
              {renderTocList()}
            </div>
          </aside>
        ) : null}

        {/* Narrow-viewport / lookup-dialog slide-over TOC drawer */}
        {!isWide && hasToc && narrowTocOpen ? (
          <div className="absolute inset-0 z-30 flex">
            <aside
              aria-label="讲义章节目录"
              className="flex h-full w-[min(260px,82%)] flex-col border-r border-border bg-card shadow-[var(--shadow-floating)]"
            >
              <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <BookOpenText className="size-3.5 text-primary" aria-hidden />
                  <span>目录 · {article.sectionCount} 节</span>
                </span>
                <button
                  type="button"
                  onClick={() => setNarrowTocOpen(false)}
                  aria-label="关闭目录"
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                {renderTocList(() => setNarrowTocOpen(false))}
              </div>
            </aside>
            <button
              type="button"
              aria-label="关闭目录遮罩"
              onClick={() => setNarrowTocOpen(false)}
              className="min-w-0 flex-1 bg-foreground/20 backdrop-blur-[1px]"
            />
          </div>
        ) : null}

        {/* Main scrollable manuscript reading pane */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          data-testid="mindmap-article-scroll"
          className="mindmap-article-scroll min-h-0 min-w-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6"
        >
          <article
            className={cn(
              'mindmap-article-sheet mx-auto w-full max-w-[760px]',
              isWide
                ? 'rounded-xl border border-border/75 bg-card px-8 py-8 shadow-[var(--shadow-card)] sm:px-11 sm:py-10'
                : 'rounded-xl border border-border/65 bg-card px-4 py-5 shadow-[var(--shadow-soft)] sm:px-7 sm:py-7',
            )}
          >
            {/* Editorial Document Header */}
            <header
              data-article-node-uid={article.root.uid}
              onClick={(event) => handleNodeSelectClick(article.root, event)}
              onDoubleClick={(event) => handleNodeDoubleClick(article.root, event)}
              className={cn(
                'group/node border-b border-border/80 pb-5',
                nodeHighlightClasses(article.root),
                'px-2 pt-1 -mx-2',
              )}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                  <span>{article.sectionCount} 个主干章节</span>
                  <span aria-hidden>·</span>
                  <span>{article.totalNodeCount} 个知识点</span>
                  <span aria-hidden>·</span>
                  <span>约 {article.totalCharCount} 字</span>
                </div>
                {canEdit ? (
                  <span className="text-[11px] text-muted-foreground/80">
                    双击任意段落可就地修改
                  </span>
                ) : null}
              </div>

              <div className="flex items-start gap-2">
                <h1
                  className={cn(
                    'min-w-0 flex-1 font-[var(--font-display)] font-semibold tracking-[0.01em] text-foreground',
                    scale.title,
                  )}
                >
                  <ArticleEditableText
                    nodeUid={article.root.uid}
                    plainText={article.root.plainText}
                    storedText={article.root.storedText}
                    isRichText={article.root.isRichText}
                    editing={editingNodeId === article.root.uid}
                    canEdit={canEdit}
                    englishInteractionActive={englishInteractionActive}
                    onEnglishWordClick={onEnglishWordClick}
                    onCommit={(uid, text) => onCommitEditNode?.(uid, text)}
                    onCancel={() => onCancelEditNode?.()}
                    onDraftChange={onDraftChange}
                  />
                  {renderNodeMeta(article.root)}
                </h1>
                {renderHoverActions(article.root)}
              </div>

              {article.root.noteLines.length > 0 ? (
                <div className="mt-3 rounded-lg border border-border/65 bg-background/70 px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground">
                  {article.root.noteLines.map((line, index) => (
                    <p key={index} className={index > 0 ? 'mt-1' : undefined}>
                      {line}
                    </p>
                  ))}
                </div>
              ) : null}
            </header>

            {/* Body sections */}
            {article.root.children.length > 0 ? (
              <div className="mt-5">
                {article.root.children.map((section, index) => renderNode(section, index))}
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-muted-foreground">
                当前思维导图还没有子分支内容。
              </div>
            )}

            {/* Quiet end-of-handout colophon */}
            <footer className="mt-10 flex items-center justify-between border-t border-border/60 pt-4 text-xs text-muted-foreground">
              <span>讲义完 · 按 Alt+R 可随时切回脑图</span>
              <button
                type="button"
                onClick={() => onSwitchToMap(selectedNodeId ?? activeReadingUidRef.current)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary-soft"
              >
                <LocateFixed className="size-3.5" aria-hidden />
                <span>返回脑图视图</span>
              </button>
            </footer>
          </article>
        </div>
      </div>
    </div>
  )
}
