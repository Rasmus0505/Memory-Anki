import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  PalaceQuizQuestion,
  PalaceQuizQuestionDraft,
  PalaceShortAnswerFeedback,
} from '@/shared/api/contracts'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Textarea } from '@/shared/components/ui/textarea'
import { cn } from '@/shared/lib/utils'
import { rewriteMcqForSubjective } from '@/modules/quiz/domain/quiz-entity/model/mcqSubjectiveRewrite'
import {
  formatMcqSubjectiveAnalysis,
  mcqRevealOptions,
  type QuizAnswerMode,
} from '@/modules/quiz/domain/quiz-entity/model/quizAnswerMode'
import type { QuizRuntimeState } from '@/modules/quiz/domain/quiz-entity/model/quizRuntime'
import {
  gradeShortAnswerKeypoints,
  suggestSelfRating,
  type ShortAnswerKeypoint,
} from '@/modules/quiz/domain/quiz-entity/model/shortAnswerKeypoints'
import { useQuizFeelConfig } from '@/modules/quiz/domain/quiz-entity/feel/QuizFeelContext'
import { soundKeywordHit, soundKeywordMiss, soundSelfRate } from '@/modules/quiz/domain/quiz-entity/feel/quizFeelSound'
import { flourish } from '@/modules/quiz/domain/quiz-entity/feel/quizFeelFx'

type SelfRating = NonNullable<QuizRuntimeState['selfRating']>
const SELF_RATINGS: { value: SelfRating; label: string; hint: string }[] = [
  { value: 'remembered', label: '记住了', hint: '算答对' },
  { value: 'fuzzy', label: '有点模糊', hint: '进补漏' },
  { value: 'forgot', label: '忘了', hint: '进补漏' },
]

/** 要点灯：提交后逐个点亮命中的要点（一个比一个高的音），漏掉的留虚线框。 */
function KeypointLamps({ points, animate }: { points: ShortAnswerKeypoint[]; animate: boolean }) {
  const { flavor } = useQuizFeelConfig()
  const [lit, setLit] = useState(animate ? 0 : points.length)
  useEffect(() => {
    if (!animate) return
    let hitIndex = 0
    const timers = points.map((point, index) =>
      window.setTimeout(() => {
        setLit(index + 1)
        if (point.hit) soundKeywordHit(flavor, hitIndex++)
        else soundKeywordMiss(flavor)
      }, 220 + index * 170),
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [animate, flavor, points])
  const litHits = points.slice(0, lit).filter((point) => point.hit).length
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
        <span>要点对照</span>
        <span className="tabular-nums">命中 {litHits} / {points.length}</span>
      </div>
      <div data-feel-points="">
        {points.map((point, index) => (
          <span key={`${index}-${point.text}`} data-feel-point="" data-lit={index < lit ? (point.hit ? 'hit' : 'miss') : undefined}>
            <span aria-hidden="true">{index < lit ? (point.hit ? '●' : '○') : '·'}</span>
            <span>{point.text}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

function renderShortAnswerFeedback(feedback: PalaceShortAnswerFeedback, compact: boolean) {
  const verdictLabel =
    feedback.verdict === 'correct'
      ? '基本正确'
      : feedback.verdict === 'partial'
        ? '部分正确'
        : '需要重学'
  const verdictVariant =
    feedback.verdict === 'correct'
      ? 'success'
      : feedback.verdict === 'partial'
        ? 'secondary'
        : 'destructive'
  const hitPoints = feedback.hit_points || []
  const missedPoints = feedback.missed_points || []

  return (
    <div
      className={cn(
        'rounded-xl border border-primary/20 bg-primary/5 px-3 py-3',
        compact ? 'mt-3' : 'mt-4',
      )}
    >
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        AI点评
        {feedback.verdict ? <Badge variant={verdictVariant}>{verdictLabel}</Badge> : null}
      </div>
      {feedback.resolved_ai?.model_label ? (
        <div className="mb-2 text-xs text-muted-foreground">
          实际模型：{feedback.resolved_ai.model_label}
        </div>
      ) : null}
      {feedback.verdict ? (
        <div className="space-y-2 text-sm">
          {hitPoints.length > 0 ? (
            <div>
              <div className="font-medium text-success">答到的要点</div>
              <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                {hitPoints.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {missedPoints.length > 0 ? (
            <div>
              <div className="font-medium text-destructive">遗漏或有偏差</div>
              <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                {missedPoints.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {feedback.suggestion ? (
            <div>
              <div className="font-medium">建议</div>
              <p className="mt-1 text-muted-foreground">{feedback.suggestion}</p>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="whitespace-pre-wrap text-sm text-muted-foreground">
          {feedback.feedback_text}
        </div>
      )}
    </div>
  )
}

export function QuizAnswerModeToggle({
  mode,
  onChange,
}: {
  mode: QuizAnswerMode
  onChange: (mode: QuizAnswerMode) => void
}) {
  return (
    <div className="flex justify-end">
      <div
        role="group"
        aria-label="答题方式"
        className="inline-flex rounded-full border border-border/70 bg-background/60 p-0.5 text-xs"
      >
        {(['choice', 'subjective'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => onChange(value)}
            className={cn(
              'rounded-full px-2.5 py-1 font-medium transition-colors',
              mode === value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {value === 'choice' ? '选择' : '主观'}
          </button>
        ))}
      </div>
    </div>
  )
}

const TEXT_ENTRY_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

function isShortcutSubmitKey(event: {
  key: string
  shiftKey: boolean
  altKey: boolean
  isComposing: boolean
}) {
  if (event.isComposing) return false
  if (event.key === 'Enter') return !event.shiftKey && !event.altKey
  return event.key === ' '
}

function belongsToShortAnswerSurface(root: HTMLElement | null, target: HTMLElement) {
  if (!root) return true
  if (root.contains(target)) return true
  const surface = target.closest('[data-quiz-shortcut-surface]')
  return Boolean(surface && surface.contains(root))
}

export function ShortAnswerBlock({
  question,
  state,
  compact,
  referenceAnswer,
  captureShortcuts,
  modeToggle,
  extraAction,
  onStateChange,
  onShortAnswerSubmit,
  onSubmitted,
}: {
  question: PalaceQuizQuestion | PalaceQuizQuestionDraft
  state: QuizRuntimeState | undefined
  compact: boolean
  referenceAnswer: string
  captureShortcuts: boolean
  modeToggle: ReactNode
  extraAction?: ReactNode
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onShortAnswerSubmit?: () => void
  onSubmitted?: (anchor: Element | null) => void
}) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const currentState = state || {}
  const submitted =
    question.question_type === 'multiple_choice'
      ? Boolean(currentState.shortAnswerSubmitted)
      : Boolean(currentState.shortAnswerSubmitted || currentState.resolved)
  const submittedRef = useRef(submitted)
  submittedRef.current = submitted
  const answerText = currentState.shortAnswerText || ''
  const { flavor } = useQuizFeelConfig()
  const justSubmittedRef = useRef(false)

  const submit = useCallback(
    (anchor?: Element | null) => {
      if (submittedRef.current) return
      submittedRef.current = true
      justSubmittedRef.current = true
      onStateChange((current) => ({
        ...current,
        shortAnswerSubmitted: true,
        shortAnswerFeedback: null,
      }))
      onShortAnswerSubmit?.()
      onSubmitted?.(anchor ?? rootRef.current)
    },
    [onShortAnswerSubmit, onStateChange, onSubmitted],
  )

  const revealOptions = question.question_type === 'multiple_choice'
    ? mcqRevealOptions(question)
    : []
  const subjectiveRewrite =
    question.question_type === 'multiple_choice'
      ? rewriteMcqForSubjective({
          stem: question.stem,
          options: question.options,
          correctOptionId: question.answer_payload?.correct_option_id,
        })
      : null

  const lampReference = subjectiveRewrite?.referenceAnswer || referenceAnswer
  const keypoints = useMemo(
    () => (submitted ? gradeShortAnswerKeypoints(lampReference, answerText) : []),
    [answerText, lampReference, submitted],
  )
  const needsRating = submitted && !currentState.resolved
  const suggested = keypoints.length > 0 ? suggestSelfRating(keypoints) : null
  const rate = useCallback(
    (rating: SelfRating, anchor?: Element | null) => {
      if (rating === 'fuzzy') soundSelfRate(flavor, 'fuzzy')
      flourish(anchor ?? null, rating === 'remembered' ? 'pop' : 'squish')
      onStateChange((current) => ({
        ...current,
        shortAnswerSubmitted: true,
        selfRating: rating,
        resolved: true,
        correct: rating === 'remembered',
      }))
    },
    [flavor, onStateChange],
  )
  useEffect(() => {
    if (!needsRating || !captureShortcuts) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || TEXT_ENTRY_TAGS.has(target.tagName))) return
      const index = ['1', '2', '3'].indexOf(event.key)
      if (index < 0) return
      event.preventDefault()
      const rating = SELF_RATINGS[index]!.value
      rate(rating, rootRef.current?.querySelector(`[data-feel-rate="${rating}"]`))
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [captureShortcuts, needsRating, rate])

  useEffect(() => {
    if (submitted || !captureShortcuts) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isShortcutSubmitKey(event)) return
      const target = event.target
      if (!(target instanceof HTMLElement)) {
        event.preventDefault()
        submit(rootRef.current)
        return
      }
      if (target.isContentEditable || TEXT_ENTRY_TAGS.has(target.tagName)) return
      if (target.closest('button, [role="button"], a, [role="menu"]')) return
      if (!belongsToShortAnswerSurface(rootRef.current, target)) {
        const otherInteraction = target.closest('[data-quiz-question-interaction]')
        if (otherInteraction) return
      }
      event.preventDefault()
      submit(rootRef.current)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [captureShortcuts, submitted, submit])

  return (
    <div ref={rootRef} className="space-y-3" data-quiz-question-interaction="short-answer">
      {modeToggle}
      <Textarea
        value={answerText}
        disabled={submitted}
        onChange={(event) =>
          onStateChange((current) => ({
            ...current,
            shortAnswerText: event.target.value,
          }))
        }
        onKeyDown={(event) => {
          if (submitted) return
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
            event.preventDefault()
            submit(rootRef.current)
            return
          }
          if (event.key === ' ' && !answerText.trim()) {
            event.preventDefault()
            submit(rootRef.current)
          }
        }}
        rows={compact ? 4 : 5}
        placeholder="先写下你的答案，再点击提交"
      />
      <div className="flex flex-wrap items-center gap-2">
        {!submitted ? (
          <Button
            type="button"
            data-feel-submit=""
            onClick={(event) => submit(event.currentTarget)}
          >
            提交答案
          </Button>
        ) : null}
        {extraAction}
        {!submitted ? (
          <span className="text-xs text-muted-foreground">Enter 提交，Shift+Enter 换行</span>
        ) : null}
      </div>
      {submitted && keypoints.length > 0 ? (
        <KeypointLamps points={keypoints} animate={justSubmittedRef.current} />
      ) : null}
      {needsRating ? (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-muted-foreground">对照要点，自己判一下<span className="hidden lg:inline">（键盘 1 / 2 / 3）</span></div>
          <div data-feel-selfrate="">
            {SELF_RATINGS.map((option) => (
              <button
                key={option.value}
                type="button"
                data-feel-item=""
                data-feel-rate={option.value}
                data-feel-picked={suggested === option.value ? 'true' : undefined}
                onClick={(event) => rate(option.value, event.currentTarget)}
                className={cn(
                  'border transition-colors',
                  option.value === 'remembered' ? 'border-success/40 bg-success/10' : option.value === 'fuzzy' ? 'border-warning/40 bg-warning/10' : 'border-border/70 bg-background/80',
                )}
              >
                {option.label}
                <small>{suggested === option.value ? '建议 · ' : ''}{option.hint}</small>
              </button>
            ))}
          </div>
        </div>
      ) : currentState.selfRating ? (
        <div data-feel-explain="" className="text-xs font-semibold text-muted-foreground">
          自评：{SELF_RATINGS.find((option) => option.value === currentState.selfRating)?.label}
        </div>
      ) : null}
      {currentState.shortAnswerSubmitted ? (
        <div data-feel-explain=""

          className={cn(
            'border border-border/70 bg-background/70 text-sm',
            compact ? 'rounded-xl px-3 py-3' : 'rounded-lg px-4 py-4',
          )}
        >
          {subjectiveRewrite ? (
            revealOptions.length > 0 ? (
              <>
                <div className="font-medium">选项</div>
                <ul className={cn('space-y-1 text-sm text-muted-foreground', compact ? 'mt-1.5' : 'mt-2')}>
                  {revealOptions.map((option) => (
                    <li key={option.id}>{`${option.id}. ${option.text}`}</li>
                  ))}
                </ul>
              </>
            ) : null
          ) : (
            <>
              <div className="font-medium">参考答案</div>
              <div className={cn('whitespace-pre-wrap text-muted-foreground', compact ? 'mt-1.5' : 'mt-2')}>
                {referenceAnswer || '暂无参考答案'}
              </div>
            </>
          )}
          <div className={cn('font-medium', compact ? 'mt-3' : 'mt-4')}>解析</div>
          <div className={cn('whitespace-pre-wrap text-muted-foreground', compact ? 'mt-1.5' : 'mt-2')}>
            {subjectiveRewrite
              ? formatMcqSubjectiveAnalysis(
                  subjectiveRewrite.referenceAnswer || referenceAnswer,
                  question.analysis,
                )
              : question.analysis || '暂无解析'}
          </div>
          {currentState.shortAnswerFeedback
            ? renderShortAnswerFeedback(currentState.shortAnswerFeedback, compact)
            : null}
        </div>
      ) : null}
    </div>
  )
}
