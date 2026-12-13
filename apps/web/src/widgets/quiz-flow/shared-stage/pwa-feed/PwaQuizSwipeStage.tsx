import { useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { ArrowDown, Check, Undo2 } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  QuizQuestionAnswerSurface,
  QuizQuestionEditForm,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { QuizAiTrapNote } from '../remediation/QuizAiCardChrome'
import { playPwaJellyPress } from './pwaQuizJellyAudio'
import { PwaSwipeHeader, swipeCardAppearance } from './PwaSwipeHeader'
import { PwaSwipeNeighborCard } from './PwaSwipeNeighborCard'
import { useDouyinSwipePhysics } from './useDouyinSwipePhysics'

export function PwaQuizSwipeStage({
  question,
  state,
  prevQuestion = null,
  prevState,
  nextQuestion = null,
  nextState,
  index,
  questionCount,
  direction,
  palaceTitle,
  prevPalaceTitle,
  nextPalaceTitle,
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
  onResetAnswer,
  onSwipeNext,
  onSwipePrev,
  onFinish,
  finishLabel = '完成',
  topNoticeSlot,
  afterAnswerSlot,
}: {
  question: PalaceQuizQuestion
  state: QuizRuntimeState
  prevQuestion?: PalaceQuizQuestion | null
  prevState?: QuizRuntimeState
  nextQuestion?: PalaceQuizQuestion | null
  nextState?: QuizRuntimeState
  index: number
  questionCount: number
  direction: 1 | -1 | 0
  palaceTitle: string
  prevPalaceTitle?: string
  nextPalaceTitle?: string
  fontScalePercent: number
  interactionRef: RefObject<HTMLDivElement | null>
  editingQuestion: boolean
  savingEdit: boolean
  comboScopeKey: string
  onSaveEdit: Parameters<typeof QuizQuestionEditForm>[0]['onSave']
  onCancelEdit: () => void
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onChoiceResolve: (optionId: string | string[], isCorrect: boolean) => void
  onShortAnswerSubmit: () => void
  getDurationMs: (questionId: number) => number | null
  onToggleMark: (marked: boolean) => void
  onDeleteQuestion?: () => void
  /** 撤销本题作答（手机上对应 PC 的 Ctrl+Z）。不传则不显示按钮。 */
  onResetAnswer?: () => void
  onSwipeNext: () => void
  onSwipePrev: () => void
  onFinish: () => void
  finishLabel?: string
  topNoticeSlot?: ReactNode
  afterAnswerSlot?: ReactNode
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const scrollBodyRef = useRef<HTMLDivElement | null>(null)

  const hasNext = index < questionCount - 1
  const hasPrev = index > 0
  const answered = Boolean(state.resolved)
  const { isAiCard, accent } = swipeCardAppearance(question, state)

  const { neighborDir, touchPrimed, suppressEnterAnim, handleWheel } = useDouyinSwipePhysics({
    stageRef,
    trackRef,
    scrollBodyRef,
    cardKey: question.id,
    disabled: editingQuestion,
    hasPrev,
    hasNext,
    onCommitNext: onSwipeNext,
    onCommitPrev: onSwipePrev,
  })

  const animClass = suppressEnterAnim
    ? ''
    : direction > 0 ? 'qf-anim-next' : direction < 0 ? 'qf-anim-prev' : 'qf-anim-fade'

  const ctaTone = answered ? (state.correct === false ? 'bad' : 'ok') : undefined
  const mountPrevNeighbor = Boolean(prevQuestion) && (touchPrimed || neighborDir === -1)
  const mountNextNeighbor = Boolean(nextQuestion) && (touchPrimed || neighborDir === 1)
  const neighborProps = {
    questionCount,
    showResetAction: Boolean(onResetAnswer),
    showDeleteAction: Boolean(onDeleteQuestion),
    finishLabel,
    fontScalePercent,
  }

  return (
    <div
      ref={stageRef}
      data-testid="pwa-quiz-swipe-stage"
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden overscroll-none"
      onWheel={handleWheel}
    >
      <div ref={trackRef} className="qf-swipe-track">
        {mountPrevNeighbor && prevQuestion ? (
          <PwaSwipeNeighborCard
            {...neighborProps}
            position="prev"
            question={prevQuestion}
            state={prevState ?? {}}
            index={index - 1}
            palaceTitle={prevPalaceTitle ?? palaceTitle}
          />
        ) : null}
        <div
          key={question.id}
          style={{ '--qf-accent': accent } as CSSProperties}
          className={`qf-card-surface qf-card-active ${isAiCard ? 'qf-card-ai' : ''} ${animClass}`}
        >
        <div className="qf-card-glow" aria-hidden="true" />
        <div className="qf-card-hairline" aria-hidden="true" />

        <PwaSwipeHeader
          question={question}
          index={index}
          questionCount={questionCount}
          isAiCard={isAiCard}
          accent={accent}
          onToggleMark={onToggleMark}
          onDeleteQuestion={onDeleteQuestion}
        />

        {/* Scrollable question body */}
        <div
          ref={scrollBodyRef}
          data-qf-scroll=""
          className="qf-scroll-panel qf-no-scrollbar relative z-10 flex min-h-0 flex-1 flex-col px-3.5 py-3"
        >
          {topNoticeSlot ? <div className="mb-2.5 shrink-0">{topNoticeSlot}</div> : null}
          {/* 题目一律贴顶：原来没作答时垂直居中，内容一变高（选中提示、词卡放进分类、揭晓）整块就上下跳。 */}
          <div className="py-0.5">
            {palaceTitle ? (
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
                {afterAnswerSlot}
              </div>
            )}
          </div>
        </div>

        {/* Card footer: jelly next CTA when answered */}
        {!editingQuestion && answered ? (
          <div className="relative z-10 flex shrink-0 items-center gap-2 px-3.5 pb-2.5 pt-1.5">
            {onResetAnswer ? (
              <button
                type="button"
                aria-label="撤销本题作答"
                title="撤销作答（PC 快捷键 Ctrl+Z）"
                onClick={() => {
                  playPwaJellyPress()
                  onResetAnswer()
                }}
                className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--color-qf-border)] bg-[var(--color-qf-glass)] text-[var(--color-qf-muted)] transition active:scale-95"
              >
                <Undo2 className="size-[18px]" />
              </button>
            ) : null}
            <button
              type="button"
              data-tone={ctaTone}
              onClick={() => {
                playPwaJellyPress()
                if (hasNext) onSwipeNext()
                else onFinish()
              }}
              className="qf-cta flex h-11 min-w-0 flex-1 items-center justify-between px-4 text-[14px]"
            >
              <span>{hasNext ? '下一题' : finishLabel}</span>
              {hasNext ? (<ArrowDown className="qf-nudge size-4" />) : (<Check className="size-4" />)}
            </button>
          </div>
        ) : null}
        </div>
        {mountNextNeighbor && nextQuestion ? (
          <PwaSwipeNeighborCard
            {...neighborProps}
            position="next"
            question={nextQuestion}
            state={nextState ?? {}}
            index={index + 1}
            palaceTitle={nextPalaceTitle ?? palaceTitle}
          />
        ) : null}
      </div>
    </div>
  )
}
