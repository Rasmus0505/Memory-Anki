import type { CSSProperties } from 'react'
import { Bookmark, Trash2 } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { getQuestionTypeLabel, isAiRemediationQuestion, type QuizRuntimeState } from '@/modules/quiz/public'
import { formatAiBadgeLabel } from '../remediation/QuizAiCardChrome'
import { playPwaJellyPress } from './pwaQuizJellyAudio'

function resolveAccent(question: PalaceQuizQuestion, state: QuizRuntimeState, isAiCard: boolean) {
  if (state.resolved) return state.correct === false ? 'var(--color-qf-bad)' : 'var(--color-qf-ok)'
  if (isAiCard) return 'var(--color-qf-variant)'
  if (question.marked) return 'var(--color-qf-rose)'
  switch (question.question_type) {
    case 'multiple_choice':
      return (question.answer_payload.correct_option_ids?.length ?? 0) > 1 ? 'var(--color-qf-violet)' : 'var(--color-qf-sky)'
    case 'true_false':
    case 'statement_set':
      return 'var(--color-qf-variant)'
    case 'matching':
    case 'categorization':
      return 'var(--color-qf-sky)'
    case 'ordering':
    case 'cloze_choice':
    case 'short_answer':
      return 'var(--color-qf-amber)'
    default:
      return 'var(--color-qf-violet)'
  }
}

export function swipeCardAppearance(question: PalaceQuizQuestion, state: QuizRuntimeState) {
  const isAiCard = isAiRemediationQuestion(question)
  return { isAiCard, accent: resolveAccent(question, state, isAiCard) }
}

export function PwaSwipeHeader({
  question,
  index,
  questionCount,
  isAiCard,
  accent,
  onToggleMark,
  onDeleteQuestion,
  showDeleteAction = Boolean(onDeleteQuestion),
}: {
  question: PalaceQuizQuestion
  index: number
  questionCount: number
  isAiCard: boolean
  accent: string
  onToggleMark?: (marked: boolean) => void
  onDeleteQuestion?: () => void
  showDeleteAction?: boolean
}) {
  const Header = onToggleMark ? 'header' : 'div'
  const bookmark = <Bookmark className="size-3.5" style={{ fill: question.marked ? 'var(--color-qf-rose)' : 'none' }} />
  const neutralStyle = {
    borderColor: 'var(--color-qf-border)',
    backgroundColor: 'var(--color-qf-glass)',
    color: 'var(--color-qf-muted)',
  }
  const markStyle = question.marked ? {
    borderColor: 'color-mix(in srgb, var(--color-qf-rose) 48%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--color-qf-rose) 16%, transparent)',
    color: 'var(--color-qf-rose)',
  } : neutralStyle
  const actionClass = 'inline-flex size-7 shrink-0 items-center justify-center rounded-full border'

  return (
    <Header className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-qf-border)] px-3.5 py-2">
      <div className="flex min-w-0 items-center gap-1.5">
        {questionCount > 0 ? (
          <span
            data-testid={onToggleMark ? 'pwa-quiz-position' : undefined}
            className="inline-flex h-6 shrink-0 items-center rounded-full bg-[var(--color-qf-glass)] px-2 text-[11px] font-semibold tabular-nums text-[var(--color-qf-ink-soft)]"
          >
            {index + 1} / {questionCount}
          </span>
        ) : null}
        <span
          data-testid={isAiCard && onToggleMark ? 'pwa-ai-remediation-chip' : undefined}
          className="qf-chip h-6 shrink-0 px-2.5 text-[11px] font-semibold"
          style={{ '--qf-chip-color': isAiCard ? 'var(--color-qf-variant)' : accent } as CSSProperties}
        >
          {!isAiCard ? <span className="size-1.5 rounded-full" style={{ backgroundColor: accent }} /> : null}
          {isAiCard ? formatAiBadgeLabel(question) : getQuestionTypeLabel(question.question_type)}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {onToggleMark ? (
          <button
            type="button"
            aria-label={question.marked ? '取消标记' : '标记本题'}
            aria-pressed={Boolean(question.marked)}
            onClick={() => {
              playPwaJellyPress()
              onToggleMark(!question.marked)
            }}
            className={`${actionClass} transition-colors`}
            style={markStyle}
          >
            {bookmark}
          </button>
        ) : (
          <span className={actionClass} style={markStyle}>{bookmark}</span>
        )}
        {onDeleteQuestion ? (
          <button
            type="button"
            aria-label="删除本题"
            title="移入回收站"
            onClick={() => {
              playPwaJellyPress()
              onDeleteQuestion()
            }}
            className={`${actionClass} transition-colors hover:text-[var(--color-qf-bad)]`}
            style={neutralStyle}
          >
            <Trash2 className="size-3.5" />
          </button>
        ) : showDeleteAction ? (
          <span className={actionClass} style={neutralStyle}><Trash2 className="size-3.5" /></span>
        ) : null}
      </div>
    </Header>
  )
}
