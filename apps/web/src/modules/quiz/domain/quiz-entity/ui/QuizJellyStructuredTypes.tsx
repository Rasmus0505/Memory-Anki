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

  // 提交后：逐行写清「你连的 → 你选的那个」，连错的下面补一行正确答案；全对则整块都是绿色。
  if (currentState.resolved) {
    const rightTextById = new Map(pairs.map((p) => [p.right_id, p.right]))
    return (
      <div ref={rootRef} className="space-y-3" data-quiz-question-interaction="matching">
        <div className="space-y-2" data-testid="matching-result">
          {pairs.map((pair, idx) => {
            const chosenRightId = matchingPairs[pair.left_id] || null
            const ok = chosenRightId === pair.right_id
            return (
              <div
                key={pair.left_id}
                data-feel-verdict={ok ? 'ok' : 'bad'}
                className={cn(
                  'rounded-2xl border-2 px-3 py-2.5 text-sm',
                  ok ? 'border-success bg-success-soft text-success-strong' : 'border-destructive bg-danger-soft text-danger-strong',
                )}
              >
                <div className="flex items-center gap-2">
                  <span aria-hidden="true" data-feel-badge="">{idx + 1}</span>
                  <span className="min-w-0 flex-1 font-semibold">{pair.left}</span>
                  <span aria-hidden="true" className="shrink-0 text-muted-foreground">→</span>
                  <span className="min-w-0 flex-1 font-semibold">{chosenRightId ? rightTextById.get(chosenRightId) : '（没连）'}</span>
                  {ok ? <Check className="size-4 shrink-0" aria-label="连对" /> : <X className="size-4 shrink-0" aria-label="连错" />}
                </div>
                {ok ? null : (
                  <div className="mt-1 pl-7 text-xs font-medium text-success-strong">正确：{pair.right}</div>
                )}
              </div>
            )
          })}
        </div>
        {renderResolvedFeedback(currentState.correct, question.analysis, compact)}
      </div>
    )
  }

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
      <p className="text-xs text-muted-foreground">
        {currentState.resolved ? '每一行的位置对不对，看颜色' : <>用 ↑↓ 调整顺序<span className="hidden lg:inline">（键盘：数字选中一行 · U 上移 · D 下移 · Enter 提交）</span></>}
      </p>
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

export { CategorizationJellyBlock } from './QuizJellyCategorization'
