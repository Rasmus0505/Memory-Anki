import { Layers, Sparkles } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { QuizReviewMode } from './probeReviewModel'

export function ProbeModeBar({
  mode,
  onModeChange,
  savedQuestionCount,
  staleUnitCount,
  condensedFreshTotal,
  onOpenCondensedPack,
  compact = false,
  disabled = false,
}: {
  mode: QuizReviewMode
  onModeChange: (next: QuizReviewMode) => void
  savedQuestionCount: number
  staleUnitCount: number
  condensedFreshTotal: number
  onOpenCondensedPack: () => void
  compact?: boolean
  disabled?: boolean
}) {
  return (
    <div
      data-testid="probe-mode-bar"
      className={cn(
        'flex flex-wrap items-center justify-between gap-2',
        compact ? 'mb-1.5 px-0.5' : 'mb-2',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="复习题量模式"
          className="inline-flex items-center rounded-lg border border-border/75 bg-muted/45 p-0.5"
        >
          <button
            type="button"
            disabled={disabled}
            aria-pressed={mode === 'probe'}
            data-testid="review-mode-probe"
            onClick={() => onModeChange('probe')}
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors',
              mode === 'probe'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span>探针复习</span>
            {mode === 'probe' && savedQuestionCount > 0 ? (
              <span className="font-mono text-[10.5px] tabular-nums text-success-strong">
                省{savedQuestionCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={mode === 'full'}
            data-testid="review-mode-full"
            onClick={() => onModeChange('full')}
            className={cn(
              'inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors',
              mode === 'full'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            全量刷
          </button>
        </div>

        {mode === 'probe' && condensedFreshTotal > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-ai-border/50 bg-ai-surface/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-ai-accent">
            <Layers className="size-3" />
            浓缩池 {condensedFreshTotal}
          </span>
        ) : null}
      </div>

      {staleUnitCount > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          data-testid="stale-units-condensed-trigger"
          onClick={onOpenCondensedPack}
          className="h-7 gap-1 border-warning/45 bg-warning/10 px-2.5 text-xs font-medium text-warning-strong hover:bg-warning/20"
        >
          <Sparkles className="size-3.5 shrink-0" />
          <span>{staleUnitCount} 单元老题已熟 · 换浓缩卷</span>
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled}
          data-testid="open-condensed-pack-button"
          onClick={onOpenCondensedPack}
          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <Sparkles className="size-3.5 shrink-0" />
          <span>浓缩复习卷</span>
        </Button>
      )}
    </div>
  )
}
