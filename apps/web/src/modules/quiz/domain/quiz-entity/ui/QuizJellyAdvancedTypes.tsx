import { Check, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import { useQuizFeelConfig } from '../feel/QuizFeelContext'
import { flourish } from '../feel/quizFeelFx'
import { soundVerdictTick } from '../feel/quizFeelSound'
import type { JellyBlockProps } from './QuizJellyStructuredTypes'

export function StatementSetJellyBlock({
  question,
  currentState,
  compact,
  onStateChange,
  showDuration,
  answerFeedback,
  renderResolvedFeedback,
}: JellyBlockProps) {
  const statements = question.answer_payload.statements || []
  const answers = currentState.statementAnswers || {}
  const judgedCount = statements.filter((s) => typeof answers[s.id] === 'boolean').length
  const correctCount = statements.filter((s) => answers[s.id] === s.is_true).length
  const { flavor } = useQuizFeelConfig()

  const handleJudge = (stmtId: string, picked: boolean, targetEl: Element | null) => {
    if (currentState.resolved || typeof answers[stmtId] === 'boolean') return
    const targetStmt = statements.find((s) => s.id === stmtId)
    if (!targetStmt) return
    const rowCorrect = picked === targetStmt.is_true
    // 每判一条就当场揭晓：对的叮一声（越往后越高），错的轻敲，整行软软一弹 / 一凹。
    soundVerdictTick(flavor, judgedCount, rowCorrect)
    flourish(targetEl?.closest('[data-feel-row]'), rowCorrect ? 'pop' : 'dent')

    const nextAnswers = { ...answers, [stmtId]: picked }
    const allJudged = statements.every((s) => typeof nextAnswers[s.id] === 'boolean')
    const allCorrect = allJudged && statements.every((s) => nextAnswers[s.id] === s.is_true)

    onStateChange((current) => ({
      ...current,
      statementAnswers: {
        ...(current.statementAnswers || {}),
        [stmtId]: picked,
      },
      ...(allJudged ? { resolved: true, correct: allCorrect } : {}),
    }))

    if (allJudged) {
      showDuration(targetEl, answerFeedback(allCorrect, 'above'))
    }
  }

  const firstUnjudgedId = statements.find((s) => typeof answers[s.id] !== 'boolean')?.id ?? null

  return (
    <div className="space-y-2.5" data-quiz-question-interaction="statement-set">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>逐条快判对错</span>
        <span className="font-mono tabular-nums">已判 {judgedCount}/{statements.length} · 对 {correctCount}</span>
      </div>

      <div className="space-y-2">
        {statements.map((stmt, idx) => {
          const picked = answers[stmt.id]
          const judged = typeof picked === 'boolean'
          const isActiveRow = !currentState.resolved && stmt.id === firstUnjudgedId
          const rowCorrect = judged && picked === stmt.is_true
          const rowWrong = judged && picked !== stmt.is_true
          return (
            <div
              key={stmt.id}
              data-feel-row=""
              className={cn(
                'rounded-2xl border px-3.5 py-2.5 transition-colors',
                !judged && 'border-border/70 bg-card',
                isActiveRow && 'ring-1 ring-primary/40',
                rowCorrect && 'border-success/45 bg-success-soft',
                rowWrong && 'border-destructive/45 bg-danger-soft',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 text-sm leading-relaxed">
                  <span data-feel-badge="" className="mr-2 align-middle">{idx + 1}</span>
                  {stmt.text}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  {([true, false] as const).map((val, valIndex) => {
                    const isPicked = picked === val
                    const isTruth = stmt.is_true === val
                    return (
                      <button
                        key={String(val)}
                        type="button"
                        data-quiz-option-index={isActiveRow ? valIndex : undefined}
                        aria-label={`第${idx + 1}条${val ? '对' : '错'}`}
                        disabled={judged}
                        onClick={(event) => handleJudge(stmt.id, val, event.currentTarget)}
                        data-feel-item=""
                        className={cn(
                          'inline-flex h-9 min-w-12 items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold',
                          !judged && 'border-border/80 bg-background hover:border-primary/40 hover:bg-primary/5',
                          judged && isTruth && 'border-success bg-success text-success-foreground',
                          judged && isPicked && !isTruth && 'border-destructive bg-destructive text-destructive-foreground',
                          judged && !isPicked && !isTruth && 'border-border/40 bg-transparent text-muted-foreground opacity-45',
                        )}
                      >
                        {/* 图标位一直留着：判完多出一个勾，按钮不会变宽、整行文字不会重新折行 */}
                        {judged && isPicked && !isTruth ? <X className="size-3" /> : <Check className={cn('size-3', !(judged && isTruth) && 'invisible')} />}
                        {val ? '对' : '错'}
                      </button>
                    )
                  })}
                </div>
              </div>
              {/* 纠偏等整组判完再一起出：边判边插一行，下面的陈述会一条条往下跳。 */}
              {currentState.resolved && judged && (rowWrong || (!stmt.is_true && stmt.correction)) ? (
                <div className="mt-1.5 text-xs text-muted-foreground">
                  <span className={rowWrong ? 'font-semibold text-mark' : 'font-medium text-foreground'}>
                    {stmt.is_true ? '正解为「对」' : '正解为「错」'}
                  </span>
                  {stmt.correction ? ` · ${stmt.correction}` : ''}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact)}
    </div>
  )
}

export function ClozeChoiceJellyBlock({
  question,
  currentState,
  compact,
  onStateChange,
  showDuration,
  answerFeedback,
  renderResolvedFeedback,
}: JellyBlockProps) {
  const blanks = question.answer_payload.blanks || []
  const template = question.answer_payload.template || ''
  const wordBank = question.answer_payload.word_bank || blanks.map((b) => b.answer)
  const choices = currentState.clozeChoices || {}
  const firstEmpty = blanks.find((b) => !choices[b.id])?.id ?? blanks[0]?.id ?? null
  const activeBlankId = currentState.activeClozeBlankId ?? firstEmpty
  const usedWords = new Set(Object.values(choices).filter(Boolean))
  const parts = template.split(/(\{\{[^}]+\}\})/g)
  const hasInlineTokens = parts.length > 1

  const assignWord = (word: string) => {
    if (currentState.resolved || !activeBlankId) return
    const nextChoices = { ...choices, [activeBlankId]: word }
    const nextEmpty = blanks.find((b) => !nextChoices[b.id])?.id ?? null
    onStateChange((current) => ({
      ...current,
      clozeChoices: nextChoices,
      activeClozeBlankId: nextEmpty,
    }))
  }

  const clearBlank = (blankId: string) => {
    if (currentState.resolved) return
    onStateChange((current) => {
      const next = { ...(current.clozeChoices || {}) }
      delete next[blankId]
      return { ...current, clozeChoices: next, activeClozeBlankId: blankId }
    })
  }

  const renderSlot = (blankId: string, idx: number) => {
    const blank = blanks.find((b) => b.id === blankId) ?? blanks[idx]
    if (!blank) return null
    const filled = choices[blank.id]
    const isActive = !currentState.resolved && activeBlankId === blank.id
    const isOk = currentState.resolved && filled === blank.answer
    const isBad = currentState.resolved && filled !== blank.answer
    return (
      <button
        key={`${blank.id}-${idx}`}
        type="button"
        aria-label={`空${idx + 1}`}
        data-feel-picked={isActive ? 'true' : undefined}
        data-feel-verdict={isOk ? 'ok' : isBad ? 'bad' : undefined}
        disabled={currentState.resolved}
        onClick={() => (filled ? clearBlank(blank.id) : onStateChange((c) => ({ ...c, activeClozeBlankId: blank.id })))}
        className={cn(
          'ma-jelly-chip mx-1 inline-flex min-w-16 items-center justify-center rounded-lg border px-2.5 py-0.5 text-sm font-semibold align-baseline',
          isActive && 'border-primary bg-primary-soft text-primary ring-2 ring-primary/30',
          !isActive && filled && !currentState.resolved && 'border-primary/50 bg-primary/10 text-foreground',
          !isActive && !filled && !currentState.resolved && 'border-dashed border-border bg-muted/40 text-muted-foreground',
          isOk && 'border-success bg-success-soft text-success-strong',
          isBad && 'border-destructive bg-danger-soft text-danger-strong',
        )}
      >
        {filled || `空 ${idx + 1}`}
      </button>
    )
  }

  return (
    <div className="space-y-3" data-quiz-question-interaction="cloze-choice">
      <div className="rounded-2xl border border-border/70 bg-card p-3.5 text-[15px] leading-loose">
        {hasInlineTokens
          ? parts.map((part, idx) => {
              const tokenMatch = part.match(/^\{\{([^}]+)\}\}$/)
              if (!tokenMatch) return <span key={idx}>{part}</span>
              const tokenKey = tokenMatch[1].trim()
              const blankIdx = blanks.findIndex((b) => b.id === tokenKey)
              const resolvedIdx = blankIdx >= 0 ? blankIdx : Number(tokenKey) - 1
              const targetBlank = blanks[resolvedIdx] ?? blanks[0]
              return targetBlank ? renderSlot(targetBlank.id, Math.max(0, resolvedIdx)) : <span key={idx}>{part}</span>
            })
          : (
            <div className="space-y-2">
              <p>{template}</p>
              <div className="flex flex-wrap gap-2">
                {blanks.map((b, idx) => renderSlot(b.id, idx))}
              </div>
            </div>
          )}
      </div>

      {!currentState.resolved ? (
        <div className="flex flex-wrap gap-2">
          {wordBank.map((word) => {
            const used = usedWords.has(word)
            return (
              <button
                key={word}
                type="button"
                disabled={used}
                data-feel-drop=""
                onClick={() => assignWord(word)}
                className={cn(
                  'ma-jelly-chip rounded-full border px-3 py-1.5 text-sm font-medium',
                  used
                    ? 'border-border/40 bg-muted/40 text-muted-foreground opacity-45'
                    : 'border-border/80 bg-card hover:border-primary/50 hover:bg-primary-soft/50',
                )}
              >
                {word}
              </button>
            )
          })}
        </div>
      ) : !currentState.correct ? (
        <div data-feel-explain="" className="rounded-2xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-sm">
          正确答案：{blanks.map((b, idx) => `空${idx + 1}「${b.answer}」`).join(' · ')}
        </div>
      ) : null}

      {!currentState.resolved ? (
        <Button
          type="button"
          data-jelly-submit="true"
          disabled={blanks.some((b) => !choices[b.id])}
          onClick={(event) => {
            const correct = blanks.every((b) => choices[b.id] === b.answer)
            onStateChange((current) => ({ ...current, resolved: true, correct }))
            showDuration(event.currentTarget, answerFeedback(correct, 'above'))
          }}
        >
          提交填空
        </Button>
      ) : null}

      {renderResolvedFeedback(currentState.resolved ? currentState.correct : undefined, question.analysis, compact)}
    </div>
  )
}
