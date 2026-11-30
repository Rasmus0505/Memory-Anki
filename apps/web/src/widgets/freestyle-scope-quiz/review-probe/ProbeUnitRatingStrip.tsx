import { CheckCircle2, Sparkles } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { ActiveUnitRatingPrompt } from './probeReviewModel'

export type ProbeManualRating = 1 | 2 | 3 | 4

const PASS_OPTIONS: ReadonlyArray<{ rating: ProbeManualRating; label: string; toneClass: string }> = [
  {
    rating: 4,
    label: '轻松',
    toneClass: 'border-success/50 bg-success/10 text-success-strong hover:bg-success/20',
  },
  {
    rating: 3,
    label: '记得',
    toneClass: 'border-primary/45 bg-primary/10 text-primary hover:bg-primary/20',
  },
  {
    rating: 2,
    label: '困难',
    toneClass: 'border-warning/50 bg-warning/10 text-warning-strong hover:bg-warning/20',
  },
]

const WRONG_OPTIONS: ReadonlyArray<{ rating: ProbeManualRating; label: string; toneClass: string }> = [
  {
    rating: 1,
    label: '忘记',
    toneClass: 'border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/20',
  },
  {
    rating: 2,
    label: '困难',
    toneClass: 'border-warning/50 bg-warning/10 text-warning-strong hover:bg-warning/20',
  },
  {
    rating: 3,
    label: '记得',
    toneClass: 'border-primary/45 bg-primary/10 text-primary hover:bg-primary/20',
  },
]

export function ProbeUnitRatingStrip({
  prompt,
  saving = false,
  compact = false,
  onRate,
  onGoToRemediation,
}: {
  prompt: ActiveUnitRatingPrompt
  saving?: boolean
  compact?: boolean
  onRate: (unitId: string, cardId: string, rating: ProbeManualRating) => void
  onGoToRemediation?: () => void
}) {
  const options = prompt.allCorrect ? PASS_OPTIONS : WRONG_OPTIONS
  const statusText = prompt.allCorrect
    ? prompt.savedCount > 0
      ? `探针 ${prompt.answeredCount}/${prompt.answeredCount} 过关 · 省 ${prompt.savedCount} 题`
      : `探针 ${prompt.answeredCount}/${prompt.answeredCount} 过关`
    : `追问 ${prompt.answeredCount}/${prompt.answeredCount} · 错 ${prompt.wrongCount}`

  return (
    <div
      data-testid="probe-unit-rating-strip"
      className={cn(
        'mt-3 rounded-xl border bg-card/90 shadow-xs transition-all',
        prompt.allCorrect ? 'border-success/40' : 'border-mark/45',
        compact ? 'px-3 py-2.5' : 'px-3.5 py-3',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
          {prompt.allCorrect ? (
            <CheckCircle2 className="size-3.5 shrink-0 text-success-strong" />
          ) : (
            <Sparkles className="size-3.5 shrink-0 text-mark" />
          )}
          <span className="truncate font-semibold" title={prompt.unit.title}>
            {prompt.unit.title}
          </span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {statusText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {options.map((opt) => (
            <Button
              key={opt.rating}
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              data-testid={`probe-rate-${opt.rating}`}
              onClick={() => onRate(prompt.unit.unitId, prompt.unit.cardId, opt.rating)}
              className={cn(
                'min-h-10 min-w-[3.75rem] px-3 text-xs font-semibold sm:min-h-8 sm:h-8',
                opt.toneClass,
              )}
            >
              {opt.label}
            </Button>
          ))}
          {!prompt.allCorrect && onGoToRemediation ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={onGoToRemediation}
              className="min-h-10 px-2.5 text-xs text-ai-accent sm:min-h-8 sm:h-8"
            >
              补漏
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
