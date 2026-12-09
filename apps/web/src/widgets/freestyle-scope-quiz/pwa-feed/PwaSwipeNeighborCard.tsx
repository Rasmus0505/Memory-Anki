import type { CSSProperties } from 'react'
import { ArrowDown, Bookmark, Check, Trash2, Undo2 } from 'lucide-react'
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
  palaceTitle = '',
  showPalaceSubtitle = false,
  isTempAi = false,
  showResetAction = false,
  showDeleteAction = false,
  finishLabel = '完成',
  fontScalePercent,
}: {
  position: 'prev' | 'next'
  question: PalaceQuizQuestion
  state: QuizRuntimeState
  index?: number
  questionCount?: number
  palaceTitle?: string
  showPalaceSubtitle?: boolean
  isTempAi?: boolean
  showResetAction?: boolean
  showDeleteAction?: boolean
  finishLabel?: string
  fontScalePercent: number
}) {
  const answered = Boolean(state.resolved)
  const isAiCard = isTempAi || isAiRemediationQuestion(question)
  const accent = isAiCard && !answered ? 'var(--color-qf-variant)' : resolveAccent(question, state)
  const typeLabel = getQuestionTypeLabel(question.question_type)
  const options = Array.isArray(question.options) ? question.options.slice(0, 6) : []
  const correctIds = new Set(
    question.answer_payload.correct_option_ids
      ?? (question.answer_payload.correct_option_id ? [question.answer_payload.correct_option_id] : []),
  )
  const selectedIds = new Set(
    state.selectedOptionIds ?? (state.selectedOptionId ? [state.selectedOptionId] : []),
  )
  const hasNextForCard = index != null && questionCount > 0 ? index < questionCount - 1 : position === 'prev'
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
            {!showPalaceSubtitle && palaceTitle ? (
              <span className="hidden min-w-0 truncate text-[11px] text-[var(--color-qf-faint)] sm:inline">
                · {palaceTitle}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isTempAi ? (
              <span
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium"
                style={{
                  borderColor: 'color-mix(in srgb, var(--color-qf-amber) 48%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--color-qf-amber) 14%, transparent)',
                  color: 'var(--color-qf-amber)',
                }}
              >
                <Bookmark className="size-3.5" />
                收录
              </span>
            ) : (
              <>
                {showResetAction ? (
                  <span
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium"
                    style={{
                      opacity: !answered && Object.keys(state).length === 0 ? 0.4 : 1,
                      borderColor: 'var(--color-qf-border)',
                      backgroundColor: 'var(--color-qf-glass)',
                      color: 'var(--color-qf-muted)',
                    }}
                  >
                    <Undo2 className="size-3.5" />
                    撤销
                  </span>
                ) : null}
                <span
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium"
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
                </span>
                {showDeleteAction ? (
                  <span
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      borderColor: 'var(--color-qf-border)',
                      backgroundColor: 'var(--color-qf-glass)',
                      color: 'var(--color-qf-muted)',
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </span>
                ) : null}
              </>
            )}
          </div>
        </div>

        <div
          className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-3.5 py-3"
          style={{ fontSize: `${Math.max(85, Math.min(130, fontScalePercent))}%` }}
        >
          <div className="py-0.5">
            {showPalaceSubtitle && palaceTitle ? (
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
                        style={{
                          backgroundColor: optBg,
                          boxShadow: optRing,
                        }}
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
          <div className="relative z-10 shrink-0 px-3.5 pb-2.5 pt-1.5">
            <div
              data-tone={ctaTone}
              className="qf-cta flex h-11 w-full items-center justify-between px-4 text-[14px]"
            >
              <span>{hasNextForCard ? '下一题' : finishLabel}</span>
              {hasNextForCard ? <ArrowDown className="size-4" /> : <Check className="size-4" />}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
