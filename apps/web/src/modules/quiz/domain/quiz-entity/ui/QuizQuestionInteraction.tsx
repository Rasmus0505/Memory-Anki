import { useCallback, useLayoutEffect, useRef, type ComponentType } from 'react'
import type { PalaceQuizQuestion, PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Badge } from '@/shared/components/ui/badge'
import { cn } from '@/shared/lib/utils'
import {
  ClozeChoiceJellyBlock,
  StatementSetJellyBlock,
} from '@/modules/quiz/domain/quiz-entity/ui/QuizJellyAdvancedTypes'
import {
  CategorizationJellyBlock,
  MatchingJellyBlock,
  OrderingJellyBlock,
  type JellyBlockProps,
} from '@/modules/quiz/domain/quiz-entity/ui/QuizJellyStructuredTypes'
import {
  canSwitchQuizAnswerMode,
  isQuizChoiceAttemptClosed,
  isQuizSubjectivePresentation,
  mcqReferenceAnswer,
  mcqSubjectiveReferenceAnswer,
  quizInteractionRestoreKey,
} from '@/modules/quiz/domain/quiz-entity/model/quizAnswerMode'
import type { QuizRuntimeState } from '@/modules/quiz/domain/quiz-entity/model/quizRuntime'
import {
  QuizAnswerModeToggle,
  ShortAnswerBlock,
} from '@/modules/quiz/domain/quiz-entity/ui/QuizShortAnswerBlock'
import { QuizQuestionMarkToggle } from '@/modules/quiz/domain/quiz-entity/ui/QuizQuestionMarkToggle'
import {
  showAnswerDurationBubble,
  type AnswerDurationBubbleOptions,
} from '@/modules/quiz/domain/quiz-entity/ui/answerDurationBubble'
import { useQuizAnswerMode } from '@/modules/quiz/domain/quiz-entity/ui/useQuizAnswerMode'
import { recordQuizAnswer } from '@/modules/quiz/domain/quiz-entity/model/quizComboStore'
function normalizeText(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, '')
}
function answerMatches(input: string, answer: string, aliases: string[] = []) {
  const normalizedInput = normalizeText(input)
  return [answer, ...aliases].some((candidate) => normalizeText(candidate) === normalizedInput)
}
function renderResolvedFeedback(
  correct: boolean | undefined,
  analysis: string,
  compact: boolean,
  minimal = false,
) {
  if (correct === undefined) return null
  return (
    <div
      className={cn(
        'border text-sm',
        minimal ? 'rounded-xl px-3 py-2.5' : compact ? 'rounded-xl px-4 py-3' : 'rounded-lg px-4 py-3',
        correct ? 'border-success/20 bg-success/5' : 'border-destructive/20 bg-destructive/5',
      )}
    >
      {minimal ? null : (
        <div className={cn('font-medium', correct ? 'text-success' : 'text-destructive')}>
          {correct ? '回答正确' : '再调整一下'}
        </div>
      )}
      <div className={cn(minimal ? 'leading-relaxed text-foreground/90' : 'mt-2 text-muted-foreground')}>
        {analysis || '暂无解析'}
      </div>
    </div>
  )
}
export function QuizQuestionInteraction({
  question,
  state,
  compact = false,
  captureShortcuts = true,
  hideModeToggle = false,
  minimalFeedback = false,
  onStateChange,
  onChoiceResolve,
  onShortAnswerSubmit,
  mark,
  getDurationMs,
  comboScopeKey,
}: {
  question: PalaceQuizQuestion | PalaceQuizQuestionDraft
  state: QuizRuntimeState | undefined
  compact?: boolean
  /** Window-level Enter/Space submit. Off in list views that mount many questions. */
  captureShortcuts?: boolean
  hideModeToggle?: boolean
  minimalFeedback?: boolean
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onChoiceResolve?: (optionId: string | string[], isCorrect: boolean) => void
  onShortAnswerSubmit?: () => void
  mark?: {
    marked: boolean
    disabled?: boolean
    onToggle: (marked: boolean) => void
  }
  /** Milliseconds from the question becoming visible to this attempt. */
  getDurationMs?: (questionId: number) => number | null
  /** Streak owner for the 连对 chip; answers still resolve without it. */
  comboScopeKey?: string | null
}) {
  const currentState = state || {}
  const questionId =
    'id' in question && typeof question.id === 'number' ? question.id : null
  const { mode, updateMode } = useQuizAnswerMode()
  const displayedOptions = question.options || []
  const handleShortAnswerSubmit = useCallback(() => {
    onShortAnswerSubmit?.()
  }, [onShortAnswerSubmit])
  const showDuration = useCallback(
    (anchor: Element | null, options?: AnswerDurationBubbleOptions) => {
      if (questionId == null) return
      showAnswerDurationBubble(anchor, getDurationMs?.(questionId) ?? null, options)
    },
    [getDurationMs, questionId],
  )
  const answerFeedback = useCallback(
    (correct: boolean, placement: NonNullable<AnswerDurationBubbleOptions['placement']>) => {
      if (comboScopeKey) recordQuizAnswer(comboScopeKey, correct)
      return { correct, placement }
    },
    [comboScopeKey],
  )
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const restoreKey = quizInteractionRestoreKey(question, mode)
  const modeToggle = !hideModeToggle && canSwitchQuizAnswerMode(question.question_type) ? (
    <QuizAnswerModeToggle mode={mode} onChange={updateMode} />
  ) : null
  const subjective = isQuizSubjectivePresentation(question.question_type, mode)
  const markControl = mark ? (
    <QuizQuestionMarkToggle
      marked={mark.marked}
      disabled={mark.disabled}
      size={subjective ? 'default' : 'sm'}
      onToggle={mark.onToggle}
    />
  ) : null
  useLayoutEffect(() => {
    if (!captureShortcuts) return
    surfaceRef.current?.focus({ preventScroll: true })
  }, [captureShortcuts, restoreKey])
  function renderBody() {
    if (isQuizSubjectivePresentation(question.question_type, mode) && question.question_type === 'multiple_choice') {
      return (
        <ShortAnswerBlock
          question={question}
          state={state}
          compact={compact}
          referenceAnswer={mcqSubjectiveReferenceAnswer(question) || mcqReferenceAnswer(question)}
          captureShortcuts={captureShortcuts}
          modeToggle={modeToggle}
          extraAction={markControl}
          onStateChange={onStateChange}
          onShortAnswerSubmit={handleShortAnswerSubmit}
          onSubmitted={showDuration}
        />
      )
    }
  if (question.question_type === 'multiple_choice') {
    const correctOptionIds = (question.answer_payload.correct_option_ids || []).map(String)
    if (correctOptionIds.length > 1) {
      const selectedIds = currentState.selectedOptionIds || []
      const choiceAnswered = isQuizChoiceAttemptClosed(currentState)
      const toggle = (optionId: string) => {
        if (choiceAnswered) return
        onStateChange((current) => {
          const picked = current.selectedOptionIds || []
          return {
            ...current,
            selectedOptionIds: picked.includes(optionId)
              ? picked.filter((item) => item !== optionId)
              : [...picked, optionId].sort(),
          }
        })
      }
      const submit = (): boolean | null => {
        if (choiceAnswered || selectedIds.length === 0) return null
        const correct =
          selectedIds.length === correctOptionIds.length &&
          selectedIds.every((item) => correctOptionIds.includes(item))
        onStateChange((current) => ({ ...current, resolved: true, correct }))
        onChoiceResolve?.(selectedIds, correct)
        return correct
      }
      return (
        <div className={cn('grid', compact ? 'gap-2' : 'gap-3')} data-quiz-question-interaction="multi-choice">
          {modeToggle}
          {displayedOptions.map((option, index) => {
            const selected = selectedIds.includes(option.id)
            const correct = correctOptionIds.includes(option.id)
            return (
              <button
                key={option.id}
                type="button"
                data-quiz-option-index={index}
                data-quiz-option-id={option.id}
                disabled={choiceAnswered}
                onClick={() => toggle(option.id)}
                className={cn(
                  'border text-left text-sm transition-colors',
                  compact ? 'rounded-xl px-3 py-2' : 'rounded-lg px-4 py-3',
                  choiceAnswered && correct && 'border-success/30 bg-success/5 text-success',
                  choiceAnswered && selected && !correct && 'border-destructive/30 bg-destructive/5 text-destructive',
                  choiceAnswered && !selected && !correct && 'border-border/70 bg-background/60 text-muted-foreground',
                  !choiceAnswered && selected && 'border-primary/40 bg-primary/10',
                  !choiceAnswered && !selected && 'border-border/70 bg-background/80 hover:border-primary/40 hover:bg-primary/5',
                )}
              >
                <span className="mr-1 inline-block w-[1.25rem] shrink-0 whitespace-pre font-medium">{`${option.id}. `}</span>
                {option.text}
                {selected && !choiceAnswered ? <span className="ml-2 text-xs text-primary">已选</span> : null}
              </button>
            )
          })}
          {!choiceAnswered ? (
            <Button
              type="button"
              size={compact ? 'sm' : 'default'}
              disabled={selectedIds.length === 0}
              data-quiz-submit="true"
              onClick={(event) => {
                const correct = submit()
                if (correct == null) return
                showDuration(event.currentTarget, answerFeedback(correct, 'above'))
              }}
            >
              提交答案
            </Button>
          ) : (
            <div
              className={cn(
                'border border-border/70 bg-background/70',
                minimalFeedback ? 'rounded-xl px-3 py-2.5' : compact ? 'rounded-xl px-3 py-3' : 'rounded-lg px-4 py-4',
              )}
            >
              {minimalFeedback ? (
                <div className="text-sm leading-relaxed">
                  {question.analysis || '暂无解析'}
                </div>
              ) : (
                <>
                  <div className="text-sm font-medium">{currentState.correct ? '回答正确' : '回答错误'}</div>
                  <div className={cn('text-sm text-muted-foreground', compact ? 'mt-1.5' : 'mt-2')}>
                    正确答案：{correctOptionIds.join('')}
                  </div>
                  <div className={cn('text-sm', compact ? 'mt-2' : 'mt-3')}>
                    解析：{question.analysis || '暂无解析'}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )
    }
    const correctOptionId = question.answer_payload.correct_option_id || ''
    const choiceAnswered = isQuizChoiceAttemptClosed(currentState)
    return (
      <div className={cn('grid', compact ? 'gap-2' : 'gap-3')} data-quiz-question-interaction="choice">
        {modeToggle}
        {displayedOptions.map((option, index) => {
          const selected = currentState.selectedOptionId === option.id
          const correct = option.id === correctOptionId
          return (
            <button
              key={option.id}
              type="button"
              data-quiz-option-index={index}
              data-quiz-option-id={option.id}
              disabled={choiceAnswered}
              onClick={(event) => {
                if (choiceAnswered) return
                onStateChange((current) => ({
                  ...current,
                  selectedOptionId: option.id,
                  resolved: true,
                  correct,
                }))
                onChoiceResolve?.(option.id, correct)
                showDuration(event.currentTarget, answerFeedback(correct, 'left-top'))
              }}
              className={cn(
                'border text-left text-sm transition-colors',
                compact ? 'rounded-xl px-3 py-2' : 'rounded-lg px-4 py-3',
                choiceAnswered && correct && 'border-success/30 bg-success/5 text-success',
                choiceAnswered && selected && !correct && 'border-destructive/30 bg-destructive/5 text-destructive',
                choiceAnswered && !selected && !correct && 'border-border/70 bg-background/60 text-muted-foreground',
                !choiceAnswered && 'border-border/70 bg-background/80 hover:border-primary/40 hover:bg-primary/5',
              )}
            >
              <span className="mr-1 inline-block w-[1.25rem] shrink-0 whitespace-pre font-medium">{`${option.id}. `}</span>
              {option.text}
            </button>
          )
        })}
        {choiceAnswered ? (
          <div
            className={cn(
              'border border-border/70 bg-background/70',
              minimalFeedback ? 'rounded-xl px-3 py-2.5' : compact ? 'rounded-xl px-3 py-3' : 'rounded-lg px-4 py-4',
            )}
          >
            {minimalFeedback ? (
              <div className="text-sm leading-relaxed">
                {question.analysis || '暂无解析'}
              </div>
            ) : (
              <>
                <div className="text-sm font-medium">
                  {currentState.correct ? '回答正确' : '回答错误'}
                </div>
                <div className={cn('text-sm text-muted-foreground', compact ? 'mt-1.5' : 'mt-2')}>
                  正确答案：{correctOptionId || '暂无'}
                </div>
                <div className={cn('text-sm', compact ? 'mt-2' : 'mt-3')}>
                  解析：{question.analysis || '暂无解析'}
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
    )
  }
  if (question.question_type === 'true_false') {
    const correctAnswer = Boolean(question.answer_payload.correct_answer)
    const resolved = currentState.trueFalseAnswer !== undefined
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[true, false].map((value, index) => (
            <button
              key={String(value)}
              type="button"
              data-quiz-option-index={index}
              disabled={resolved}
              onClick={(event) => {
                const correct = value === correctAnswer
                onStateChange((current) => ({
                  ...current,
                  trueFalseAnswer: value,
                  resolved: true,
                  correct,
                }))
                showDuration(event.currentTarget, answerFeedback(correct, 'left-top'))
              }}
              className={cn(
                'rounded-lg border px-4 py-4 text-base font-semibold',
                resolved && value === correctAnswer && 'border-success/30 bg-success/5 text-success',
                resolved &&
                  currentState.trueFalseAnswer === value &&
                  value !== correctAnswer &&
                  'border-destructive/30 bg-destructive/5 text-destructive',
                !resolved && 'hover:bg-muted',
              )}
            >
              {value ? '对' : '错'}
            </button>
          ))}
        </div>
        {resolved && !currentState.correct && question.answer_payload.false_explanation ? (
          <div className="rounded-lg border border-warning/20 bg-warning/5 px-4 py-3 text-sm text-warning">
            错误点：{question.answer_payload.false_explanation}
          </div>
        ) : null}
        {renderResolvedFeedback(resolved ? currentState.correct : undefined, question.analysis, compact, minimalFeedback)}
      </div>
    )
  }
  if (question.question_type === 'fill_blank') {
    const blankInputs = currentState.blankInputs || {}
    const submittedBlankIds = currentState.submittedBlankIds || []
    const blanks = question.answer_payload.blanks || []
    const submitAll = () => {
      const allCorrect = blanks.every((blank) =>
        answerMatches(blankInputs[blank.id] || '', blank.answer, blank.aliases),
      )
      onStateChange((current) => ({
        ...current,
        submittedBlankIds: blanks.map((blank) => blank.id),
        resolved: true,
        correct: allCorrect,
      }))
      return allCorrect
    }
    return (
      <div className="space-y-3">
        {blanks.map((blank) => {
          const submitted = submittedBlankIds.includes(blank.id)
          const correct = answerMatches(blankInputs[blank.id] || '', blank.answer, blank.aliases)
          return (
            <div key={blank.id} className="rounded-lg border border-border/70 px-4 py-3">
              <div className="text-sm font-medium">{blank.id}</div>
              <div className="mt-2 flex gap-2">
                <Input
                  value={blankInputs[blank.id] || ''}
                  onChange={(event) =>
                    onStateChange((current) => ({
                      ...current,
                      blankInputs: {
                        ...(current.blankInputs || {}),
                        [blank.id]: event.target.value,
                      },
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    onStateChange((current) => ({
                      ...current,
                      submittedBlankIds: Array.from(
                        new Set([...(current.submittedBlankIds || []), blank.id]),
                      ),
                    }))
                  }}
                  placeholder="输入后按 Enter 提交此空"
                />
                {submitted ? (
                  <Badge variant={correct ? 'secondary' : 'destructive'}>
                    {correct ? '正确' : `答案：${blank.answer}`}
                  </Badge>
                ) : null}
              </div>
            </div>
          )
        })}
        <Button
          type="button"
          onClick={(event) => {
            const correct = submitAll()
            showDuration(event.currentTarget, answerFeedback(correct, 'above'))
          }}
        >
          提交全部
        </Button>
        {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact, minimalFeedback)}
      </div>
    )
  }

  const JELLY_BLOCK_BY_TYPE: Record<string, ComponentType<JellyBlockProps>> = {
    matching: MatchingJellyBlock,
    ordering: OrderingJellyBlock,
    categorization: CategorizationJellyBlock,
    statement_set: StatementSetJellyBlock,
    cloze_choice: ClozeChoiceJellyBlock,
  }
  const JellyBlock = JELLY_BLOCK_BY_TYPE[question.question_type]
  if (JellyBlock) {
    return (
      <JellyBlock
        question={question}
        currentState={currentState}
        compact={compact}
        onStateChange={onStateChange}
        showDuration={showDuration}
        answerFeedback={answerFeedback}
        renderResolvedFeedback={(correct, analysis, isCompact) =>
          renderResolvedFeedback(correct, analysis, isCompact, minimalFeedback)
        }
      />
    )
  }

  return (
    <ShortAnswerBlock
      question={question}
      state={state}
      compact={compact}
      referenceAnswer={question.answer_payload.reference_answer || ''}
      captureShortcuts={captureShortcuts}
      modeToggle={null}
      extraAction={markControl}
      onStateChange={onStateChange}
      onShortAnswerSubmit={handleShortAnswerSubmit}
      onSubmitted={showDuration}
    />
    )
  }

  return (
    <div
      ref={surfaceRef}
      tabIndex={-1}
      className="outline-none"
      data-quiz-shortcut-surface=""
    >
      {renderBody()}
      {subjective ? null : markControl}
    </div>
  )
}
