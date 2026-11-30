import { ChevronRight } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { QuizFlowTrack } from './useRemediationSession'

export function QuizStageFlowRail({
  activeTrack,
  onSelectTrack,
  isHistory = false,
  previewAnswered = 0,
  previewTotal = 0,
  mainAnswered = 0,
  mainTotal = 0,
  weakCount = 0,
  activeRemediationRound = 1,
  remediationAnswered = 0,
  remediationTotal = 0,
  hasRemediationRounds = false,
  disabled = false,
}: {
  activeTrack: QuizFlowTrack
  onSelectTrack: (track: QuizFlowTrack) => void
  isHistory?: boolean
  previewAnswered?: number
  previewTotal?: number
  mainAnswered?: number
  mainTotal?: number
  weakCount?: number
  activeRemediationRound?: number
  remediationAnswered?: number
  remediationTotal?: number
  hasRemediationRounds?: boolean
  disabled?: boolean
}) {
  const remediationLabel = isHistory
    ? 'AI攻坚'
    : hasRemediationRounds
      ? `补漏 R${activeRemediationRound}`
      : weakCount > 0
        ? `补漏 · ${weakCount}`
        : '补漏'

  const stages: Array<{
    id: QuizFlowTrack
    testId: string
    label: string
    counter?: string
    accentClass: string
    idleClass: string
    dotClass: string
    hidden?: boolean
  }> = [
    {
      id: 'preview',
      testId: 'desktop-preview-toggle',
      label: '预习',
      counter: previewTotal > 0 ? `${previewAnswered}/${previewTotal}` : undefined,
      accentClass: 'border-preview-border/70 bg-preview-surface text-preview-accent shadow-xs',
      idleClass: previewTotal > 0
        ? 'text-preview-accent/80 hover:text-preview-accent'
        : 'text-muted-foreground hover:text-foreground',
      dotClass: previewTotal > 0 ? 'bg-preview-accent' : 'bg-muted-foreground/45',
      hidden: isHistory,
    },
    {
      id: 'main',
      testId: 'desktop-main-toggle',
      label: isHistory ? '历史题目' : '真题',
      counter: !isHistory && mainTotal > 0 ? `${mainAnswered}/${mainTotal}` : undefined,
      accentClass: 'border-border/80 bg-card text-foreground shadow-xs',
      idleClass: 'text-muted-foreground hover:text-foreground',
      dotClass: mainTotal > 0 && mainAnswered === mainTotal ? 'bg-success' : 'bg-primary',
    },
    {
      id: 'remediation',
      testId: 'desktop-remediation-toggle',
      label: remediationLabel,
      counter: !isHistory && hasRemediationRounds && remediationTotal > 0
        ? `${remediationAnswered}/${remediationTotal}`
        : undefined,
      accentClass: 'border-ai-border/70 bg-ai-surface text-ai-accent shadow-xs',
      idleClass: weakCount > 0 && !isHistory
        ? 'text-mark hover:text-mark'
        : 'text-muted-foreground hover:text-foreground',
      dotClass: weakCount > 0 && !isHistory ? 'bg-mark' : 'bg-ai-accent',
    },
  ]

  const visibleStages = stages.filter((stage) => !stage.hidden)

  return (
    <nav
      aria-label="学习阶段"
      data-testid="quiz-stage-flow-rail"
      className="inline-flex min-w-0 items-center rounded-xl border border-border/70 bg-muted/45 p-0.5"
    >
      {visibleStages.map((stage, idx) => {
        const active = activeTrack === stage.id
        return (
          <div key={stage.id} className="flex items-center">
            {idx > 0 ? (
              <ChevronRight
                className="mx-0.5 size-3 shrink-0 text-muted-foreground/50"
                aria-hidden="true"
              />
            ) : null}
            <button
              type="button"
              data-testid={stage.testId}
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelectTrack(stage.id)}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all disabled:opacity-50',
                active
                  ? stage.accentClass
                  : cn('border-transparent bg-transparent', stage.idleClass),
              )}
            >
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full transition-opacity',
                  stage.dotClass,
                  active ? 'opacity-100' : 'opacity-65',
                )}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">{stage.label}</span>
              {stage.counter ? (
                <span className="font-mono text-[10.5px] tabular-nums opacity-75">
                  {stage.counter}
                </span>
              ) : null}
            </button>
          </div>
        )
      })}
    </nav>
  )
}
