import { useRef, useState, type ReactNode } from 'react'
import { clickJellySubmit, digitIndex, letterIndex, useJellyKeyboard } from './useJellyKeyboard'
import { Check, X } from 'lucide-react'
import type { PalaceQuizQuestion, PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { AnswerDurationBubbleOptions } from './answerDurationBubble'
import type { QuizRuntimeState } from '../model/quizRuntime'

export interface JellyBlockProps {
  question: PalaceQuizQuestion | PalaceQuizQuestionDraft
  currentState: QuizRuntimeState
  compact: boolean
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  showDuration: (anchor: Element | null, options?: AnswerDurationBubbleOptions) => void
  answerFeedback: (
    correct: boolean,
    placement: NonNullable<AnswerDurationBubbleOptions['placement']>,
  ) => { correct: boolean; placement: NonNullable<AnswerDurationBubbleOptions['placement']> }
  renderResolvedFeedback: (correct: boolean | undefined, analysis: string, compact: boolean) => ReactNode
}

function moveItem(ids: string[], index: number, direction: -1 | 1) {
  const next = [...ids]
  const targetIndex = index + direction
  if (targetIndex < 0 || targetIndex >= next.length) return next
  const [item] = next.splice(index, 1)
  next.splice(targetIndex, 0, item)
  return next
}

function buildInitialOrderingIds(question: PalaceQuizQuestion | PalaceQuizQuestionDraft) {
  const ids = (question.answer_payload.items || []).map((item) => item.id)
  if (ids.length <= 2) return [...ids].reverse()
  return [ids[1], ids[0], ...ids.slice(2)]
}

export function MatchingJellyBlock({
  question,
  currentState,
  compact,
  onStateChange,
  showDuration,
  answerFeedback,
  renderResolvedFeedback,
}: JellyBlockProps) {
  const pairs = question.answer_payload.pairs || []
  const selectedLeftId = currentState.selectedLeftId || null
  const matchingPairs = currentState.matchingPairs || {}
  const rightItems = [...pairs].reverse()
  const pairIndexByLeft = new Map(pairs.map((p, idx) => [p.left_id, idx]))
  const pairedCount = pairs.filter((p) => Boolean(matchingPairs[p.left_id])).length
  const leftByRight = new Map<string, string>()
  for (const [lid, rid] of Object.entries(matchingPairs)) {
    if (rid) leftByRight.set(rid, lid)
  }

  // 键盘与点选等价：数字选左侧第 N 项，字母选右侧第 N 项（A = 第一项）完成配对，Enter 提交。
  const rootRef = useRef<HTMLDivElement | null>(null)
  useJellyKeyboard(!currentState.resolved, rootRef, (event, root) => {
    const digit = digitIndex(event.key)
    if (digit != null) {
      const left = root.querySelector<HTMLButtonElement>(`[data-jelly-left="${digit}"]`)
      if (!left || left.disabled) return false
      left.click()
      return true
    }
    const letter = letterIndex(event.key)
    if (letter != null && selectedLeftId) {
      const right = root.querySelector<HTMLButtonElement>(`[data-jelly-right="${letter}"]`)
      if (!right || right.disabled) return false
      right.click()
      return true
    }
    if (event.key === 'Enter') return clickJellySubmit(root)
    return false
  })

  return (
    <div ref={rootRef} className="space-y-3" data-quiz-question-interaction="matching">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>先点左边，再点右边配成一对<span className="hidden lg:inline">（数字选左 · 字母选右 · Enter 提交）</span></span>
        <span className="tabular-nums">已连 {pairedCount}/{pairs.length}</span>
      </div>
      <div data-feel-match="">
        <div data-feel-match-col="">
          <span>条目</span>
          {pairs.map((pair, idx) => {
            const linkedRightId = matchingPairs[pair.left_id]
            const isSelected = selectedLeftId === pair.left_id
            const isRightPair = currentState.resolved && linkedRightId === pair.right_id
            const isWrongPair = currentState.resolved && linkedRightId !== pair.right_id
            const toneClass = linkedRightId ? `ma-pair-tone-${idx % 6}` : ''
            return (
              <button
                key={pair.left_id}
                type="button"
                data-jelly-left={idx}
                data-feel-picked={!currentState.resolved && isSelected ? 'true' : undefined}
                data-pair-tone={!currentState.resolved && !isSelected && linkedRightId ? idx % 6 : undefined}
                data-feel-verdict={isRightPair ? 'ok' : isWrongPair ? 'bad' : undefined}
                aria-label={pair.left}
                disabled={currentState.resolved}
                onClick={() => {
                  if (linkedRightId && !isSelected) {
                    onStateChange((current) => {
                      const nextPairs = { ...(current.matchingPairs || {}) }
                      delete nextPairs[pair.left_id]
                      return { ...current, matchingPairs: nextPairs, selectedLeftId: pair.left_id }
                    })
                    return
                  }
                  onStateChange((current) => ({
                    ...current,
                    selectedLeftId: isSelected ? null : pair.left_id,
                  }))
                }}
                className={cn(
                  'ma-jelly-chip flex w-full items-start gap-2 rounded-2xl border px-3 py-2.5 text-left text-sm font-medium',
                  !currentState.resolved && isSelected && 'border-primary bg-primary-soft ring-2 ring-primary/30',
                  !currentState.resolved && !isSelected && linkedRightId && toneClass,
                  !currentState.resolved && !isSelected && !linkedRightId && 'border-border/70 bg-background/80 hover:border-primary/40',
                  isRightPair && 'border-success/50 bg-success-soft text-success-strong',
                  isWrongPair && 'border-destructive/50 bg-danger-soft text-danger-strong',
                )}
              >
                <span aria-hidden="true" data-feel-badge="">{idx + 1}</span>
                <span className="min-w-0 flex-1">{pair.left}</span>
                {isRightPair ? <Check className="size-4 shrink-0 self-center" /> : isWrongPair ? <X className="size-4 shrink-0 self-center" /> : null}
              </button>
            )
          })}
        </div>
        <div data-feel-match-col="">
          <span>对应</span>
          {rightItems.map((pair, rIdx) => {
            const ownerLeftId = leftByRight.get(pair.right_id)
            const ownerIdx = ownerLeftId != null ? pairIndexByLeft.get(ownerLeftId) : undefined
            const toneClass = ownerIdx != null ? `ma-pair-tone-${ownerIdx % 6}` : ''
            const isRightPair = currentState.resolved && ownerLeftId === pair.left_id
            const isWrongPair = currentState.resolved && ownerLeftId !== pair.left_id
            return (
              <button
                key={pair.right_id}
                type="button"
                data-jelly-right={rIdx}
                data-pair-tone={!currentState.resolved && ownerIdx != null ? ownerIdx % 6 : undefined}
                data-feel-verdict={isRightPair ? 'ok' : isWrongPair ? 'bad' : undefined}
                aria-label={pair.right}
                disabled={currentState.resolved}
                onClick={() => {
                  if (currentState.resolved) return
                  if (!selectedLeftId) {
                    if (ownerLeftId) {
                      onStateChange((current) => {
                        const nextPairs = { ...(current.matchingPairs || {}) }
                        delete nextPairs[ownerLeftId]
                        return { ...current, matchingPairs: nextPairs }
                      })
                    }
                    return
                  }
                  onStateChange((current) => {
                    const nextPairs = { ...(current.matchingPairs || {}) }
                    for (const [k, v] of Object.entries(nextPairs)) {
                      if (v === pair.right_id) delete nextPairs[k]
                    }
                    nextPairs[selectedLeftId] = pair.right_id
                    return {
                      ...current,
                      matchingPairs: nextPairs,
                      selectedLeftId: null,
                    }
                  })
                }}
                className={cn(
                  'ma-jelly-chip flex w-full items-start gap-2 rounded-2xl border px-3 py-2.5 text-left text-sm',
                  !currentState.resolved && ownerIdx != null && toneClass,
                  !currentState.resolved && ownerIdx == null && 'border-border/70 bg-background/80 hover:border-primary/40',
                  isRightPair && 'border-success/50 bg-success-soft text-success-strong',
                  isWrongPair && 'border-destructive/50 bg-danger-soft text-danger-strong',
                )}
              >
                <span aria-hidden="true" data-feel-badge="">{ownerIdx != null ? ownerIdx + 1 : String.fromCharCode(65 + rIdx)}</span>
                <span className="min-w-0 flex-1">{pair.right}</span>
              </button>
            )
          })}
        </div>
      </div>

      {!currentState.resolved ? (
        <Button
          type="button" data-jelly-submit="true"
          onClick={(event) => {
            const correct = pairs.every((pair) => (matchingPairs[pair.left_id] || null) === pair.right_id)
            onStateChange((current) => ({ ...current, resolved: true, correct }))
            showDuration(event.currentTarget, answerFeedback(correct, 'above'))
          }}
        >
          提交连线
        </Button>
      ) : !currentState.correct ? (
        <div data-feel-explain="" className="space-y-1 rounded-2xl border border-border/70 bg-muted/40 px-3.5 py-3 text-sm leading-relaxed">
          <div className="text-xs font-semibold text-muted-foreground">正确配对</div>
          {pairs.map((p, i) => (
            <div key={p.left_id} className="flex items-start gap-2">
              <span data-feel-badge="">{i + 1}</span>
              <span className="min-w-0 flex-1">{p.left} <span className="text-muted-foreground">→</span> {p.right}</span>
            </div>
          ))}
        </div>
      ) : null}
      {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact)}
    </div>
  )
}

export function OrderingJellyBlock({
  question,
  currentState,
  compact,
  onStateChange,
  showDuration,
  answerFeedback,
  renderResolvedFeedback,
}: JellyBlockProps) {
  const items = question.answer_payload.items || []
  const orderIds = currentState.orderingIds || buildInitialOrderingIds(question)
  const itemById = Object.fromEntries(items.map((item) => [item.id, item]))
  const correctOrder = question.answer_payload.correct_order_ids || []

  // 键盘：数字选中一行（再按取消），U 上移、D 下移，Enter 提交。选中的行跟着它移动。
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  useJellyKeyboard(!currentState.resolved, rootRef, (event, root) => {
    const digit = digitIndex(event.key)
    if (digit != null) {
      if (digit >= orderIds.length) return false
      setSelectedRow((prev) => (prev === digit ? null : digit))
      return true
    }
    if ((event.key === 'u' || event.key === 'U' || event.key === 'd' || event.key === 'D') && selectedRow != null) {
      const up = event.key === 'u' || event.key === 'U'
      const target = up ? selectedRow - 1 : selectedRow + 1
      if (target < 0 || target >= orderIds.length) return false
      const button = root.querySelectorAll<HTMLButtonElement>(`[data-jelly-order-row="${selectedRow}"] button`)[up ? 0 : 1]
      if (!button || button.disabled) return false
      button.click()
      setSelectedRow(target)
      return true
    }
    if (event.key === 'Enter') return clickJellySubmit(root)
    return false
  })

  return (
    <div ref={rootRef} className="space-y-2.5" data-quiz-question-interaction="ordering">
      {!currentState.resolved ? (
        <p className="text-xs text-muted-foreground">用 ↑↓ 调整顺序<span className="hidden lg:inline">（键盘：数字选中一行 · U 上移 · D 下移 · Enter 提交）</span></p>
      ) : null}
      {orderIds.map((id, index) => {
        const isCorrectSlot = currentState.resolved && correctOrder[index] === id
        const isWrongSlot = currentState.resolved && correctOrder[index] !== id
        return (
          <div
            key={id}
            data-jelly-order-row={index}
            data-feel-item=""
            data-feel-picked={!currentState.resolved && selectedRow === index ? 'true' : undefined}
            data-feel-verdict={isCorrectSlot ? 'ok' : isWrongSlot ? 'bad' : undefined}
            onClick={(event) => {
              if (currentState.resolved || (event.target as Element).closest('button')) return
              setSelectedRow((prev) => (prev === index ? null : index))
            }}
            draggable={!currentState.resolved}
            onDragStart={(event) => event.dataTransfer.setData('text/plain', id)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              const draggedId = event.dataTransfer.getData('text/plain')
              const fromIndex = orderIds.indexOf(draggedId)
              if (fromIndex < 0 || currentState.resolved) return
              const next = [...orderIds]
              next.splice(fromIndex, 1)
              next.splice(index, 0, draggedId)
              onStateChange((current) => ({ ...current, orderingIds: next }))
            }}
            className={cn(
              'ma-jelly-chip flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm',
              !currentState.resolved && 'border-border/70 bg-background/80',
              !currentState.resolved && selectedRow === index && 'border-primary bg-primary-soft ring-2 ring-primary/30',
              isCorrectSlot && 'border-success/50 bg-success-soft text-success-strong',
              isWrongSlot && 'border-destructive/50 bg-danger-soft text-danger-strong',
            )}
          >
            <span className="flex min-w-0 items-start gap-2">
              <span data-feel-badge="">{index + 1}</span>
              <span className="min-w-0 font-medium leading-relaxed">{itemById[id]?.text || id}</span>
            </span>
            <span className="flex shrink-0 gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentState.resolved || index === 0}
                data-feel-move={index - 1}
                aria-label="上移"
                onClick={() => {
                  onStateChange((current) => ({
                    ...current,
                    orderingIds: moveItem(orderIds, index, -1),
                  }))
                }}
              >
                上移
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentState.resolved || index === orderIds.length - 1}
                data-feel-move={index + 1}
                aria-label="下移"
                onClick={() => {
                  onStateChange((current) => ({
                    ...current,
                    orderingIds: moveItem(orderIds, index, 1),
                  }))
                }}
              >
                下移
              </Button>
            </span>
          </div>
        )
      })}
      {!currentState.resolved ? (
        <Button
          type="button" data-jelly-submit="true"
          onClick={(event) => {
            const correct = JSON.stringify(orderIds) === JSON.stringify(correctOrder)
            onStateChange((current) => ({ ...current, orderingIds: orderIds, resolved: true, correct }))
            showDuration(event.currentTarget, answerFeedback(correct, 'above'))
          }}
        >
          提交排序
        </Button>
      ) : (
        <div data-feel-explain="" className="rounded-2xl border border-border/70 bg-muted/40 px-4 py-3 text-sm">
          正确顺序：{correctOrder.map((id) => itemById[id]?.text || id).join(' → ')}
        </div>
      )}
      {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact)}
    </div>
  )
}

export function CategorizationJellyBlock({
  question,
  currentState,
  compact,
  onStateChange,
  showDuration,
  answerFeedback,
  renderResolvedFeedback,
}: JellyBlockProps) {
  const categories = question.answer_payload.categories || []
  const items = question.answer_payload.items || []
  const assignments = currentState.categorizationAssignments || {}
  const selectedItemId = currentState.selectedCategorizationItemId || null
  const unassignedItems = items.filter((item) => !assignments[item.id])
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null)
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null)
  const [dragOverTray, setDragOverTray] = useState(false)

  const assignItemToCategory = (itemId: string, categoryId: string) => {
    if (!itemId || currentState.resolved) return
    onStateChange((current) => ({
      ...current,
      categorizationAssignments: {
        ...(current.categorizationAssignments || {}),
        [itemId]: categoryId,
      },
      selectedCategorizationItemId: null,
    }))
  }

  const unassignItem = (itemId: string) => {
    if (!itemId || currentState.resolved) return
    onStateChange((current) => {
      const next = { ...(current.categorizationAssignments || {}) }
      delete next[itemId]
      return {
        ...current,
        categorizationAssignments: next,
        selectedCategorizationItemId:
          current.selectedCategorizationItemId === itemId ? null : current.selectedCategorizationItemId,
      }
    })
  }

  const isDraggingAssigned = Boolean(draggingItemId && assignments[draggingItemId])

  // 键盘与点选完全等价：数字键选第 N 个还没归类的词，再按字母键（A = 第一个分类）放进去。
  // 只在没作答时响应；数字/字母没有修饰键，输入框里打字不会触发。
  const rootRef = useRef<HTMLDivElement | null>(null)
  useJellyKeyboard(!currentState.resolved, rootRef, (event, root) => {
    const digit = digitIndex(event.key)
    if (digit != null) {
      const item = unassignedItems[digit]
      if (!item) return false
      onStateChange((current) => ({
        ...current,
        selectedCategorizationItemId: selectedItemId === item.id ? null : item.id,
      }))
      return true
    }
    const letter = letterIndex(event.key)
    if (letter != null && selectedItemId) {
      const category = categories[letter]
      if (!category || assignments[selectedItemId] === category.id) return false
      assignItemToCategory(selectedItemId, category.id)
      return true
    }
    if (event.key === 'Enter') return clickJellySubmit(root)
    return false
  })

  return (
    <div ref={rootRef} className="space-y-3" data-quiz-question-interaction="categorization">
      {!currentState.resolved && (unassignedItems.length > 0 || isDraggingAssigned) ? (
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragOverTray(true)
          }}
          onDragLeave={() => setDragOverTray(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragOverTray(false)
            const droppedId = event.dataTransfer.getData('text/plain') || draggingItemId
            setDraggingItemId(null)
            if (droppedId) unassignItem(droppedId)
          }}
          className={cn(
            'flex min-h-12 flex-wrap items-center gap-2 rounded-2xl border border-dashed p-3 transition-colors',
            dragOverTray
              ? 'border-primary bg-primary-soft/30'
              : 'border-border/70 bg-muted/25',
          )}
        >
          {unassignedItems.map((item, itemIdx) => (
            <button
              key={item.id}
              type="button"
              draggable={!currentState.resolved}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', item.id)
                setDraggingItemId(item.id)
              }}
              onDragEnd={() => {
                setDraggingItemId(null)
                setDragOverCategoryId(null)
                setDragOverTray(false)
              }}
              data-feel-picked={selectedItemId === item.id ? 'true' : undefined}
              onClick={() => {
                onStateChange((current) => ({
                  ...current,
                  selectedCategorizationItemId: selectedItemId === item.id ? null : item.id,
                }))
              }}
              className={cn(
                'ma-jelly-chip rounded-full border px-3 py-1.5 text-sm font-medium',
                selectedItemId === item.id
                  ? 'border-primary bg-primary-soft text-primary ring-2 ring-primary/30'
                  : 'border-border/80 bg-background hover:border-primary/45',
              )}
            >
              <span aria-hidden="true" className="mr-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">{itemIdx + 1}</span>
              {item.text}
            </button>
          ))}
          {isDraggingAssigned ? (
            <span className="text-xs text-muted-foreground">拖回此处移出桶</span>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {categories.map((category, catIdx) => {
          const bucketItems = items.filter((item) => assignments[item.id] === category.id)
          const isDropHot = !currentState.resolved && dragOverCategoryId === category.id
          const canTapAssign = !currentState.resolved && selectedItemId != null && assignments[selectedItemId] !== category.id
          return (
            <div
              key={category.id}
              onDragOver={(event) => {
                event.preventDefault()
                if (!currentState.resolved) setDragOverCategoryId(category.id)
              }}
              onDragLeave={() => {
                setDragOverCategoryId((prev) => (prev === category.id ? null : prev))
              }}
              onDrop={(event) => {
                event.preventDefault()
                setDragOverCategoryId(null)
                const itemId = event.dataTransfer.getData('text/plain') || draggingItemId
                setDraggingItemId(null)
                if (itemId) assignItemToCategory(itemId, category.id)
              }}
              className={cn(
                'min-h-28 rounded-2xl border p-3 transition-all',
                isDropHot
                  ? 'border-primary/70 bg-primary-soft/25 ring-2 ring-primary/25'
                  : canTapAssign
                    ? 'border-primary/40 bg-card/80'
                    : 'border-border/65 bg-card/60',
              )}
            >
              <button
                type="button"
                aria-label={category.name}
                data-feel-drop=""
                disabled={currentState.resolved}
                className={cn(
                  'ma-jelly-chip mb-2.5 flex w-full items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-left text-sm font-semibold text-foreground transition-colors',
                  !currentState.resolved && 'hover:border-primary/45 hover:bg-primary-soft/25',
                )}
                onClick={() => {
                  if (!selectedItemId || currentState.resolved) return
                  assignItemToCategory(selectedItemId, category.id)
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn('size-2.5 shrink-0 rounded-full border', `ma-pair-tone-${catIdx % 6}`)}
                  />
                  <span aria-hidden="true" className="shrink-0 font-mono text-[11px] text-muted-foreground">{String.fromCharCode(65 + catIdx)}</span>
                  <span className="truncate">{category.name}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="shrink-0 rounded-md border border-border/60 bg-background/80 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
                >
                  {bucketItems.length}
                </span>
              </button>

              <div className="flex min-h-10 flex-wrap items-start gap-2">
                {bucketItems.length === 0 ? (
                  <span className="px-1 py-1 text-xs text-muted-foreground/70">
                    {canTapAssign ? '点此放入' : '拖入或点选词卡'}
                  </span>
                ) : (
                  bucketItems.map((item) => {
                    const isOk = currentState.resolved && item.category_id === category.id
                    const isBad = currentState.resolved && item.category_id !== category.id
                    const isSelected = !currentState.resolved && selectedItemId === item.id
                    return (
                      <div
                        key={item.id}
                        data-feel-picked={isSelected ? 'true' : undefined}
                        data-feel-verdict={isOk ? 'ok' : isBad ? 'bad' : undefined}
                        className={cn(
                          'ma-jelly-pop inline-flex max-w-full items-center gap-1 rounded-xl border text-xs font-medium transition-all',
                          !currentState.resolved && !isSelected && 'border-border/75 bg-background/90 text-foreground hover:border-primary/45',
                          isSelected && 'border-primary bg-primary-soft text-primary ring-2 ring-primary/30',
                          isOk && 'border-success/50 bg-success-soft text-success-strong',
                          isBad && 'border-destructive/50 bg-danger-soft text-danger-strong',
                        )}
                      >
                        <button
                          type="button"
                          draggable={!currentState.resolved}
                          disabled={currentState.resolved}
                          onDragStart={(event) => {
                            event.dataTransfer.setData('text/plain', item.id)
                            setDraggingItemId(item.id)
                          }}
                          onDragEnd={() => {
                            setDraggingItemId(null)
                            setDragOverCategoryId(null)
                            setDragOverTray(false)
                          }}
                          onClick={() => {
                            if (currentState.resolved) return
                            if (isSelected) {
                              unassignItem(item.id)
                            } else {
                              onStateChange((current) => ({
                                ...current,
                                selectedCategorizationItemId: item.id,
                              }))
                            }
                          }}
                          className="ma-jelly-chip min-w-0 px-2.5 py-1.5 text-left leading-snug"
                        >
                          {item.text}
                        </button>
                        {!currentState.resolved ? (
                          <button
                            type="button"
                            aria-label={`移出 ${item.text}`}
                            onClick={() => unassignItem(item.id)}
                            className="mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <X className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )
        })}
      </div>

      {!currentState.resolved ? (
        <Button
          type="button" data-jelly-submit="true"
          onClick={(event) => {
            const correct = items.every((item) => assignments[item.id] === item.category_id)
            onStateChange((current) => ({ ...current, resolved: true, correct }))
            showDuration(event.currentTarget, answerFeedback(correct, 'above'))
          }}
        >
          提交归类
        </Button>
      ) : (
        <div data-feel-explain="" className="rounded-2xl border border-border/70 bg-muted/40 px-4 py-3 text-sm">
          正确归类：
          {items
            .map((item) => `${item.text} → ${categories.find((c) => c.id === item.category_id)?.name || item.category_id}`)
            .join('；')}
        </div>
      )}
      {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact)}
    </div>
  )
}
