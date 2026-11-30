import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  type TouchEvent,
  type WheelEvent,
} from 'react'
import { ArrowDown, Bookmark, BookmarkCheck, Check, Trash2 } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  isAiRemediationQuestion,
  QuizQuestionAnswerSurface,
  QuizQuestionEditForm,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { getQuestionTypeLabel } from '@/modules/quiz/ui/palace-quiz/model/palaceQuizPage'
import { formatAiBadgeLabel, QuizAiTrapNote } from '../remediation/QuizAiCardChrome'
import { QuizCausalReceiptStrip } from '../remediation/QuizCausalReceiptStrip'
import type { CausalEvent } from '../remediation/unitStatusModel'
import { playPwaJellyPress } from './pwaQuizJellyAudio'

export function resolvePwaQuestionAccent(
  question: PalaceQuizQuestion | null,
  state: QuizRuntimeState,
): string {
  if (state.resolved) {
    return state.correct === false ? 'var(--color-qf-bad)' : 'var(--color-qf-ok)'
  }
  if (!question) return 'var(--color-qf-sky)'
  if (question.marked) return 'var(--color-qf-rose)'
  if (question.question_type === 'multiple_choice') {
    const multi = (question.answer_payload.correct_option_ids?.length ?? 0) > 1
    return multi ? 'var(--color-qf-violet)' : 'var(--color-qf-sky)'
  }
  if (question.question_type === 'true_false' || question.question_type === 'statement_set') {
    return 'var(--color-qf-variant)'
  }
  if (question.question_type === 'matching' || question.question_type === 'categorization') {
    return 'var(--color-qf-sky)'
  }
  if (question.question_type === 'ordering' || question.question_type === 'cloze_choice') {
    return 'var(--color-qf-amber)'
  }
  if (question.question_type === 'short_answer') return 'var(--color-qf-amber)'
  return 'var(--color-qf-violet)'
}

interface TouchTrack {
  startX: number
  startY: number
  startTime: number
  canScrollDown: boolean
  canScrollUp: boolean
  lockedAxis: 'none' | 'vertical-swipe' | 'scroll'
}

const SWIPE_DISTANCE_PX = 52
const SWIPE_VELOCITY_PX_MS = 0.36

export function PwaQuizSwipeStage({
  question,
  state,
  index,
  questionCount,
  direction,
  palaceTitle,
  fontScalePercent,
  interactionRef,
  editingQuestion,
  savingEdit,
  comboScopeKey,
  onSaveEdit,
  onCancelEdit,
  onStateChange,
  onChoiceResolve,
  onShortAnswerSubmit,
  getDurationMs,
  onToggleMark,
  onDeleteQuestion,
  onSwipeNext,
  onSwipePrev,
  onFinish,
  latestReceipt = null,
  onGoToRemediation,
  onStartNextRound,
  isTempAi = false,
  isCollectedAi = false,
  collectingAi = false,
  onCollectAi,
  showPalaceSubtitle = false,
  topNoticeSlot,
}: {
  question: PalaceQuizQuestion
  state: QuizRuntimeState
  index: number
  questionCount: number
  direction: 1 | -1 | 0
  palaceTitle: string
  fontScalePercent: number
  interactionRef: RefObject<HTMLDivElement | null>
  editingQuestion: boolean
  savingEdit: boolean
  comboScopeKey: string
  ratingBadge?: ReactNode
  onSaveEdit: Parameters<typeof QuizQuestionEditForm>[0]['onSave']
  onCancelEdit: () => void
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onChoiceResolve: (optionId: string | string[], isCorrect: boolean) => void
  onShortAnswerSubmit: () => void
  getDurationMs: (questionId: number) => number | null
  onToggleMark: (marked: boolean) => void
  onDeleteQuestion?: () => void
  onSwipeNext: () => void
  onSwipePrev: () => void
  onFinish: () => void
  latestReceipt?: CausalEvent | null
  onGoToRemediation?: () => void
  onStartNextRound?: () => void
  isTempAi?: boolean
  isCollectedAi?: boolean
  collectingAi?: boolean
  onCollectAi?: () => void
  showPalaceSubtitle?: boolean
  topNoticeSlot?: ReactNode
}) {
  const scrollBodyRef = useRef<HTMLDivElement | null>(null)
  const touchRef = useRef<TouchTrack | null>(null)
  const wheelAccRef = useRef(0)
  const wheelLockUntilRef = useRef(0)
  const [dragOffsetY, setDragOffsetY] = useState(0)

  useLayoutEffect(() => {
    const node = scrollBodyRef.current
    if (node) node.scrollTop = 0
    setDragOffsetY(0)
  }, [question.id])

  const hasNext = index < questionCount - 1
  const hasPrev = index > 0
  const answered = Boolean(state.resolved)
  const isAiCard = isTempAi || isAiRemediationQuestion(question)
  const accent = isAiCard && !answered ? 'var(--color-qf-variant)' : resolvePwaQuestionAccent(question, state)
  const typeLabel = getQuestionTypeLabel(question.question_type)

  const readScrollEdges = useCallback((target: EventTarget | null) => {
    const scroller = (target instanceof Element
      ? target.closest<HTMLElement>('[data-qf-scroll]')
      : null) ?? scrollBodyRef.current
    if (!scroller) return { canScrollDown: false, canScrollUp: false }
    return {
      canScrollDown: scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 2,
      canScrollUp: scroller.scrollTop > 2,
    }
  }, [])

  const handleTouchStart = useCallback((event: TouchEvent<HTMLDivElement>) => {
    if (editingQuestion) return
    const touch = event.touches[0]
    if (!touch) return
    const edges = readScrollEdges(event.target)
    touchRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      canScrollDown: edges.canScrollDown,
      canScrollUp: edges.canScrollUp,
      lockedAxis: 'none',
    }
  }, [editingQuestion, readScrollEdges])

  const handleTouchMove = useCallback((event: TouchEvent<HTMLDivElement>) => {
    const track = touchRef.current
    if (!track || editingQuestion) return
    const touch = event.touches[0]
    if (!touch) return
    const dx = touch.clientX - track.startX
    const dy = touch.clientY - track.startY

    if (track.lockedAxis === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      if (Math.abs(dx) > Math.abs(dy) * 0.9) {
        track.lockedAxis = 'scroll'
        return
      }
      const swipingUp = dy < 0
      const swipingDown = dy > 0
      if ((swipingUp && track.canScrollDown) || (swipingDown && track.canScrollUp)) {
        track.lockedAxis = 'scroll'
        return
      }
      track.lockedAxis = 'vertical-swipe'
    }

    if (track.lockedAxis !== 'vertical-swipe') return
    const atEdge = (dy < 0 && !hasNext) || (dy > 0 && !hasPrev)
    const damped = atEdge ? dy * 0.24 : dy * 0.52
    setDragOffsetY(Math.max(-140, Math.min(140, damped)))
  }, [editingQuestion, hasNext, hasPrev])

  const handleTouchEnd = useCallback((event: TouchEvent<HTMLDivElement>) => {
    const track = touchRef.current
    touchRef.current = null
    setDragOffsetY(0)
    if (!track || editingQuestion || track.lockedAxis === 'scroll') return
    const touch = event.changedTouches[0]
    if (!touch) return
    const dyUp = track.startY - touch.clientY
    const dx = Math.abs(track.startX - touch.clientX)
    const elapsed = Math.max(1, Date.now() - track.startTime)
    const velocity = Math.abs(dyUp) / elapsed
    if (Math.abs(dyUp) < Math.max(28, dx * 1.25)) return
    const triggered = Math.abs(dyUp) >= SWIPE_DISTANCE_PX || velocity >= SWIPE_VELOCITY_PX_MS
    if (!triggered) return
    if (dyUp > 0 && !track.canScrollDown && hasNext) {
      onSwipeNext()
    } else if (dyUp < 0 && !track.canScrollUp && hasPrev) {
      onSwipePrev()
    }
  }, [editingQuestion, hasNext, hasPrev, onSwipeNext, onSwipePrev])

  const handleWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    if (editingQuestion || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return
    const edges = readScrollEdges(event.target)
    if ((event.deltaY > 0 && edges.canScrollDown) || (event.deltaY < 0 && edges.canScrollUp)) {
      wheelAccRef.current = 0
      return
    }
    const now = Date.now()
    if (now < wheelLockUntilRef.current) return
    wheelAccRef.current += event.deltaY
    if (Math.abs(wheelAccRef.current) > 48) {
      const goNext = wheelAccRef.current > 0
      wheelAccRef.current = 0
      wheelLockUntilRef.current = now + 480
      if (goNext && hasNext) onSwipeNext()
      else if (!goNext && hasPrev) onSwipePrev()
    }
  }, [editingQuestion, hasNext, hasPrev, onSwipeNext, onSwipePrev, readScrollEdges])

  const animClass = direction > 0
    ? 'qf-anim-next'
    : direction < 0
      ? 'qf-anim-prev'
      : 'qf-anim-fade'

  const dragStyle: CSSProperties | undefined = dragOffsetY !== 0
    ? {
        transform: `translate3d(0, ${dragOffsetY}px, 0) scale(${1 - Math.min(0.03, Math.abs(dragOffsetY) / 3600)})`,
        transition: 'none',
      }
    : undefined

  const ctaTone = answered ? (state.correct === false ? 'bad' : 'ok') : undefined

  return (
    <div
      data-testid="pwa-quiz-swipe-stage"
      className="relative flex min-h-0 flex-1 flex-col justify-center overflow-hidden"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        touchRef.current = null
        setDragOffsetY(0)
      }}
      onWheel={handleWheel}
    >
      <div
        key={question.id}
        style={{ ...dragStyle, '--qf-accent': accent } as CSSProperties}
        className={`qf-card-surface ${isAiCard ? 'qf-card-ai' : ''} ${dragOffsetY === 0 ? animClass : ''}`}
      >
        <div className="qf-card-glow" aria-hidden="true" />
        <div className="qf-card-hairline" aria-hidden="true" />

        {/* Card header: single left tag + single right action */}
        <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-qf-border)] px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {isAiCard ? (
              <span
                data-testid="pwa-ai-remediation-chip"
                className="qf-chip h-6 px-2.5 text-[11px] font-semibold"
                style={{ '--qf-chip-color': 'var(--color-qf-variant)' } as CSSProperties}
              >
                {formatAiBadgeLabel(question)}
              </span>
            ) : (
              <span
                className="qf-chip h-6 px-2.5 text-[11px] font-semibold"
                style={{ '--qf-chip-color': accent } as CSSProperties}
              >
                <span className="size-1.5 rounded-full" style={{ backgroundColor: accent }} />
                {typeLabel}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isTempAi && onCollectAi ? (
              <button
                type="button"
                disabled={isCollectedAi || collectingAi}
                onClick={() => {
                  playPwaJellyPress()
                  onCollectAi()
                }}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-60"
                style={{
                  borderColor: isCollectedAi
                    ? 'color-mix(in srgb, var(--color-qf-ok) 48%, transparent)'
                    : 'color-mix(in srgb, var(--color-qf-amber) 48%, transparent)',
                  backgroundColor: isCollectedAi
                    ? 'color-mix(in srgb, var(--color-qf-ok) 14%, transparent)'
                    : 'color-mix(in srgb, var(--color-qf-amber) 14%, transparent)',
                  color: isCollectedAi ? 'var(--color-qf-ok)' : 'var(--color-qf-amber)',
                }}
              >
                {isCollectedAi ? <BookmarkCheck className="size-3.5" /> : <Bookmark className="size-3.5" />}
                {isCollectedAi ? '已收录' : collectingAi ? '收录中' : '收录'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  aria-label={question.marked ? '取消标记' : '标记本题'}
                  aria-pressed={Boolean(question.marked)}
                  onClick={() => {
                    playPwaJellyPress()
                    onToggleMark(!question.marked)
                  }}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors"
                  style={{
                    borderColor: question.marked
                      ? 'color-mix(in srgb, var(--color-qf-rose) 48%, transparent)'
                      : 'var(--color-qf-border)',
                    backgroundColor: question.marked
                      ? 'color-mix(in srgb, var(--color-qf-rose) 16%, transparent)'
                      : 'var(--color-qf-glass)',
                    color: question.marked ? 'var(--color-qf-rose)' : 'var(--color-qf-muted)',
                  }}
                >
                  <Bookmark
                    className="size-3.5"
                    style={{ fill: question.marked ? 'var(--color-qf-rose)' : 'none' }}
                  />
                  {question.marked ? '已标' : '标记'}
                </button>
                {onDeleteQuestion ? (
                  <button
                    type="button"
                    aria-label="删除本题"
                    title="移入回收站"
                    onClick={() => {
                      playPwaJellyPress()
                      onDeleteQuestion()
                    }}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors hover:text-[var(--color-qf-bad)]"
                    style={{
                      borderColor: 'var(--color-qf-border)',
                      backgroundColor: 'var(--color-qf-glass)',
                      color: 'var(--color-qf-muted)',
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                ) : null}
              </>
            )}
          </div>
        </header>

        {/* Scrollable question body */}
        <div
          ref={scrollBodyRef}
          data-qf-scroll=""
          className="qf-scroll-panel qf-no-scrollbar relative z-10 flex min-h-0 flex-1 flex-col px-3.5 py-3"
          onPointerDown={(event) => {
            if (event.target instanceof Element && event.target.closest('[data-quiz-option-index]')) {
              playPwaJellyPress()
            }
          }}
        >
          {topNoticeSlot ? <div className="mb-2.5 shrink-0">{topNoticeSlot}</div> : null}
          <div className={answered || editingQuestion ? '' : 'my-auto py-0.5'}>
            {showPalaceSubtitle && palaceTitle ? (
              <div className="mb-1.5 truncate text-[11.5px] font-medium text-[var(--color-qf-muted)]">
                {palaceTitle}
              </div>
            ) : null}

            {editingQuestion ? (
              <div className="qf-answer-theme">
                <QuizQuestionEditForm
                  key={question.id}
                  question={question}
                  saving={savingEdit}
                  onSave={onSaveEdit}
                  onCancel={onCancelEdit}
                />
              </div>
            ) : (
              <div className="qf-answer-theme">
                <QuizQuestionAnswerSurface
                  question={question}
                  state={state}
                  compact
                  hideModeToggle
                  minimalFeedback
                  fontScalePercent={fontScalePercent}
                  interactionRef={interactionRef}
                  onStateChange={onStateChange}
                  onChoiceResolve={onChoiceResolve}
                  onShortAnswerSubmit={onShortAnswerSubmit}
                  getDurationMs={getDurationMs}
                  comboScopeKey={comboScopeKey}
                />
                <QuizAiTrapNote question={question} answered={answered} />
                <QuizCausalReceiptStrip
                  compact
                  event={latestReceipt}
                  onGoToRemediation={onGoToRemediation}
                  onStartNextRound={onStartNextRound}
                />
              </div>
            )}
          </div>
        </div>

        {/* Card footer: jelly next CTA when answered */}
        {!editingQuestion && answered ? (
          <div className="relative z-10 shrink-0 px-3.5 pb-2.5 pt-1.5">
            <button
              type="button"
              data-tone={ctaTone}
              onClick={() => {
                playPwaJellyPress()
                if (hasNext) onSwipeNext()
                else onFinish()
              }}
              className="qf-cta flex h-11 w-full items-center justify-between px-4 text-[14px]"
            >
              <span>{hasNext ? '下一题' : '完成'}</span>
              {hasNext ? (
                <ArrowDown className="qf-nudge size-4" />
              ) : (
                <Check className="size-4" />
              )}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
