import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import { clickJellySubmit, digitIndex, letterIndex, useJellyKeyboard } from './useJellyKeyboard'
import type { JellyBlockProps } from './QuizJellyStructuredTypes'

/** 归类题：点选 / 键盘 / 鼠标拖拽 / 手机触控拖拽四种放法等价。 */
type CategorizationDropHit = { kind: 'category'; id: string } | { kind: 'tray' } | null

/** 手指 / 触控笔落点：分类桶 或 待归类区。HTML5 拖拽在手机上不触发，所以触控自己算落点。 */
function categorizationHitAt(x: number, y: number): CategorizationDropHit {
  const el = typeof document === 'undefined' ? null : document.elementFromPoint(x, y)
  const bucket = el?.closest<HTMLElement>('[data-drop-category]')
  if (bucket?.dataset.dropCategory) return { kind: 'category', id: bucket.dataset.dropCategory }
  if (el?.closest('[data-drop-tray]')) return { kind: 'tray' }
  return null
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
  const selectedItem = selectedItemId ? items.find((item) => item.id === selectedItemId) ?? null : null
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null)
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null)
  const [dragOverTray, setDragOverTray] = useState(false)
  // 触控拖拽：手指按住词卡移动超过 8px 才算拖；跟手的小标签画在 body 上（舞台有 transform，fixed 会错位）。
  const [touchGhost, setTouchGhost] = useState<{ text: string; x: number; y: number } | null>(null)
  const touchDragRef = useRef<{ itemId: string; text: string; pointerId: number; x0: number; y0: number; active: boolean } | null>(null)
  // 拖过的那次抬手会紧跟一个 click：用一次性标记吞掉它，几百毫秒后自动失效。
  const suppressTapRef = useRef(false)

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
  // 作答期间待归类区的高度只增不减：词卡一张张放进分类时托盘不会缩，下面的分类桶就不会一点点往上跑。
  // （题卡换题时整个组件会重新挂载，高度重新量。）
  const trayRef = useRef<HTMLDivElement | null>(null)
  const [trayMinHeight, setTrayMinHeight] = useState(0)
  useLayoutEffect(() => {
    const height = trayRef.current?.offsetHeight ?? 0
    if (height > trayMinHeight) setTrayMinHeight(height)
  }, [trayMinHeight, unassignedItems.length, selectedItemId, currentState.resolved])
  const correctCount = items.filter((item) => assignments[item.id] === item.category_id).length

  /** 触控拖拽的指针事件；鼠标仍走原来的 HTML5 拖拽。 */
  const touchDragHandlers = (itemId: string, text: string) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' || currentState.resolved) return
      touchDragRef.current = { itemId, text, pointerId: event.pointerId, x0: event.clientX, y0: event.clientY, active: false }
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const drag = touchDragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < 8) return
        drag.active = true
        setDraggingItemId(itemId)
      }
      setTouchGhost({ text: drag.text, x: event.clientX, y: event.clientY })
      const hit = categorizationHitAt(event.clientX, event.clientY)
      setDragOverCategoryId(hit?.kind === 'category' ? hit.id : null)
      setDragOverTray(hit?.kind === 'tray')
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => finishTouchDrag(event, false),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => finishTouchDrag(event, true),
  })

  const finishTouchDrag = (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const drag = touchDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    touchDragRef.current = null
    setTouchGhost(null)
    setDraggingItemId(null)
    setDragOverCategoryId(null)
    setDragOverTray(false)
    // 只是点了一下：交给 onClick 处理（选中 / 放入）。拖过的那次抬手不再当成点击。
    if (!drag.active) return
    suppressTapRef.current = true
    window.setTimeout(() => { suppressTapRef.current = false }, 350)
    if (cancelled) return
    const hit = categorizationHitAt(event.clientX, event.clientY)
    if (hit?.kind === 'category') assignItemToCategory(drag.itemId, hit.id)
    else if (hit?.kind === 'tray') unassignItem(drag.itemId)
  }
  const tapAllowed = () => !suppressTapRef.current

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
      {/* 待归类区：作答期间一直在，高度不随选中/放完而变，下面的分类桶不会跟着上下跳。 */}
      {currentState.resolved ? (
        // 交卷后待归类区收成一行成绩：分类桶和对错标记要马上看得到，不能被一大块空白挤到屏幕外。
        <div
          className={cn(
            'flex flex-col items-start justify-center gap-0.5 rounded-2xl border px-3 py-2.5',
            currentState.correct ? 'border-success/50 bg-success-soft' : 'border-destructive/50 bg-danger-soft',
          )}
        >
          <span className={cn('text-sm font-semibold', currentState.correct ? 'text-success-strong' : 'text-danger-strong')}>
            放对 {correctCount} / {items.length} 项
          </span>
          <span className="text-xs text-muted-foreground">{currentState.correct ? '全部归对了' : '放错的已在分类里标出应归入哪一类'}</span>
        </div>
      ) : (
        <div
          ref={trayRef}
          style={trayMinHeight ? { minHeight: trayMinHeight } : undefined}
          data-drop-tray=""
          data-swipe-lock=""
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
            // 手机上待归类词卡钉在顶部：列表再长也不用翻回去才能拖。
            'sticky top-0 z-10 flex min-h-12 flex-wrap content-start items-center gap-2 rounded-2xl border border-dashed p-2.5 backdrop-blur transition-colors',
            dragOverTray
              ? 'border-primary bg-primary-soft/40'
              : 'border-border/70 bg-background/95',
          )}
        >
          <p className={cn('w-full truncate text-xs', selectedItem ? 'font-medium text-primary' : 'text-muted-foreground')}>
            {selectedItem
              ? `已选「${selectedItem.text}」，点下面的分类放入（再点它取消）`
              : isDraggingAssigned
                ? '拖回这里就移出分类'
                : unassignedItems.length
                  ? `待归类 ${unassignedItems.length} 项：点一下选中，或直接拖进分类`
                  : '都放好了，检查一下就可以提交'}
          </p>
          {unassignedItems.map((item, itemIdx) => (
            <button
              key={item.id}
              type="button"
              draggable={!currentState.resolved}
              {...touchDragHandlers(item.id, item.text)}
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
                if (!tapAllowed()) return
                onStateChange((current) => ({
                  ...current,
                  selectedCategorizationItemId: selectedItemId === item.id ? null : item.id,
                }))
              }}
              className={cn(
                'ma-jelly-chip touch-none select-none rounded-full border px-3 py-1.5 text-sm font-medium',
                selectedItemId === item.id
                  ? 'border-primary bg-primary-soft text-primary ring-2 ring-primary/30'
                  : 'border-border/80 bg-background hover:border-primary/45',
              )}
            >
              <span aria-hidden="true" className="mr-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">{itemIdx + 1}</span>
              {item.text}
            </button>
          ))}
        </div>
      )}

      {currentState.resolved && unassignedItems.length ? (
        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-dashed border-destructive/50 p-2.5">
          <span className="w-full text-xs font-semibold text-danger-strong">没放进分类的 {unassignedItems.length} 项</span>
          {unassignedItems.map((item) => (
            <div key={item.id} data-feel-item="" data-feel-verdict="bad" className="inline-flex max-w-full items-start gap-1.5 rounded-xl border border-destructive/60 bg-danger-soft px-2.5 py-1.5 text-xs font-medium leading-snug text-danger-strong">
              <X aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              <span className="min-w-0">
                {item.text}
                <span className="mt-0.5 block text-[11px] font-semibold opacity-90">应归入「{categories.find((c) => c.id === item.category_id)?.name ?? item.category_id}」</span>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div data-swipe-lock="" className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-3">
        {categories.map((category, catIdx) => {
          const bucketItems = items.filter((item) => assignments[item.id] === category.id)
          const isDropHot = !currentState.resolved && dragOverCategoryId === category.id
          const canTapAssign = !currentState.resolved && selectedItemId != null && assignments[selectedItemId] !== category.id
          return (
            <div
              key={category.id}
              data-drop-category={category.id}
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
                'min-h-20 rounded-2xl border p-2.5 transition-all sm:min-h-28 sm:p-3',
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
                  'ma-jelly-chip mb-2 flex w-full items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/40 px-2.5 py-2 text-left text-sm font-semibold text-foreground transition-colors sm:mb-2.5 sm:px-3',
                  !currentState.resolved && 'hover:border-primary/45 hover:bg-primary-soft/25',
                  canTapAssign && 'border-primary/50',
                )}
                onClick={() => {
                  if (!tapAllowed()) return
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

              <div className="flex min-h-8 flex-wrap items-start gap-1.5 sm:min-h-10 sm:gap-2">
                {bucketItems.length === 0 ? (
                  <span className="px-1 py-1 text-xs text-muted-foreground/70">
                    {canTapAssign ? '点此放入' : '拖入或点选词卡'}
                  </span>
                ) : (
                  bucketItems.map((item) => {
                    const isOk = currentState.resolved && item.category_id === category.id
                    const isBad = currentState.resolved && item.category_id !== category.id
                    const isSelected = !currentState.resolved && selectedItemId === item.id
                    if (currentState.resolved) {
                      // 揭晓后：整块实色 + 对错图标，放错的直接写出该放哪，不用再去读下面一长串「正确归类」。
                      const home = categories.find((c) => c.id === item.category_id)?.name
                      return (
                        <div
                          key={item.id}
                          data-feel-item=""
                          data-feel-verdict={isOk ? 'ok' : 'bad'}
                          className={cn(
                            'inline-flex max-w-full items-start gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs font-medium leading-snug',
                            isOk ? 'border-success/60 bg-success-soft text-success-strong' : 'border-destructive/60 bg-danger-soft text-danger-strong',
                          )}
                        >
                          {isOk ? <Check aria-label="放对了" className="mt-px size-3.5 shrink-0" /> : <X aria-label="放错了" className="mt-px size-3.5 shrink-0" />}
                          <span className="min-w-0">
                            {item.text}
                            {isBad && home ? <span className="mt-0.5 block text-[11px] font-semibold opacity-90">应归入「{home}」</span> : null}
                          </span>
                        </div>
                      )
                    }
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
                          {...touchDragHandlers(item.id, item.text)}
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
                            if (currentState.resolved || !tapAllowed()) return
                            if (isSelected) {
                              unassignItem(item.id)
                            } else {
                              onStateChange((current) => ({
                                ...current,
                                selectedCategorizationItemId: item.id,
                              }))
                            }
                          }}
                          className="ma-jelly-chip touch-none select-none min-w-0 px-2.5 py-1.5 text-left leading-snug"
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

      {touchGhost ? createPortal(
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[200] -translate-x-1/2 -translate-y-[160%] rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground shadow-lg"
          style={{ left: touchGhost.x, top: touchGhost.y }}
        >
          {touchGhost.text}
        </div>,
        document.body,
      ) : null}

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
      ) : null}
      {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact)}
    </div>
  )
}
