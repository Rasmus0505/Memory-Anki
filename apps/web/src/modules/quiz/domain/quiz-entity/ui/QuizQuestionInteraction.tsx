import { useCallback, useLayoutEffect, useRef, type ComponentType, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import type { PalaceQuizQuestion, PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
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
import { QuizAnswerModeToggle, ShortAnswerBlock } from '@/modules/quiz/domain/quiz-entity/ui/QuizShortAnswerBlock'
import { QuizQuestionMarkToggle } from '@/modules/quiz/domain/quiz-entity/ui/QuizQuestionMarkToggle'
import {
  showAnswerDurationBubble,
  type AnswerDurationBubbleOptions,
} from '@/modules/quiz/domain/quiz-entity/ui/answerDurationBubble'
import { useQuizAnswerMode } from '@/modules/quiz/domain/quiz-entity/ui/useQuizAnswerMode'
import { QuizFeelSurface } from '@/modules/quiz/domain/quiz-entity/feel/QuizFeelSurface'

export type FeelVerdict = 'ok' | 'bad' | 'miss' | 'answer' | 'idle'

/** 揭晓后的浅色页面兜底配色（深色刷题流里由 quiz-feel.css 按 data-feel-verdict 覆盖）。 */
export /** 对 / 错图标：位置一直占着（没揭晓时透明），揭晓时选项文字不会因为多出一个图标而重新折行。 */
function VerdictIcon({ verdict }: { verdict: FeelVerdict | null }) {
  if (verdict === 'bad') return <X aria-label="选错" className="size-4 shrink-0 self-center" />
  return <Check aria-label={verdict === 'ok' ? '选对' : undefined} aria-hidden={verdict === 'ok' ? undefined : true} className={cn('size-4 shrink-0 self-center', verdict !== 'ok' && 'invisible')} />
}

const VERDICT_CLASS: Record<FeelVerdict, string> = {
  ok: 'border-success/40 bg-success/10 text-success',
  bad: 'border-destructive/40 bg-destructive/10 text-destructive',
  miss: 'border-dashed border-success/50 bg-success/5',
  answer: 'border-dashed border-success/50 bg-success/5',
  idle: 'border-border/60 bg-background/60 text-muted-foreground',
}

const SECTION_LINE = /^(\s*)【([^】]{1,12})】(.*)$/
const KEY_SECTIONS = new Set(['核心解析', '答案', '结论', '要点', '核心'])

/**
 * 解析按行排：【题型】【核心解析】这类小标题加粗，核心那一行整句加粗，
 * 其余行保持正文对比度——深色题卡上一眼能扫到重点。
 */
function AnalysisText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, index, lines) => {
        const br = index < lines.length - 1 ? '\n' : ''
        const match = line.match(SECTION_LINE)
        const key = `${index}:${line.length}`
        if (!match) return <span key={key}>{line}{br}</span>
        const [, indent, label, rest] = match
        return (
          <span key={key}>
            {indent}<b className="font-semibold">【{label}】</b>
            {KEY_SECTIONS.has(label) ? <b className="font-semibold">{rest}</b> : rest}
            {br}
          </span>
        )
      })}
    </>
  )
}

export function renderResolvedFeedback(
  correct: boolean | undefined,
  analysis: string,
  compact: boolean,
  minimal = false,
  answerLine?: ReactNode,
) {
  if (correct === undefined) return null
  return (
    <div
      data-feel-explain=""
      className={cn(
        'border text-sm',
        minimal ? 'rounded-xl px-3 py-2.5' : compact ? 'rounded-xl px-4 py-3' : 'rounded-2xl px-4 py-3.5',
        correct ? 'border-success/20 bg-success/5' : 'border-destructive/20 bg-destructive/5',
      )}
    >
      {minimal ? null : (
        <div className={cn('flex items-center gap-1.5 font-semibold', correct ? 'text-success' : 'text-destructive')}>
          {correct ? <Check className="size-4" /> : <X className="size-4" />}
          {correct ? '答对了' : '这题记下来'}
          {answerLine ? <span className="ml-1 font-medium text-foreground/80">· {answerLine}</span> : null}
        </div>
      )}
      <div className={cn('whitespace-pre-wrap leading-relaxed text-foreground', !minimal && 'mt-1.5')}>
        {analysis ? <AnalysisText text={analysis} /> : <span className="text-muted-foreground">暂无解析</span>}
      </div>
    </div>
  )
}

function OptionBadge({ children }: { children: ReactNode }) {
  return <span data-feel-badge="">{children}</span>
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
  mark?: { marked: boolean; disabled?: boolean; onToggle: (marked: boolean) => void }
  /** Milliseconds from the question becoming visible to this attempt. */
  getDurationMs?: (questionId: number) => number | null
  /** Streak owner for the 连对 chip; answers still resolve without it. */
  comboScopeKey?: string | null
}) {
  const currentState = state || {}
  const questionId = 'id' in question && typeof question.id === 'number' ? question.id : null
  const { mode, updateMode } = useQuizAnswerMode()
  const displayedOptions = question.options || []
  const handleShortAnswerSubmit = useCallback(() => { onShortAnswerSubmit?.() }, [onShortAnswerSubmit])
  const showDuration = useCallback(
    (anchor: Element | null, options?: AnswerDurationBubbleOptions) => {
      if (questionId == null) return
      showAnswerDurationBubble(anchor, getDurationMs?.(questionId) ?? null, options)
    },
    [getDurationMs, questionId],
  )
  // 连对计数改由手感外壳在判定瞬间统一记录（所有题型一处），这里只返回气泡参数。
  const answerFeedback = useCallback(
    (correct: boolean, placement: NonNullable<AnswerDurationBubbleOptions['placement']>) => ({ correct, placement }),
    [],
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

  const optionClass = (verdict: FeelVerdict | null, picked: boolean) =>
    cn(
      'group flex w-full items-start gap-2.5 border text-left text-[15px] leading-relaxed transition-colors',
      compact ? 'rounded-xl px-3 py-2.5' : 'rounded-2xl px-4 py-3',
      verdict ? VERDICT_CLASS[verdict] : picked ? 'border-primary/50 bg-primary/10' : 'border-border/70 bg-background/80 hover:border-primary/40 hover:bg-primary/5',
    )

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
          <div className={cn('grid', compact ? 'gap-2' : 'gap-2.5')} data-quiz-question-interaction="multi-choice">
            {modeToggle}
            {/* 这一行答完也留着（换成结果），选项不会在提交那一下整体上移 */}
            <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
              <span>{choiceAnswered ? '多选' : '多选 · 选好后提交'}</span>
              <span className="tabular-nums">{choiceAnswered ? `选了 ${selectedIds.join('') || '—'}` : `已选 ${selectedIds.length}`}</span>
            </div>
            {displayedOptions.map((option, index) => {
              const selected = selectedIds.includes(option.id)
              const correct = correctOptionIds.includes(option.id)
              const verdict: FeelVerdict | null = !choiceAnswered
                ? null
                : selected ? correct ? 'ok' : 'bad' : correct ? 'miss' : 'idle'
              return (
                <button
                  key={option.id}
                  type="button"
                  data-quiz-option-index={index}
                  data-quiz-option-id={option.id}
                  aria-label={`${option.id}. ${option.text}`}
                  data-feel-picked={!choiceAnswered && selected ? 'true' : undefined}
                  data-feel-verdict={verdict ?? undefined}
                  aria-pressed={selected}
                  disabled={choiceAnswered}
                  onClick={() => toggle(option.id)}
                  className={optionClass(verdict, selected)}
                >
                  <OptionBadge>{option.id}</OptionBadge>
                  <span className="min-w-0 flex-1">{option.text}</span>
                  {verdict === 'miss' ? <span className="shrink-0 self-center text-xs font-semibold text-success">漏选</span> : null}
                  <VerdictIcon verdict={verdict} />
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
              renderResolvedFeedback(Boolean(currentState.correct), question.analysis, compact, minimalFeedback, `正确答案 ${correctOptionIds.join('')}`)
            )}
          </div>
        )
      }
      const correctOptionId = question.answer_payload.correct_option_id || ''
      const choiceAnswered = isQuizChoiceAttemptClosed(currentState)
      return (
        <div className={cn('grid', compact ? 'gap-2' : 'gap-2.5')} data-quiz-question-interaction="choice">
          {modeToggle}
          {displayedOptions.map((option, index) => {
            const selected = currentState.selectedOptionId === option.id
            const correct = option.id === correctOptionId
            const verdict: FeelVerdict | null = !choiceAnswered
              ? null
              : selected ? correct ? 'ok' : 'bad' : correct ? 'answer' : 'idle'
            return (
              <button
                key={option.id}
                type="button"
                data-quiz-option-index={index}
                data-quiz-option-id={option.id}
                aria-label={`${option.id}. ${option.text}`}
                data-feel-verdict={verdict ?? undefined}
                disabled={choiceAnswered}
                onClick={(event) => {
                  if (choiceAnswered) return
                  onStateChange((current) => ({...current, selectedOptionId: option.id, resolved: true, correct }))
                  onChoiceResolve?.(option.id, correct)
                  showDuration(event.currentTarget, answerFeedback(correct, 'left-top'))
                }}
                className={optionClass(verdict, false)}
              >
                <OptionBadge>{option.id}</OptionBadge>
                <span className="min-w-0 flex-1">{option.text}</span>
                <VerdictIcon verdict={verdict} />
              </button>
            )
          })}
          {choiceAnswered
            ? renderResolvedFeedback(Boolean(currentState.correct), question.analysis, compact, minimalFeedback, currentState.correct ? null : `正确答案 ${correctOptionId || '暂无'}`)
            : null}
        </div>
      )
    }
    if (question.question_type === 'true_false') {
      const correctAnswer = Boolean(question.answer_payload.correct_answer)
      const resolved = currentState.trueFalseAnswer !== undefined
      return (
        <div className="space-y-3" data-quiz-question-interaction="true-false">
          <div data-feel-tf="">
            {[true, false].map((value, index) => {
              const picked = currentState.trueFalseAnswer === value
              const isAnswer = value === correctAnswer
              const verdict: FeelVerdict | null = !resolved
                ? null
                : picked ? isAnswer ? 'ok' : 'bad' : isAnswer ? 'answer' : 'idle'
              return (
                <button
                  key={String(value)}
                  type="button"
                  data-quiz-option-index={index}
                  aria-label={value ? '对' : '错'}
                  data-feel-verdict={verdict ?? undefined}
                  disabled={resolved}
                  onClick={(event) => {
                    const correct = value === correctAnswer
                    onStateChange((current) => ({...current, trueFalseAnswer: value, resolved: true, correct }))
                    showDuration(event.currentTarget, answerFeedback(correct, 'left-top'))
                  }}
                  className={cn('border', verdict ? VERDICT_CLASS[verdict] : 'border-border/70 bg-background/80 hover:bg-muted')}
                >
                  {value ? <Check /> : <X />}
                  <span>{value ? '对' : '错'}</span>
                  <kbd>{index + 1}</kbd>
                </button>
              )
            })}
          </div>
          {resolved && !currentState.correct && question.answer_payload.false_explanation ? (
            <div data-feel-explain="" className="rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
              错在哪：{question.answer_payload.false_explanation}
            </div>
          ) : null}
          {renderResolvedFeedback(resolved ? currentState.correct : undefined, question.analysis, compact, minimalFeedback)}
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

    // 简答；以及已下线的「填空」旧题：按简答作答、对照参考答案自评，数据不丢。
    const legacyBlankAnswer =
      question.question_type === 'fill_blank'
        ? (question.answer_payload.blanks || []).map((blank) => blank.answer).filter(Boolean).join('；')
        : ''
    return (
      <ShortAnswerBlock
        question={question}
        state={state}
        compact={compact}
        referenceAnswer={question.answer_payload.reference_answer || legacyBlankAnswer}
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
    <div ref={surfaceRef} tabIndex={-1} className="outline-none" data-quiz-shortcut-surface="" >
      <QuizFeelSurface
        question={question}
        state={state}
        subjective={subjective || question.question_type === 'short_answer' || question.question_type === 'fill_blank'}
        comboScopeKey={comboScopeKey}
        getDurationMs={getDurationMs}
      >
        {renderBody()}
      </QuizFeelSurface>
      {subjective ? null : markControl}
    </div>
  )
}
