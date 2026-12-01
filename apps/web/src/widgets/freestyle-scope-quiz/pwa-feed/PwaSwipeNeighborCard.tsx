import type { CSSProperties } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { isAiRemediationQuestion, type QuizRuntimeState } from '@/modules/quiz/public'
import { getQuestionTypeLabel } from '@/modules/quiz/ui/palace-quiz/model/palaceQuizPage'
import { formatAiBadgeLabel } from '../remediation/QuizAiCardChrome'
import { PWA_SWIPE_CARD_GAP_PX } from './useDouyinSwipePhysics'

function resolveAccent(question: PalaceQuizQuestion, state: QuizRuntimeState): string {
  if (state.resolved) {
    return state.correct === false ? 'var(--color-qf-bad)' : 'var(--color-qf-ok)'
  }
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
  if (question.question_type === 'ordering' || question.question_type === 'cloze_choice' || question.question_type === 'short_answer') {
    return 'var(--color-qf-amber)'
  }
  return 'var(--color-qf-violet)'
}

/**
 * Lightweight, non-interactive mirror of an adjacent question card mounted only
 * during an active vertical swipe so the next/previous card glides in smoothly
 * attached to the user's finger (Douyin-style).
 */
export function PwaSwipeNeighborCard({
  position,
  question,
  state,
  index,
  questionCount = 0,
  isTempAi = false,
  fontScalePercent,
}: {
  position: 'prev' | 'next'
  question: PalaceQuizQuestion
  state: QuizRuntimeState
  index?: number
  questionCount?: number
  isTempAi?: boolean
  fontScalePercent: number
}) {
  const answered = Boolean(state.resolved)
  const isAiCard = isTempAi || isAiRemediationQuestion(question)
  const accent = isAiCard && !answered ? 'var(--color-qf-variant)' : resolveAccent(question, state)
  const typeLabel = getQuestionTypeLabel(question.question_type)
  const options = Array.isArray(question.options) ? question.options.slice(0, 6) : []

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

        <div className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-qf-border)] px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {index != null && questionCount > 0 ? (
              <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-[var(--color-qf-glass)] px-2 text-[11px] font-semibold tabular-nums text-[var(--color-qf-ink-soft)]">
                {index + 1} / {questionCount}
              </span>
            ) : null}
            {isAiCard ? (
              <span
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
          </div>
        </div>

        <div
          className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-3.5 py-3"
          style={{ fontSize: `${Math.max(85, Math.min(130, fontScalePercent))}%` }}
        >
          <div className={answered ? 'space-y-3' : 'my-auto space-y-3 py-0.5'}>
            <div className="text-[1.125rem] leading-[1.58] tracking-[-0.005em] text-[var(--color-qf-ink-strong)]">
              {question.stem}
            </div>
            {options.length > 0 ? (
              <div className="space-y-2.5">
                {options.map((opt) => (
                  <div
                    key={opt.id}
                    className="flex items-start gap-2.5 rounded-[18px] px-3.5 py-3 text-[0.9375rem] leading-[1.48] text-[var(--color-qf-ink)]"
                    style={{
                      backgroundColor: 'var(--color-qf-elevated)',
                      boxShadow: 'var(--shadow-qf-clay)',
                    }}
                  >
                    <span className="shrink-0 font-semibold text-[var(--color-qf-muted)]">{opt.id}.</span>
                    <span className="min-w-0 flex-1">{opt.text}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
