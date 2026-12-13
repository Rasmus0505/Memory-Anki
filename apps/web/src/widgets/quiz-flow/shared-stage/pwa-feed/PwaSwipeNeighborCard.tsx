import type { CSSProperties } from 'react'
import { ArrowDown, Check, Undo2 } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { PwaSwipeHeader, swipeCardAppearance } from './PwaSwipeHeader'
import { PWA_SWIPE_CARD_GAP_PX } from './useDouyinSwipePhysics'

export function PwaSwipeNeighborCard({
  position,
  question,
  state,
  index,
  questionCount,
  palaceTitle,
  showResetAction,
  showDeleteAction,
  finishLabel,
  fontScalePercent,
}: {
  position: 'prev' | 'next'
  question: PalaceQuizQuestion
  state: QuizRuntimeState
  index: number
  questionCount: number
  palaceTitle: string
  showResetAction: boolean
  showDeleteAction: boolean
  finishLabel: string
  fontScalePercent: number
}) {
  const answered = Boolean(state.resolved)
  const { isAiCard, accent } = swipeCardAppearance(question, state)
  const options = Array.isArray(question.options) ? question.options.slice(0, 6) : []
  const correctIds = new Set(
    question.answer_payload.correct_option_ids
      ?? (question.answer_payload.correct_option_id ? [question.answer_payload.correct_option_id] : []),
  )
  const selectedIds = new Set(state.selectedOptionIds ?? (state.selectedOptionId ? [state.selectedOptionId] : []))
  const hasNextForCard = questionCount > 0 ? index < questionCount - 1 : position === 'prev'
  const ctaTone = answered ? (state.correct === false ? 'bad' : 'ok') : undefined

  const slotTransform = position === 'next'
    ? `translate3d(0, calc(100% + ${PWA_SWIPE_CARD_GAP_PX}px), 0)`
    : `translate3d(0, calc(-100% - ${PWA_SWIPE_CARD_GAP_PX}px), 0)`

  return (
    <div
      aria-hidden="true"
      data-testid={`pwa-swipe-neighbor-${position}`}
      className="pointer-events-none absolute inset-0 flex select-none flex-col"
      style={{ transform: slotTransform }}
    >
      <div
        className={`qf-card-surface ${isAiCard ? 'qf-card-ai' : ''}`}
        style={{ '--qf-accent': accent } as CSSProperties}
      >
        <div className="qf-card-glow" />
        <div className="qf-card-hairline" />

        <PwaSwipeHeader
          question={question}
          index={index}
          questionCount={questionCount}
          isAiCard={isAiCard}
          accent={accent}
          showDeleteAction={showDeleteAction}
        />

        <div
          className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-3.5 py-3"
          style={{ fontSize: `${Math.max(85, Math.min(130, fontScalePercent))}%` }}
        >
          <div className="py-0.5">
            {palaceTitle ? (
              <div className="mb-1.5 truncate text-[11.5px] font-medium text-[var(--color-qf-muted)]">
                {palaceTitle}
              </div>
            ) : null}
            <div className="space-y-3">
              <div className="text-[1.125rem] leading-[1.58] tracking-[-0.005em] text-[var(--color-qf-ink-strong)]">
                {question.stem}
              </div>
              {options.length > 0 ? (
                <div className="space-y-2.5">
                  {options.map((opt) => {
                    const isCorrectOpt = answered && correctIds.has(opt.id)
                    const isWrongSelected = answered && selectedIds.has(opt.id) && !correctIds.has(opt.id)
                    const optBg = isCorrectOpt
                      ? 'color-mix(in srgb, var(--color-qf-ok) 18%, var(--color-qf-elevated))'
                      : isWrongSelected
                        ? 'color-mix(in srgb, var(--color-qf-bad) 18%, var(--color-qf-elevated))'
                        : 'var(--color-qf-elevated)'
                    const optRing = isCorrectOpt
                      ? 'inset 0 0 0 1px color-mix(in srgb, var(--color-qf-ok) 55%, transparent), var(--shadow-qf-clay)'
                      : isWrongSelected
                        ? 'inset 0 0 0 1px color-mix(in srgb, var(--color-qf-bad) 55%, transparent), var(--shadow-qf-clay)'
                        : 'var(--shadow-qf-clay)'
                    return (
                      <div
                        key={opt.id}
                        className="flex items-start gap-2.5 rounded-[18px] px-3.5 py-3 text-[0.9375rem] leading-[1.48] text-[var(--color-qf-ink)]"
                        style={{ backgroundColor: optBg, boxShadow: optRing }}
                      >
                        <span className="shrink-0 font-semibold text-[var(--color-qf-muted)]">{opt.id}.</span>
                        <span className="min-w-0 flex-1">{opt.text}</span>
                      </div>
                    )
                  })}
                </div>
              ) : question.question_type === 'true_false' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {(['正确', '错误'] as const).map((label, idx) => {
                    const val = idx === 0
                    const isCorrectTf = answered && question.answer_payload.correct_answer === val
                    const isWrongTf = answered && state.trueFalseAnswer === val && question.answer_payload.correct_answer !== val
                    const bg = isCorrectTf
                      ? 'color-mix(in srgb, var(--color-qf-ok) 18%, var(--color-qf-elevated))'
                      : isWrongTf
                        ? 'color-mix(in srgb, var(--color-qf-bad) 18%, var(--color-qf-elevated))'
                        : 'var(--color-qf-elevated)'
                    return (
                      <div
                        key={label}
                        className="flex items-center justify-center rounded-[18px] px-3.5 py-3 text-[0.9375rem] font-semibold text-[var(--color-qf-ink)]"
                        style={{ backgroundColor: bg, boxShadow: 'var(--shadow-qf-clay)' }}
                      >
                        {label}
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {answered ? (
          <div className="relative z-10 flex shrink-0 items-center gap-2 px-3.5 pb-2.5 pt-1.5">
            {showResetAction ? (
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--color-qf-border)] bg-[var(--color-qf-glass)] text-[var(--color-qf-muted)]">
                <Undo2 className="size-[18px]" />
              </span>
            ) : null}
            <div data-tone={ctaTone} className="qf-cta flex h-11 min-w-0 flex-1 items-center justify-between px-4 text-[14px]" >
              <span>{hasNextForCard ? '下一题' : finishLabel}</span>
              {hasNextForCard ? <ArrowDown className="size-4" /> : <Check className="size-4" />}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
