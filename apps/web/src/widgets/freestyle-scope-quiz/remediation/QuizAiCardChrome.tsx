import type { ReactNode } from 'react'
import { BookmarkCheck, BookmarkPlus, Sparkles } from 'lucide-react'
import { isAiRemediationQuestion } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'

const TIER_LABEL: Record<string, string> = {
  L1_anchor: '锚定',
  L2_discriminate: '辨析',
  L3_transfer: '迁移',
}

export function formatAiBadgeLabel(question: PalaceQuizQuestion): string {
  const round = question.source_meta?.remediation_round
  const tier = question.source_meta?.remediation_tier
  const tierText = tier ? (TIER_LABEL[tier] ?? '') : ''
  const parts = ['AI']
  if (round) parts.push(`R${round}`)
  if (tierText) parts.push(tierText)
  return parts.join(' · ')
}

export function QuizAiMetaHeader({
  question,
  isTemp = false,
  isCollected = false,
  collecting = false,
  onCollect,
}: {
  question: PalaceQuizQuestion
  isTemp?: boolean
  isCollected?: boolean
  collecting?: boolean
  onCollect?: () => void
}) {
  if (!isAiRemediationQuestion(question) && !isTemp) return null
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <Badge
        data-testid="ai-remediation-badge"
        variant="outline"
        className="border-ai-border/60 bg-ai-accent-soft text-ai-accent gap-1 font-semibold"
      >
        <Sparkles className="size-3" aria-hidden="true" />
        {formatAiBadgeLabel(question)}
      </Badge>
      {isTemp && onCollect ? (
        <Button
          type="button"
          size="sm"
          variant={isCollected ? 'secondary' : 'outline'}
          disabled={isCollected || collecting}
          className="h-7 gap-1 px-2.5 text-xs"
          onClick={onCollect}
        >
          {isCollected ? <BookmarkCheck className="size-3.5" /> : <BookmarkPlus className="size-3.5" />}
          {isCollected ? '已收录' : collecting ? '收录中…' : '收录进题库'}
        </Button>
      ) : null}
    </div>
  )
}

export function QuizAiTrapNote({
  question,
  answered,
}: {
  question: PalaceQuizQuestion
  answered: boolean
}) {
  const trapNote = question.source_meta?.trap_note
  if (!answered || !trapNote) return null
  return (
    <div className="mt-2 rounded-lg border border-ai-border/40 bg-ai-accent-soft/70 px-3 py-1.5 text-xs text-ai-accent">
      <span className="font-semibold">易错狙击：</span>
      {trapNote}
    </div>
  )
}

export function QuizAiCardFrame({
  isAi,
  className,
  children,
}: {
  isAi: boolean
  className?: string
  children: ReactNode
}) {
  if (!isAi) return <div className={className}>{children}</div>
  return (
    <div className={cn('ma-ai-quiz-card rounded-xl border p-3.5', className)}>
      {children}
    </div>
  )
}
