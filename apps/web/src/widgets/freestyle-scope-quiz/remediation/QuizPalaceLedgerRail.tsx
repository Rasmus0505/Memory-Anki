import { useState } from 'react'
import { ChevronRight, Copy, History, PanelRightClose, PanelRightOpen, Receipt, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type {
  CausalEvent,
  LiveQuizTelemetry,
  UnitLiveSnapshot,
  UnitRemediationDisposition,
} from './unitStatusModel'

function phaseLabel(unit: UnitLiveSnapshot): { text: string; toneClass: string } {
  if (unit.phase === 'final_passed') {
    if (unit.finalizedBy === 'skipped') {
      return {
        text: '跳过·完成',
        toneClass: 'text-success-strong bg-success-soft border-success/35',
      }
    }
    return {
      text: unit.finalizedBy === 'remediated' ? `R${unit.finalizedRound}翻盘·记得` : '终评·记得',
      toneClass: 'text-success-strong bg-success-soft border-success/35',
    }
  }
  if (unit.disposition === 'deferred_later') {
    return {
      text: '留后待补',
      toneClass: 'text-warning-strong bg-warning-soft border-warning/40',
    }
  }
  if (unit.phase === 'remediating') {
    return {
      text: `R${unit.remediationRound} ${unit.remediationAnswered}/${unit.remediationTotal}`,
      toneClass: 'text-warning-strong bg-warning-soft border-warning/40',
    }
  }
  if (unit.phase === 'weak_pending') {
    return {
      text: unit.effectiveRating === 2 ? '暂评·困难' : '暂评·忘记',
      toneClass: 'text-mark bg-mark-soft border-mark/35',
    }
  }
  if (unit.phase === 'in_progress') {
    const left = Math.max(1, unit.mainTotal - unit.mainAnswered)
    return {
      text: `差${left}题定评`,
      toneClass: 'text-muted-foreground bg-muted/50 border-border/60',
    }
  }
  return {
    text: `${unit.mainTotal}题`,
    toneClass: 'text-muted-foreground bg-transparent border-border/40',
  }
}

function UnitPips({ unit }: { unit: UnitLiveSnapshot }) {
  const count = Math.min(6, unit.mainTotal)
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => {
        const filled = idx < Math.round((unit.mainAnswered / Math.max(1, unit.mainTotal)) * count)
        const hasWrong = unit.mainWrong > 0 && idx >= count - Math.min(count, unit.mainWrong)
        return (
          <span
            key={idx}
            className={cn(
              'h-1.5 w-2 rounded-[2px]',
              unit.phase === 'final_passed'
                ? 'bg-success'
                : hasWrong
                  ? 'bg-mark'
                  : filled
                    ? 'bg-primary'
                    : 'bg-border/70',
            )}
          />
        )
      })}
    </span>
  )
}

function formatClock(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function QuizPalaceLedgerRail({
  telemetry,
  activeUnitId,
  flashedUnitIds,
  recentEvents,
  remediationRound,
  hasTempAi,
  onCopyAttackPack,
  onOpenRemediation,
  onOpenReceipt,
  onOpenClearAi,
  pendingArchiveCount = 0,
  onOpenHistory,
  historyLabel,
  onSetUnitDisposition,
}: {
  telemetry: LiveQuizTelemetry
  activeUnitId?: string | null
  flashedUnitIds?: ReadonlySet<string>
  recentEvents: readonly CausalEvent[]
  remediationRound: number
  hasTempAi: boolean
  onCopyAttackPack: () => void
  onOpenRemediation: () => void
  onOpenReceipt: () => void
  onOpenClearAi: () => void
  pendingArchiveCount?: number
  onOpenHistory?: () => void
  historyLabel?: string
  onSetUnitDisposition?: (unitId: string, disposition: UnitRemediationDisposition | null) => void
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [closedPalaces, setClosedPalaces] = useState<Set<number>>(() => new Set())

  if (telemetry.units.length === 0 && !onOpenHistory) return null

  const clearedCount = telemetry.palaces.filter((p) => p.cleared).length

  if (collapsed) {
    return (
      <aside className="hidden lg:flex flex-col items-center border-l border-border/70 bg-muted/20 py-3 px-1.5">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="展开本轮战况"
          title="展开本轮战况"
          onClick={() => setCollapsed(false)}
        >
          <PanelRightOpen className="size-4" />
        </Button>
      </aside>
    )
  }

  return (
    <aside
      data-testid="quiz-palace-ledger-rail"
      className="hidden lg:flex w-[272px] shrink-0 flex-col overflow-hidden border-l border-border/70 bg-muted/15"
    >
      <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-foreground">本轮战况</span>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            {clearedCount}/{telemetry.palaces.length} 宫殿
          </span>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label="收起本轮战况"
          onClick={() => setCollapsed(true)}
        >
          <PanelRightClose className="size-3.5" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        {telemetry.palaces.map((palace) => {
          const isOpen = !closedPalaces.has(palace.palaceId)
          return (
            <div key={palace.palaceId} className="space-y-1">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-1.5 rounded-md px-1 py-1 text-left text-xs font-semibold text-foreground hover:bg-muted/50"
                onClick={() => {
                  setClosedPalaces((prev) => {
                    const next = new Set(prev)
                    if (next.has(palace.palaceId)) next.delete(palace.palaceId)
                    else next.add(palace.palaceId)
                    return next
                  })
                }}
              >
                <span className="flex min-w-0 items-center gap-1">
                  <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', isOpen && 'rotate-90')} />
                  <span className="truncate">{palace.title}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {palace.finalizedCount}/{palace.totalUnitCount}
                </span>
              </button>

              {isOpen ? (
                <div className="space-y-1 border-l border-border/60 pl-2.5">
                  {palace.units.map((unit) => {
                    const badge = phaseLabel(unit)
                    const active = unit.unitId === activeUnitId
                    const flashed = flashedUnitIds?.has(unit.unitId)
                    const isWeak = unit.phase === 'weak_pending' || unit.phase === 'remediating'
                    const isSkipped = unit.finalizedBy === 'skipped'
                    const isDeferred = unit.disposition === 'deferred_later'
                    return (
                      <div
                        key={unit.unitId}
                        className={cn(
                          'space-y-1 rounded-md px-1.5 py-1 text-[11.5px]',
                          active && 'bg-primary-soft/65',
                          flashed && 'ma-ledger-flash',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
                              <span className="truncate font-medium text-foreground">{unit.title}</span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <UnitPips unit={unit} />
                              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                                {unit.mainAnswered}/{unit.mainTotal}
                              </span>
                            </div>
                          </div>
                          <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[10.5px] font-medium', badge.toneClass)}>
                            {badge.text}
                          </span>
                        </div>
                        {onSetUnitDisposition && (isWeak || isSkipped) ? (
                          <div className="flex flex-wrap items-center gap-1 pl-2">
                            {isSkipped ? (
                              <button
                                type="button"
                                onClick={() => onSetUnitDisposition(unit.unitId, null)}
                                className="rounded border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                              >
                                撤销跳过
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onSetUnitDisposition(unit.unitId, 'skipped_done')}
                                  className="rounded border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:border-success/50 hover:text-success-strong"
                                >
                                  标完成
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSetUnitDisposition(
                                      unit.unitId,
                                      isDeferred ? null : 'deferred_later',
                                    )
                                  }
                                  className="rounded border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:border-warning/50 hover:text-warning-strong"
                                >
                                  {isDeferred ? '恢复补漏' : '留后补'}
                                </button>
                              </>
                            )}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}

        {recentEvents.length > 0 ? (
          <div className="border-t border-border/60 pt-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">刚刚发生</div>
            <ol className="space-y-1.5 border-l border-border/60 pl-2.5">
              {recentEvents.slice(0, 4).map((ev) => (
                <li key={ev.id} className="text-[11px] leading-snug text-muted-foreground">
                  <span className="mr-1.5 font-mono text-[10px] opacity-70">{formatClock(ev.timestamp)}</span>
                  <span className="text-foreground">{ev.summary}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>

      <div className="space-y-1.5 border-t border-border/60 p-2.5">
        {telemetry.weakUnits.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5">
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" onClick={onCopyAttackPack}>
              <Copy className="size-3.5" />
              复制攻坚包
            </Button>
            <Button type="button" size="sm" className="h-8 gap-1 px-2 text-xs" onClick={onOpenRemediation}>
              <Sparkles className="size-3.5" />
              补漏 R{remediationRound}
            </Button>
          </div>
        ) : hasTempAi ? (
          <Button type="button" size="sm" variant="outline" className="h-8 w-full gap-1 text-xs" onClick={onOpenRemediation}>
            <Sparkles className="size-3.5" />
            查看补漏回合
          </Button>
        ) : null}
        <div className="grid grid-cols-2 gap-1.5">
          <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs text-muted-foreground" onClick={onOpenReceipt}>
            <Receipt className="size-3.5" />
            本轮收据
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs text-muted-foreground" onClick={onOpenClearAi}>
            <Trash2 className="size-3.5" />
            清除 AI 题
          </Button>
        </div>
        {onOpenHistory ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 w-full gap-1 px-2 text-xs text-muted-foreground"
            onClick={onOpenHistory}
          >
            <History className="size-3.5" />
            {historyLabel ?? (pendingArchiveCount > 0 ? `历史战绩 · 待攻坚 ${pendingArchiveCount}` : '历史战绩与错题')}
          </Button>
        ) : null}
      </div>
    </aside>
  )
}
