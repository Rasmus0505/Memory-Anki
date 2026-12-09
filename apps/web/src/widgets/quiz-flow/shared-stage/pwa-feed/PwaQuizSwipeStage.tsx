import {
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { ArrowDown, Bookmark, BookmarkCheck, Check, Trash2, Undo2 } from 'lucide-react'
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
import { PwaSwipeNeighborCard } from './PwaSwipeNeighborCard'
import { useDouyinSwipePhysics } from './useDouyinSwipePhysics'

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
  latestReceipt = null,
  onGoToRemediation,
  onStartNextRound,
  isTempAi = false,
  isCollectedAi = false,
  collectingAi = false,
  onCollectAi,
  showPalaceSubtitle = false,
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
  ratingBadge?: ReactNode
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
  latestReceipt?: CausalEvent | null
  onGoToRemediation?: () => void
  onStartNextRound?: () => void
  isTempAi?: boolean
  isCollectedAi?: boolean
  collectingAi?: boolean
  onCollectAi?: () => void
  showPalaceSubtitle?: boolean
  topNoticeSlot?: ReactNode
  afterAnswerSlot?: ReactNode
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const scrollBodyRef = useRef<HTMLDivElement | null>(null)

  const hasNext = index < questionCount - 1
  const hasPrev = index > 0
  const answered = Boolean(state.resolved)
  const isAiCard = isTempAi || isAiRemediationQuestion(question)
  const accent = isAiCard && !answered ? 'var(--color-qf-variant)' : resolvePwaQuestionAccent(question, state)
  const typeLabel = getQuestionTypeLabel(question.question_type)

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
    : direction > 0
      ? 'qf-anim-next'
      : direction < 0
        ? 'qf-anim-prev'
        : 'qf-anim-fade'

  const ctaTone = answered ? (state.correct === false ? 'bad' : 'ok') : undefined
  const mountPrevNeighbor = Boolean(prevQuestion) && (touchPrimed || neighborDir === -1)
  const mountNextNeighbor = Boolean(nextQuestion) && (touchPrimed || neighborDir === 1)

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
            position="prev"
            question={prevQuestion}
            state={prevState ?? {}}
            index={index - 1}
            questionCount={questionCount}
            palaceTitle={prevPalaceTitle ?? palaceTitle}
            showPalaceSubtitle={showPalaceSubtitle}
            isTempAi={isTempAi}
            showResetAction={Boolean(onResetAnswer)}
            showDeleteAction={Boolean(onDeleteQuestion)}
            finishLabel={finishLabel}
            fontScalePercent={fontScalePercent}
          />
        ) : null}
        <div
          key={question.id}
          style={{ '--qf-accent': accent } as CSSProperties}
          className={`qf-card-surface qf-card-active ${isAiCard ? 'qf-card-ai' : ''} ${animClass}`}
        >
        <div className="qf-card-glow" aria-hidden="true" />
        <div className="qf-card-hairline" aria-hidden="true" />

        {/* Card header: progress + type tag on left, mark/delete actions on right */}
        <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-qf-border)] px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {questionCount > 0 ? (
              <span
                data-testid="pwa-quiz-position"
                className="inline-flex h-6 shrink-0 items-center rounded-full bg-[var(--color-qf-glass)] px-2 text-[11px] font-semibold tabular-nums text-[var(--color-qf-ink-soft)]"
              >
                {index + 1} / {questionCount}
              </span>
            ) : null}
            {isAiCard ? (
              <span
                data-testid="pwa-ai-remediation-chip"
                className="qf-chip h-6 shrink-0 px-2.5 text-[11px] font-semibold"
                style={{ '--qf-chip-color': 'var(--color-qf-variant)' } as CSSProperties}
              >
                {formatAiBadgeLabel(question)}
              </span>
            ) : (
              <span
                className="qf-chip h-6 shrink-0 px-2.5 text-[11px] font-semibold"
                style={{ '--qf-chip-color': accent } as CSSProperties}
              >
                <span className="size-1.5 rounded-full" style={{ backgroundColor: accent }} />
                {typeLabel}
              </span>
            )}
            {!showPalaceSubtitle && palaceTitle ? (
              <span className="hidden min-w-0 truncate text-[11px] text-[var(--color-qf-faint)] sm:inline">
                · {palaceTitle}
              </span>
            ) : null}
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
                {onResetAnswer ? (
                  <button
                    type="button"
                    aria-label="撤销本题作答"
                    title="撤销作答（PC 快捷键 Ctrl+Z）"
                    disabled={!answered && Object.keys(state).length === 0}
                    onClick={() => {
                      playPwaJellyPress()
                      onResetAnswer()
                    }}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-40"
                    style={{
                      borderColor: 'var(--color-qf-border)',
                      backgroundColor: 'var(--color-qf-glass)',
                      color: 'var(--color-qf-muted)',
                    }}
                  >
                    <Undo2 className="size-3.5" />
                    撤销
                  </button>
                ) : null}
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
        >
          {topNoticeSlot ? <div className="mb-2.5 shrink-0">{topNoticeSlot}</div> : null}
          {/* 题目一律贴顶：原来没作答时垂直居中，内容一变高（选中提示、词卡放进分类、揭晓）整块就上下跳。 */}
          <div className="py-0.5">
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
                {afterAnswerSlot}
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
              <span>{hasNext ? '下一题' : finishLabel}</span>
              {hasNext ? (
                <ArrowDown className="qf-nudge size-4" />
              ) : (
                <Check className="size-4" />
              )}
            </button>
          </div>
        ) : null}
        </div>
        {mountNextNeighbor && nextQuestion ? (
          <PwaSwipeNeighborCard
            position="next"
            question={nextQuestion}
            state={nextState ?? {}}
            index={index + 1}
            questionCount={questionCount}
            palaceTitle={nextPalaceTitle ?? palaceTitle}
            showPalaceSubtitle={showPalaceSubtitle}
            isTempAi={isTempAi}
            showResetAction={Boolean(onResetAnswer)}
            showDeleteAction={Boolean(onDeleteQuestion)}
            finishLabel={finishLabel}
            fontScalePercent={fontScalePercent}
          />
        ) : null}
      </div>
    </div>
  )
}
