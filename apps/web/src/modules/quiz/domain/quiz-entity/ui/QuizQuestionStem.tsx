import { CircleAlert } from 'lucide-react'
import type { PalaceQuizQuestion, PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/shared/components/ui/tooltip'
import { cn } from '@/shared/lib/utils'
import { quizDisplayStem } from '@/modules/quiz/domain/quiz-entity/model/quizAnswerMode'
import { splitQuizStemMeta } from '@/modules/quiz/domain/quiz-entity/model/quizStemMeta'
import { useQuizAnswerMode } from '@/modules/quiz/domain/quiz-entity/ui/useQuizAnswerMode'

function StemMetaIndicator({ metaTags }: { metaTags: string[] }) {
  if (metaTags.length === 0) return null
  const label = metaTags.join(' ')

  return (
    <TooltipProvider delayDuration={120}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="note"
            tabIndex={0}
            aria-label={label}
            data-quiz-stem-meta-trigger=""
            onClick={(event) => event.stopPropagation()}
            className="mr-1.5 inline-flex size-[1.05em] shrink-0 translate-y-[0.14em] cursor-help items-center justify-center rounded-full text-muted-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CircleAlert className="size-[1em]" aria-hidden="true" />
          </span>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="start"
          className="max-w-xs whitespace-pre-line leading-relaxed"
        >
          {metaTags.join('\n')}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

export function QuizStemText({
  stem,
  emptyText = '（题干为空）',
  className,
}: {
  stem: string | null | undefined
  emptyText?: string
  className?: string
}) {
  const { metaTags, body } = splitQuizStemMeta(stem)
  return (
    <span className={cn('whitespace-pre-wrap', className)}>
      <StemMetaIndicator metaTags={metaTags} />
      {body || emptyText}
    </span>
  )
}

export function QuizQuestionStem({
  question,
  className,
}: {
  question: PalaceQuizQuestion | PalaceQuizQuestionDraft
  className?: string
}) {
  const { mode } = useQuizAnswerMode()
  const { metaTags, body } = splitQuizStemMeta(question.stem)
  const displayBody = quizDisplayStem({ ...question, stem: body }, mode)

  return (
    <span className={cn('whitespace-pre-wrap', className)}>
      <StemMetaIndicator metaTags={metaTags} />
      {displayBody || '（题干为空）'}
    </span>
  )
}
