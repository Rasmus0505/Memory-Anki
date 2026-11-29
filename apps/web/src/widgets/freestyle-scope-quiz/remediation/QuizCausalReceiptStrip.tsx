import { ArrowRight, CheckCircle2, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { CausalEvent } from './unitStatusModel'

export function QuizCausalReceiptStrip({
  event,
  onGoToRemediation,
  onStartNextRound,
  compact = false,
}: {
  event: CausalEvent | null
  onGoToRemediation?: () => void
  onStartNextRound?: () => void
  compact?: boolean
}) {
  if (!event) return null

  const isStamp = event.tone === 'final' || event.tone === 'flip'
  const toneClass =
    event.tone === 'final'
      ? 'border-success/40 bg-success-soft text-success-strong'
      : event.tone === 'flip'
        ? 'border-warning/45 bg-success-soft text-success-strong'
        : event.tone === 'weak'
          ? 'border-mark/40 bg-mark-soft text-mark'
          : event.tone === 'remediate'
            ? 'border-info/35 bg-info-soft text-info-strong'
            : 'border-border/70 bg-muted/40 text-foreground'

  const Icon =
    event.tone === 'final'
      ? CheckCircle2
      : event.tone === 'flip'
        ? Sparkles
        : event.tone === 'weak'
          ? TriangleAlert
          : RotateCcw

  return (
    <div
      data-testid="quiz-causal-receipt"
      className={cn(
        'mt-2.5 flex items-center justify-between gap-2 rounded-lg border px-3 text-xs font-medium',
        compact ? 'py-1.5' : 'py-2',
        isStamp ? 'ma-stamp-pop' : 'ma-receipt-in',
        toneClass,
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{event.summary}</span>
      </span>
      {event.kind === 'unit_marked_weak' && onGoToRemediation ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 shrink-0 px-2 text-xs font-semibold text-mark hover:bg-mark/10"
          onClick={onGoToRemediation}
        >
          去补漏
          <ArrowRight className="ml-1 size-3" />
        </Button>
      ) : null}
      {event.kind === 'remediation_still_wrong' && onStartNextRound ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 shrink-0 px-2 text-xs font-semibold text-mark hover:bg-mark/10"
          onClick={onStartNextRound}
        >
          下一轮
          <ArrowRight className="ml-1 size-3" />
        </Button>
      ) : null}
    </div>
  )
}
