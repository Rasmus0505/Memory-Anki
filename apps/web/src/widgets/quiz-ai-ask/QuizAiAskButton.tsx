import { lazy, Suspense, useEffect, useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import type { QuizAiAskTarget } from './quizAiAskContext'
import { openSheet, peekSheet, publishQuizAiTarget, registerQuizAiSlot, unregisterQuizAiSlot, useQuizAiStore } from './quizAiAskStore'

// The panel pulls in the markdown renderer; load it on first open only.
const QuizAiAskPanel = lazy(() => import('./QuizAiAskPanel').then((m) => ({ default: m.QuizAiAskPanel })))

export function QuizAiAskButton({ target, onQuestionUpdated, variant = 'icon', className }: {
  target: QuizAiAskTarget | null
  onQuestionUpdated?: (question: PalaceQuizQuestion) => void
  /** icon: square icon button; pill: icon + 「AI 问」 label; fab: round floating button over the card. */
  variant?: 'icon' | 'pill' | 'fab'
  className?: string
}) {
  const [slot, setSlot] = useState<number | null>(null)
  useEffect(() => {
    const id = registerQuizAiSlot()
    setSlot(id)
    return () => unregisterQuizAiSlot(id)
  }, [])
  useEffect(() => {
    if (slot != null) publishQuizAiTarget(slot, target, onQuestionUpdated)
  }, [slot, target, onQuestionUpdated])
  const isHost = useQuizAiStore((s) => slot != null && s.hostSlot === slot)
  const sheet = useQuizAiStore((s) => s.sheet)
  const running = useQuizAiStore((s) => Object.keys(s.runs).length > 0)
  const unread = useQuizAiStore((s) => Object.keys(s.unread).length > 0)

  return (
    <>
      <button
        type="button"
        aria-label="AI 问"
        aria-expanded={sheet === 'open'}
        title={running ? 'AI 正在后台回答' : unread ? 'AI 回答好了' : target ? '针对这道题问 AI（可附带宫殿导图）' : '当前没有题目'}
        disabled={!target && !running && !unread}
        onClick={() => (sheet === 'open' ? peekSheet() : openSheet())}
        data-testid="quiz-ai-ask-button"
        className={cn(
          'relative flex shrink-0 items-center justify-center gap-1.5 text-qf-amber transition active:scale-95 disabled:opacity-40',
          variant === 'pill'
            ? 'h-9 rounded-xl border border-qf-amber/40 bg-qf-amber/10 px-3 text-xs font-semibold hover:-translate-y-px hover:bg-qf-amber/15'
            : variant === 'fab'
              ? 'size-11 rounded-full border border-qf-amber/40 bg-qf-sheet shadow-[0_12px_28px_-12px_var(--color-qf-shadow)] hover:-translate-y-0.5 hover:bg-qf-elevated'
              : 'size-9 rounded-xl border border-qf-amber/35 bg-qf-amber/10',
          className,
        )}
      >
        <MessageCircleQuestion className={variant === 'pill' ? 'size-4' : 'size-5'} />
        {variant === 'fab' ? <span className="sr-only">问 AI</span> : null}
        {variant === 'pill' ? 'AI 问' : null}
        {running || unread ? (
          <span
            aria-hidden
            className={cn('absolute right-0.5 top-0.5 size-2 rounded-full bg-qf-amber ring-2 ring-qf-sheet', running && 'animate-pulse')}
          />
        ) : null}
      </button>
      {isHost && sheet !== 'closed' ? (<Suspense fallback={null}> <QuizAiAskPanel /> </Suspense>) : null}
    </>
  )
}
