import type { ReactNode, RefObject } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import {
  QuizQuestionAnswerSurface,
  QuizQuestionEditForm,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import type { QuizQuestionFormState } from '@/modules/quiz/public'
import { getQuestionTypeLabel } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'

/**
 * 一道题：题头（题号 · 题型 · 宫殿，右侧编辑与删除）、题干与作答区、标记。
 * 「选择 / 主观」作答方式不再放在卡片上，统一在设置里。
 * 真题和补漏共用这一张卡：补漏只多一枚级别徽章（`badge`）、题干上方「补的是哪道错题」（`topSlot`）
 * 和答完后的后果说明（`afterSlot`）。
 */
export function QuestionCard({
  question,
  state,
  position,
  total,
  palaceTitle,
  fontScalePercent,
  interactionRef,
  editing,
  saving,
  onStateChange,
  onChoiceResolve,
  onShortAnswerSubmit,
  getDurationMs,
  onToggleMark,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  comboScopeKey,
  badge,
  topSlot,
  afterSlot,
  accent = 'default',
}: {
  question: PalaceQuizQuestion
  state: QuizRuntimeState | undefined
  position: number
  total: number
  palaceTitle: string
  fontScalePercent: number
  interactionRef: RefObject<HTMLDivElement | null>
  editing: boolean
  saving: boolean
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onChoiceResolve: (optionId: string | string[], isCorrect: boolean) => void
  onShortAnswerSubmit: () => void
  getDurationMs: (questionId: number) => number | null
  onToggleMark: (marked: boolean) => void
  /** 不传就不显示编辑按钮（例如这种题型不能手动编辑） */
  onEdit?: () => void
  onCancelEdit: () => void
  onSaveEdit: (form: QuizQuestionFormState) => void
  onDelete: () => void
  comboScopeKey: string
  badge?: ReactNode
  topSlot?: ReactNode
  afterSlot?: ReactNode
  /** 补漏题用一圈淡紫色描边和真题区分 */
  accent?: 'default' | 'remediation'
}) {
  const resolved = state?.resolved === true
  return (
    <article
      data-testid="quiz-flow-card"
      className={cn(
        'relative flex min-h-0 flex-1 flex-col rounded-[22px] border',
        accent === 'remediation' ? 'border-qf-violet/40' : 'border-qf-border',
        'bg-[linear-gradient(180deg,var(--color-qf-surface-top),var(--color-qf-surface-bottom))]',
        'shadow-[0_18px_40px_-18px_var(--color-qf-shadow),inset_0_1px_0_var(--color-qf-highlight)]',
      )}
    >
      <header className="flex items-center gap-2 px-5 pt-4 text-xs text-qf-muted">
        <span className="rounded-full bg-qf-glass px-2 py-0.5 font-semibold tabular-nums text-qf-ink-soft">
          {position} / {total}
        </span>
        {badge}
        <span className="shrink-0">{getQuestionTypeLabel(question.question_type)}</span>
        <span className="min-w-0 truncate text-qf-faint" title={palaceTitle}>· {palaceTitle}</span>
        {resolved ? (
          <span className={cn('ml-1 font-semibold', state?.correct === false ? 'text-qf-bad' : 'text-qf-ok')}>
            {state?.correct === false ? '答错' : '答对'}
          </span>
        ) : null}
        <span className="flex-1" />
        {onEdit ? (
          <button
            type="button"
            aria-label="编辑本题"
            onClick={onEdit}
            className="rounded-lg p-1.5 text-qf-muted transition hover:-translate-y-px hover:bg-qf-glass-hover hover:text-qf-ink"
          >
            <Pencil className="size-4" />
          </button>
        ) : null}
        <button
          type="button"
          aria-label="删除本题"
          onClick={onDelete}
          className="rounded-lg p-1.5 text-qf-muted transition hover:-translate-y-px hover:bg-qf-glass-hover hover:text-qf-bad"
        >
          <Trash2 className="size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-3 text-qf-ink">
        {topSlot}
        {editing ? (
          <QuizQuestionEditForm
            key={question.id}
            question={question}
            saving={saving}
            onSave={onSaveEdit}
            onCancel={onCancelEdit}
          />
        ) : (
          <QuizQuestionAnswerSurface
            key={question.id}
            question={question}
            state={state}
            fontScalePercent={fontScalePercent}
            interactionRef={interactionRef}
            onStateChange={onStateChange}
            onChoiceResolve={onChoiceResolve}
            onShortAnswerSubmit={onShortAnswerSubmit}
            getDurationMs={getDurationMs}
            comboScopeKey={comboScopeKey}
            hideModeToggle
            mark={{ marked: Boolean(question.marked), onToggle: onToggleMark }}
          />
        )}
        {editing ? null : afterSlot}
      </div>
    </article>
  )
}
