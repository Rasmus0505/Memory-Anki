import { useEffect, useRef, type RefObject } from 'react'
import { CheckCircle2, Clock, HelpCircle } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import {
  QUESTION_MARK_REASONS,
  formatDurationCompact,
  type EnglishPassageAttempt,
  type EnglishPassageQuestion,
  type EnglishQuestionMark,
} from '../../domain/english-practice/types'

interface EnglishQuestionPaneProps {
  questions: EnglishPassageQuestion[]
  activeIndex: number
  attempt: EnglishPassageAttempt
  revealedQuestionIds: Set<string>
  paperRef: RefObject<HTMLDivElement | null>
  onSelectIndex: (index: number) => void
  onSelectOption: (optionId: string) => void
  onUpdateQuestionMark: (updater: (cur: EnglishQuestionMark) => EnglishQuestionMark) => void
  onSubmitAll: () => void
}

export function EnglishQuestionPane({
  questions,
  activeIndex,
  attempt,
  revealedQuestionIds,
  paperRef,
  onSelectIndex,
  onSelectOption,
  onUpdateQuestionMark,
  onSubmitAll,
}: EnglishQuestionPaneProps) {
  const currentQuestion = questions[activeIndex] ?? null
  const answeredCount = questions.filter((q) => Boolean(attempt.answers[q.id])).length
  const correctCount = questions.filter(
    (q) =>
      attempt.answers[q.id] &&
      attempt.answers[q.id].toUpperCase() === q.answer.toUpperCase(),
  ).length
  const wrongCount = attempt.graded ? answeredCount - correctCount : 0
  const currentRevealed = currentQuestion ? revealedQuestionIds.has(currentQuestion.id) : false
  const currentQMark: EnglishQuestionMark = currentQuestion
    ? attempt.questionMarks[currentQuestion.id] || { reasons: [], note: '', uncertain: false }
    : { reasons: [], note: '', uncertain: false }

  const stripRef = useRef<HTMLDivElement | null>(null)
  // 题号条跟着当前题走（完形自动跳下一空、点文中空格都会换题）。
  const stripSettled = useRef(false)
  useEffect(() => {
    // 刚打开时等版面排好再瞬间定位；之后换题才用平滑滚动。
    const timer = window.setTimeout(() => {
      const strip = stripRef.current
      const cell = strip?.children[activeIndex] as HTMLElement | undefined
      if (!strip || !cell || typeof strip.scrollTo !== 'function') return
      const offset = cell.getBoundingClientRect().left - strip.getBoundingClientRect().left
      strip.scrollTo({
        left: Math.max(0, strip.scrollLeft + offset - strip.clientWidth / 2 + cell.offsetWidth / 2),
        behavior: stripSettled.current ? 'smooth' : 'auto',
      })
      stripSettled.current = true
    }, stripSettled.current ? 0 : 80)
    return () => window.clearTimeout(timer)
  }, [activeIndex])

  // 交卷前跳下一道没做的题；交卷后跳下一道错题。到末尾从头找。
  const needsVisit = (q: EnglishPassageQuestion) => attempt.graded
    ? (attempt.answers[q.id] || '').toUpperCase() !== q.answer.toUpperCase()
    : !attempt.answers[q.id]
  const order = questions.map((_, offset) => (activeIndex + 1 + offset) % questions.length)
  const jumpIndex = order.find((index) => index !== activeIndex && needsVisit(questions[index]))

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Question number strip */}
      <div ref={stripRef} className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 px-3 py-2">
        {questions.map((q, idx) => {
          const ans = attempt.answers[q.id]
          const revealed = revealedQuestionIds.has(q.id)
          const isRight = ans && ans.toUpperCase() === q.answer.toUpperCase()
          const qm = attempt.questionMarks[q.id]
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => onSelectIndex(idx)}
              className={cn(
                'relative min-h-9 min-w-9 shrink-0 rounded-lg border px-2 text-xs font-medium tabular-nums transition-colors lg:min-h-8 lg:min-w-8',
                idx === activeIndex
                  ? 'border-primary bg-primary text-primary-foreground'
                  : revealed && ans
                    ? isRight
                      ? 'border-success/40 bg-success-soft text-success-strong'
                      : 'border-destructive/40 bg-danger-soft text-danger-strong'
                    : ans
                      ? 'border-primary/40 bg-primary-soft text-primary-strong'
                      : 'border-border bg-card text-muted-foreground',
              )}
            >
              {q.number}
              {qm?.uncertain ? (
                <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-warning" />
              ) : null}
            </button>
          )
        })}
      </div>

      {/* Active Question Card */}
      <div ref={paperRef} className="flex-1 overflow-y-auto px-4 py-3.5">
        {attempt.graded ? (
          <div
            className={cn(
              'mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs',
              attempt.mastered || wrongCount === 0
                ? 'border-success/40 bg-success-soft/70 text-success-strong'
                : 'border-warning/40 bg-warning-soft/70 text-warning-strong',
            )}
            data-testid="english-practice-receipt"
          >
            <div className="flex flex-wrap items-center gap-2 font-medium tabular-nums">
              {attempt.mastered ? <CheckCircle2 className="size-4" /> : null}
              <span>
                对 {correctCount}/{questions.length}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" />
                {formatDurationCompact(attempt.elapsedMs)}
                {attempt.elapsedMs > 15 * 60 * 1000 ? '（超 15 分线）' : '（15 分线内）'}
              </span>
              {attempt.textMarks.length > 0 ? <span>· 标黄 {attempt.textMarks.length} 处</span> : null}
            </div>
          </div>
        ) : null}

        {currentQuestion ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm font-semibold leading-6 text-foreground">
                <span className="mr-1.5 font-mono text-muted-foreground">
                  {currentQuestion.number}.
                </span>
                {currentQuestion.prompt}
              </h2>
              <button
                type="button"
                onClick={() =>
                  onUpdateQuestionMark((cur) => ({ ...cur, uncertain: !cur.uncertain }))
                }
                className={cn(
                  'inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs font-medium',
                  currentQMark.uncertain
                    ? 'border-warning bg-warning-soft text-warning-strong'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <HelpCircle className="size-3.5" />
                拿不准
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {currentQuestion.options.map((opt) => {
                const selected = attempt.answers[currentQuestion.id] === opt.id
                const isAnswer = opt.id.toUpperCase() === currentQuestion.answer.toUpperCase()
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`practice-option-${opt.id}`}
                    onClick={() => onSelectOption(opt.id)}
                    className={cn(
                      'flex min-h-11 items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors',
                      currentRevealed
                        ? isAnswer
                          ? 'border-success bg-success-soft text-success-strong'
                          : selected
                            ? 'border-destructive bg-danger-soft text-danger-strong'
                            : 'border-border bg-card text-muted-foreground'
                        : selected
                          ? 'border-primary bg-primary-soft font-medium text-primary-strong'
                          : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/40',
                    )}
                  >
                    <span className="mt-0.5 font-mono text-xs font-semibold">{opt.id}.</span>
                    <span className="leading-relaxed">{opt.text}</span>
                  </button>
                )
              })}
            </div>

            {currentRevealed ? (
              <div className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-card p-3.5">
                {currentQuestion.explanation ? (
                  <p className="text-xs leading-relaxed text-foreground/90">
                    {currentQuestion.explanation}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    正确答案 {currentQuestion.answer}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUESTION_MARK_REASONS.map((reason) => {
                    const picked = currentQMark.reasons.includes(reason)
                    return (
                      <button
                        key={reason}
                        type="button"
                        onClick={() =>
                          onUpdateQuestionMark((cur) => ({
                            ...cur,
                            reasons: cur.reasons.includes(reason)
                              ? cur.reasons.filter((r) => r !== reason)
                              : [...cur.reasons, reason],
                          }))
                        }
                        className={cn(
                          'min-h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                          picked
                            ? 'border-destructive bg-danger-soft text-danger-strong'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {reason}
                      </button>
                    )
                  })}
                </div>

                <input
                  type="text"
                  value={currentQMark.note ?? ''}
                  onChange={(e) =>
                    onUpdateQuestionMark((cur) => ({ ...cur, note: e.target.value }))
                  }
                  placeholder="错因一句备注（可选）"
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Bottom action footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/70 bg-card px-3 pb-[max(var(--safe-bottom),0.625rem)] pt-2.5">
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={activeIndex === 0}
            onClick={() => onSelectIndex(Math.max(0, activeIndex - 1))}
          >
            上一题
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={activeIndex >= questions.length - 1}
            onClick={() => onSelectIndex(Math.min(questions.length - 1, activeIndex + 1))}
          >
            下一题
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={jumpIndex === undefined}
            onClick={() => jumpIndex !== undefined && onSelectIndex(jumpIndex)}
            className="px-2 text-primary-strong"
          >
            {attempt.graded ? '下个错题' : '跳到未做'}
          </Button>
        </div>

        {!attempt.graded ? (
          <Button
            size="sm"
            disabled={answeredCount === 0}
            onClick={onSubmitAll}
            data-testid="english-practice-submit"
          >
            交卷批改（{answeredCount}/{questions.length}）
          </Button>
        ) : null}
      </div>
    </section>
  )
}
