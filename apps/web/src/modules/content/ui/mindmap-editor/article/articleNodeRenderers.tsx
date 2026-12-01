import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { ChevronDown, ChevronRight, Eye, Highlighter, LocateFixed, Pencil } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { ArticleEditableText } from './ArticleEditableText'
import { masteryDotTone, statusChipStyle, type FONT_SCALE_VARS } from './articleViewStyles'
import type { MindMapArticleNode } from './mindMapArticleModel'
import type { MindMapArticleViewProps } from './MindMapArticleView'

type SharedViewProps = Pick<
  MindMapArticleViewProps,
  | 'selectedNodeId'
  | 'editingNodeId'
  | 'canEdit'
  | 'onEnglishWordClick'
  | 'onBeginEditNode'
  | 'onCommitEditNode'
  | 'onCancelEditNode'
  | 'onDraftChange'
  | 'onHighlightNode'
  | 'onCountBadgeClick'
  | 'onStatusChipClick'
  | 'onSwitchToMap'
>

export interface ArticleNodeRenderContext extends SharedViewProps {
  scale: (typeof FONT_SCALE_VARS)[keyof typeof FONT_SCALE_VARS]
  pulsingNodeUid: string | null
  collapsedUids: ReadonlySet<string>
  englishInteractionActive: boolean
  updateReadingAnchor: (uid: string | null) => void
  toggleCollapseNode: (uid: string) => void
  handleNodeSelectClick: (node: MindMapArticleNode, event: ReactMouseEvent) => void
  handleNodeDoubleClick: (node: MindMapArticleNode, event: ReactMouseEvent) => void
}

/** 讲义正文里一个知识点节点的渲染（章节 / 小节 / 导语 / 段落 / 要点五种样式）。 */
export function createArticleNodeRenderers(context: ArticleNodeRenderContext) {
  const {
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
  } = context

  const renderNodeMeta = (node: MindMapArticleNode) => {
    const dot = masteryDotTone(node.mastery)
    const hasMeta =
      Boolean(dot) ||
      Boolean(node.markColor) ||
      node.statusChips.length > 0 ||
      node.countBadges.length > 0 ||
      Boolean(node.progress && node.progress.total > 0)
    if (!hasMeta) return null

    return (
      <span className="ml-2 inline-flex flex-wrap items-center gap-1 align-middle">
        {node.markColor ? (
          <span
            className="inline-block size-2 rounded-[2px] border border-foreground/15"
            style={{ backgroundColor: node.markColor }}
            title="卡片标记色"
            aria-hidden
          />
        ) : null}
        {dot ? (
          <span
            className={cn('inline-block size-2 rounded-[2px]', dot.className)}
            title={dot.title}
          />
        ) : null}
        {node.statusChips.map((chip, index) =>
          onStatusChipClick ? (
            <button
              key={`${chip.text}-${index}`}
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onStatusChipClick(node.uid, chip.text)
              }}
              className={cn(
                'inline-flex h-[18px] items-center rounded-[4px] border px-1.5 text-[11px] font-medium leading-none transition-opacity hover:opacity-85',
                statusChipStyle(chip),
              )}
            >
              {chip.text}
            </button>
          ) : (
            <span
              key={`${chip.text}-${index}`}
              className={cn(
                'inline-flex h-[18px] items-center rounded-[4px] border px-1.5 text-[11px] font-medium leading-none',
                statusChipStyle(chip),
              )}
            >
              {chip.text}
            </span>
          ),
        )}
        {node.countBadges.map((badge, index) => (
          <button
            key={`${badge.kind ?? 'q'}-${badge.text}-${index}`}
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onCountBadgeClick?.(node.uid, badge.kind)
            }}
            title={badge.title || badge.text}
            className="inline-flex h-[18px] items-center gap-0.5 rounded-[4px] border border-primary/25 bg-primary-soft/75 px-1.5 font-sans text-[11px] font-medium tabular-nums text-primary transition-colors hover:bg-primary-soft"
          >
            <span>{badge.text}</span>
          </button>
        ))}
        {node.progress && node.progress.total > 0 ? (
          <span
            className="inline-flex h-[18px] items-center rounded-[4px] border border-border/80 bg-muted/70 px-1.5 text-[11px] tabular-nums text-muted-foreground"
            title={`题目进度 ${node.progress.count}/${node.progress.total}`}
          >
            {node.progress.count}/{node.progress.total}
          </span>
        ) : null}
      </span>
    )
  }

  const renderHoverActions = (node: MindMapArticleNode) => {
    if (editingNodeId === node.uid || node.revealState === 'placeholder') return null
    return (
      <span
        className="ml-auto inline-flex shrink-0 items-center gap-0.5 pl-2 opacity-0 transition-opacity duration-150 group-hover/node:opacity-100 group-focus-within/node:opacity-100 max-sm:opacity-100"
        onClick={(event) => event.stopPropagation()}
      >
        {canEdit ? (
          <>
            <button
              type="button"
              onClick={() => {
                updateReadingAnchor(node.uid)
                onBeginEditNode?.(node.uid)
              }}
              title="编辑文字"
              aria-label={`编辑「${node.plainText}」`}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Pencil className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => {
                updateReadingAnchor(node.uid)
                onHighlightNode?.(node.uid)
              }}
              title="整段标为黄色重点"
              aria-label={`标黄重点「${node.plainText}」`}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-warning-soft hover:text-warning-strong"
            >
              <Highlighter className="size-3.5" aria-hidden />
            </button>
          </>
        ) : null}
        <button
          type="button"
          onClick={() => {
            updateReadingAnchor(node.uid)
            onSwitchToMap(node.uid)
          }}
          title="在脑图中定位此节点"
          aria-label={`在脑图中定位「${node.plainText}」`}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary-soft hover:text-primary"
        >
          <LocateFixed className="size-3.5" aria-hidden />
        </button>
      </span>
    )
  }

  const renderNoteBlock = (node: MindMapArticleNode) => {
    if (node.noteLines.length === 0 || node.revealState === 'placeholder') return null
    return (
      <div
        className={cn(
          'mt-1.5 border-l-2 border-border pl-3 text-muted-foreground',
          scale.note,
        )}
      >
        {node.noteLines.map((line, index) => (
          <p key={index} className={index > 0 ? 'mt-1' : undefined}>
            {index === 0 ? (
              <span className="mr-1.5 text-[11px] font-medium tracking-wide text-muted-foreground/80">
                旁注
              </span>
            ) : null}
            {line}
          </p>
        ))}
      </div>
    )
  }

  const renderConcealedBlock = (node: MindMapArticleNode) => (
    <button
      type="button"
      onClick={(event) => handleNodeSelectClick(node, event)}
      className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-primary/40 bg-primary-soft/50 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft"
    >
      <Eye className="size-3.5" aria-hidden />
      <span>点击揭晓知识点</span>
    </button>
  )

  const nodeHighlightClasses = (node: MindMapArticleNode) => {
    const isSelected = selectedNodeId === node.uid
    const isPulsing = pulsingNodeUid === node.uid
    return cn(
      'rounded-lg transition-colors duration-150',
      node.muted && 'opacity-55',
      node.highlighted && 'bg-primary-soft/65 ring-1 ring-primary/30',
      !node.highlighted && node.outlined && 'ring-1 ring-success/40 bg-success-soft/30',
      isSelected && !node.highlighted && 'bg-muted/75 ring-1 ring-border',
      isPulsing && 'mindmap-article-locate-pulse',
    )
  }

  const renderNode = (node: MindMapArticleNode, depthIndex: number): ReactNode => {
    const isEditing = editingNodeId === node.uid
    const isCollapsed = collapsedUids.has(node.uid)
    const isConcealed = node.revealState === 'placeholder'

    if (node.presentation === 'section') {
      return (
        <section
          key={node.uid}
          data-article-node-uid={node.uid}
          data-article-toc-target="true"
          className={cn(
            depthIndex > 0 ? `border-t border-border/75 ${scale.sectionGap}` : 'mt-2',
          )}
        >
          <div
            onClick={(event) => handleNodeSelectClick(node, event)}
            onDoubleClick={(event) => handleNodeDoubleClick(node, event)}
            className={cn(
              'group/node -mx-2 flex items-start gap-2 px-2 py-1.5',
              nodeHighlightClasses(node),
            )}
          >
            {node.children.length > 0 ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  toggleCollapseNode(node.uid)
                }}
                aria-expanded={!isCollapsed}
                aria-label={isCollapsed ? `展开「${node.plainText}」` : `收起「${node.plainText}」`}
                className="mt-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {isCollapsed ? (
                  <ChevronRight className="size-4" aria-hidden />
                ) : (
                  <ChevronDown className="size-4" aria-hidden />
                )}
              </button>
            ) : (
              <span className="mt-2.5 ml-1.5 mr-1 inline-block size-1.5 shrink-0 rounded-[2px] bg-primary/70" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                {node.displayNumber ? (
                  <span
                    className="shrink-0 font-[var(--font-display)] text-[0.82em] font-semibold tabular-nums text-primary/80"
                    aria-hidden
                  >
                    {node.displayNumber}
                  </span>
                ) : null}
                <h2
                  className={cn(
                    'min-w-0 flex-1 font-[var(--font-display)] font-semibold tracking-[0.01em] text-foreground',
                    scale.section,
                  )}
                >
                  {isConcealed ? (
                    renderConcealedBlock(node)
                  ) : (
                    <>
                      <ArticleEditableText
                        nodeUid={node.uid}
                        plainText={node.plainText}
                        storedText={node.storedText}
                        isRichText={node.isRichText}
                        editing={isEditing}
                        canEdit={canEdit}
                        englishInteractionActive={englishInteractionActive}
                        onEnglishWordClick={onEnglishWordClick}
                        onCommit={(uid, text) => onCommitEditNode?.(uid, text)}
                        onCancel={() => onCancelEditNode?.()}
                        onDraftChange={onDraftChange}
                      />
                      {renderNodeMeta(node)}
                    </>
                  )}
                </h2>
              </div>
              {node.highlighted ? (
                <span className="mt-1 inline-flex items-center rounded-[4px] bg-primary/12 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                  关联定位点
                </span>
              ) : null}
              {renderNoteBlock(node)}
            </div>
            {renderHoverActions(node)}
          </div>

          {node.children.length > 0 ? (
            isCollapsed ? (
              <button
                type="button"
                onClick={() => toggleCollapseNode(node.uid)}
                className="ml-8 mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/45 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ChevronRight className="size-3.5" aria-hidden />
                <span>已收起 {node.descendantCount} 条知识点，点击展开</span>
              </button>
            ) : (
              <div className="mt-2.5 space-y-2.5 pl-4 sm:pl-6">
                {node.children.map((child, idx) => renderNode(child, idx))}
              </div>
            )
          ) : null}
        </section>
      )
    }

    if (node.presentation === 'subsection') {
      return (
        <div
          key={node.uid}
          data-article-node-uid={node.uid}
          data-article-toc-target="true"
          className={cn(depthIndex > 0 ? 'pt-2.5' : 'pt-0.5')}
        >
          <div
            onClick={(event) => handleNodeSelectClick(node, event)}
            onDoubleClick={(event) => handleNodeDoubleClick(node, event)}
            className={cn(
              'group/node -mx-2 flex items-start gap-1.5 px-2 py-1',
              nodeHighlightClasses(node),
            )}
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                toggleCollapseNode(node.uid)
              }}
              aria-expanded={!isCollapsed}
              aria-label={isCollapsed ? `展开「${node.plainText}」` : `收起「${node.plainText}」`}
              className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {isCollapsed ? (
                <ChevronRight className="size-3.5" aria-hidden />
              ) : (
                <ChevronDown className="size-3.5" aria-hidden />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <h3
                className={cn(
                  'font-[var(--font-display)] font-semibold text-foreground',
                  scale.subsection,
                )}
              >
                {isConcealed ? (
                  renderConcealedBlock(node)
                ) : (
                  <>
                    <ArticleEditableText
                      nodeUid={node.uid}
                      plainText={node.plainText}
                      storedText={node.storedText}
                      isRichText={node.isRichText}
                      editing={isEditing}
                      canEdit={canEdit}
                      englishInteractionActive={englishInteractionActive}
                      onEnglishWordClick={onEnglishWordClick}
                      onCommit={(uid, text) => onCommitEditNode?.(uid, text)}
                      onCancel={() => onCancelEditNode?.()}
                      onDraftChange={onDraftChange}
                    />
                    {renderNodeMeta(node)}
                  </>
                )}
              </h3>
              {renderNoteBlock(node)}
            </div>
            {renderHoverActions(node)}
          </div>

          {isCollapsed ? (
            <button
              type="button"
              onClick={() => toggleCollapseNode(node.uid)}
              className="ml-6 mt-1 inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronRight className="size-3" aria-hidden />
              <span>展开 {node.descendantCount} 项</span>
            </button>
          ) : (
            <div className="mt-1.5 space-y-1.5 border-l border-border/75 pl-4 ml-2.5">
              {node.children.map((child, idx) => renderNode(child, idx))}
            </div>
          )}
        </div>
      )
    }

    if (node.presentation === 'lead') {
      const capIndent = node.depth >= 5
      return (
        <div
          key={node.uid}
          data-article-node-uid={node.uid}
          className="pt-1"
        >
          <div
            onClick={(event) => handleNodeSelectClick(node, event)}
            onDoubleClick={(event) => handleNodeDoubleClick(node, event)}
            className={cn(
              'group/node -mx-2 flex items-start gap-2 px-2 py-1',
              nodeHighlightClasses(node),
            )}
          >
            <span
              className="mt-[0.58em] inline-block size-1.5 shrink-0 rounded-[2px] bg-primary/70"
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <div className={cn('font-semibold text-foreground', scale.lead)}>
                {isConcealed ? (
                  renderConcealedBlock(node)
                ) : (
                  <>
                    <ArticleEditableText
                      nodeUid={node.uid}
                      plainText={node.plainText}
                      storedText={node.storedText}
                      isRichText={node.isRichText}
                      editing={isEditing}
                      canEdit={canEdit}
                      englishInteractionActive={englishInteractionActive}
                      onEnglishWordClick={onEnglishWordClick}
                      onCommit={(uid, text) => onCommitEditNode?.(uid, text)}
                      onCancel={() => onCancelEditNode?.()}
                      onDraftChange={onDraftChange}
                    />
                    {renderNodeMeta(node)}
                  </>
                )}
              </div>
              {renderNoteBlock(node)}
            </div>
            {renderHoverActions(node)}
          </div>
          {node.children.length > 0 ? (
            <div
              className={cn(
                'mt-1 space-y-1 border-l border-border/65',
                capIndent ? 'ml-1.5 pl-3' : 'ml-2 pl-4',
              )}
            >
              {node.children.map((child, idx) => renderNode(child, idx))}
            </div>
          ) : null}
        </div>
      )
    }

    if (node.presentation === 'paragraph') {
      return (
        <div
          key={node.uid}
          data-article-node-uid={node.uid}
          onClick={(event) => handleNodeSelectClick(node, event)}
          onDoubleClick={(event) => handleNodeDoubleClick(node, event)}
          className={cn(
            'group/node -mx-2 flex items-start gap-2 px-2 py-1',
            nodeHighlightClasses(node),
          )}
        >
          <div className="min-w-0 flex-1">
            <p className={cn('text-foreground/92', scale.body)}>
              {isConcealed ? (
                renderConcealedBlock(node)
              ) : (
                <>
                  <ArticleEditableText
                    nodeUid={node.uid}
                    plainText={node.plainText}
                    storedText={node.storedText}
                    isRichText={node.isRichText}
                    editing={isEditing}
                    canEdit={canEdit}
                    englishInteractionActive={englishInteractionActive}
                    onEnglishWordClick={onEnglishWordClick}
                    onCommit={(uid, text) => onCommitEditNode?.(uid, text)}
                    onCancel={() => onCancelEditNode?.()}
                    onDraftChange={onDraftChange}
                  />
                  {renderNodeMeta(node)}
                </>
              )}
            </p>
            {renderNoteBlock(node)}
          </div>
          {renderHoverActions(node)}
        </div>
      )
    }

    // Bullet item (concise key point)
    return (
      <div
        key={node.uid}
        data-article-node-uid={node.uid}
        onClick={(event) => handleNodeSelectClick(node, event)}
        onDoubleClick={(event) => handleNodeDoubleClick(node, event)}
        className={cn(
          'group/node -mx-2 flex items-start gap-2.5 px-2 py-1',
          nodeHighlightClasses(node),
        )}
      >
        <span
          className="mt-[0.68em] inline-block size-1.5 shrink-0 rounded-[2px] bg-muted-foreground/55"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className={cn('text-foreground/92', scale.body)}>
            {isConcealed ? (
              renderConcealedBlock(node)
            ) : (
              <>
                <ArticleEditableText
                  nodeUid={node.uid}
                  plainText={node.plainText}
                  storedText={node.storedText}
                  isRichText={node.isRichText}
                  editing={isEditing}
                  canEdit={canEdit}
                  englishInteractionActive={englishInteractionActive}
                  onEnglishWordClick={onEnglishWordClick}
                  onCommit={(uid, text) => onCommitEditNode?.(uid, text)}
                  onCancel={() => onCancelEditNode?.()}
                  onDraftChange={onDraftChange}
                />
                {renderNodeMeta(node)}
              </>
            )}
          </div>
          {renderNoteBlock(node)}
        </div>
        {renderHoverActions(node)}
      </div>
    )
  }

  return { renderNode, renderNodeMeta, renderHoverActions, nodeHighlightClasses }
}
