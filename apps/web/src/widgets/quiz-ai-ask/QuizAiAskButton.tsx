import { lazy, Suspense, useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import type { QuizAiAskTarget } from './quizAiAskContext'

// The panel pulls in the markdown renderer; load it on first open only.
const QuizAiAskPanel = lazy(() => import('./QuizAiAskPanel').then((m) => ({ default: m.QuizAiAskPanel })))

/**
 * 「AI 问」 entry for whichever question is on screen. Owns its panel, so it can
 * sit in any top bar (真题 / 预习 / 补漏, desktop and phone) without lifting state.
 */
export function QuizAiAskButton({
  target,
  onQuestionUpdated,
  variant = 'icon',
  className,
}: {
  target: QuizAiAskTarget | null
  onQuestionUpdated?: (question: PalaceQuizQuestion) => void
  /** icon: square icon button; pill: icon + 「AI 问」 label. */
  variant?: 'icon' | 'pill'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label="AI 问"
        title={target ? '针对这道题问 AI（可附带宫殿导图）' : '当前没有题目'}
        disabled={!target}
        onClick={() => setOpen(true)}
        data-testid="quiz-ai-ask-button"
        className={cn(
          'flex shrink-0 items-center justify-center gap-1.5 text-qf-amber transition active:scale-95 disabled:opacity-40',
          variant === 'pill'
            ? 'h-9 rounded-xl border border-qf-amber/40 bg-qf-amber/10 px-3 text-xs font-semibold hover:-translate-y-px hover:bg-qf-amber/15'
            : 'size-9 rounded-xl',
          className,
        )}
      >
        <MessageCircleQuestion className={variant === 'pill' ? 'size-4' : 'size-5'} />
        {variant === 'pill' ? 'AI 问' : null}
      </button>
      {open ? (
        <Suspense fallback={null}>
          <QuizAiAskPanel target={target} onClose={() => setOpen(false)} onQuestionUpdated={onQuestionUpdated} />
        </Suspense>
      ) : null}
    </>
  )
}
