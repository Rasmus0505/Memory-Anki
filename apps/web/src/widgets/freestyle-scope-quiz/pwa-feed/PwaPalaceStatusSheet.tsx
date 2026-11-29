import { Copy, Receipt, Sparkles, Trash2, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import type {
  CausalEvent,
  LiveQuizTelemetry,
  UnitLiveSnapshot,
  UnitRemediationDisposition,
} from '../remediation/unitStatusModel'

function unitStatusText(unit: UnitLiveSnapshot): string {
  if (unit.phase === 'final_passed') {
    if (unit.finalizedBy === 'skipped') return '跳过·完成'
    return unit.finalizedBy === 'remediated' ? `R${unit.finalizedRound}翻盘·记得` : '终评·记得'
  }
  if (unit.disposition === 'deferred_later') return '留后待补'
  if (unit.phase === 'remediating') return `R${unit.remediationRound} ${unit.remediationAnswered}/${unit.remediationTotal}`
  if (unit.phase === 'weak_pending') return unit.effectiveRating === 2 ? '暂评·困难' : '暂评·忘记'
  if (unit.phase === 'in_progress') return `差${Math.max(1, unit.mainTotal - unit.mainAnswered)}题定评`
  return `${unit.mainTotal}题`
}

export function PwaPalaceStatusSheet({
  open,
  onClose,
  telemetry,
  recentEvents,
  remediationRound,
  onCopyAttackPack,
  onOpenRemediation,
  onOpenReceipt,
  onOpenClearAi,
  onSetUnitDisposition,
}: {
  open: boolean
  onClose: () => void
  telemetry: LiveQuizTelemetry
  recentEvents: readonly CausalEvent[]
  remediationRound: number
  onCopyAttackPack: () => void
  onOpenRemediation: () => void
  onOpenReceipt: () => void
  onOpenClearAi: () => void
  onSetUnitDisposition?: (unitId: string, disposition: UnitRemediationDisposition | null) => void
}) {
  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="本轮战况"
      className="fixed inset-0 z-[265] flex flex-col justify-end"
    >
      <div className="qf-sheet-scrim absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="qf-sheet-panel relative z-10 flex max-h-[82dvh] flex-col rounded-t-[26px] pb-[max(env(safe-area-inset-bottom,0px),1rem)]">
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[var(--color-qf-border-strong)]" />
        <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-3">
          <h3 className="text-[14px] font-semibold text-[var(--color-qf-ink-strong)]">本轮宫殿战况</h3>
          <button type="button" onClick={onClose} aria-label="关闭抽屉" className="qf-icon-btn size-8">
            <X className="size-4" />
          </button>
        </div>

        <div className="qf-scroll-panel qf-no-scrollbar min-h-0 flex-1 space-y-3 px-4 pb-3 pt-1">
          {telemetry.palaces.map((palace) => (
            <div key={palace.palaceId} className="rounded-2xl border border-[var(--color-qf-border)] bg-[var(--color-qf-glass)] p-3">
              <div className="mb-2 flex items-center justify-between text-[13px] font-semibold text-[var(--color-qf-ink-strong)]">
                <span className="truncate">{palace.title}</span>
                <span className="font-mono text-[11px] text-[var(--color-qf-muted)]">
                  {palace.finalizedCount}/{palace.totalUnitCount}
                </span>
              </div>
              <div className="space-y-1.5">
                {palace.units.map((unit) => {
                  const isWeak = unit.phase === 'weak_pending' || unit.phase === 'remediating'
                  const isSkipped = unit.finalizedBy === 'skipped'
                  const isDeferred = unit.disposition === 'deferred_later'
                  return (
                    <div key={unit.unitId} className="space-y-1 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[var(--color-qf-ink)]">{unit.title}</span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--color-qf-muted)]">
                          {unitStatusText(unit)}
                        </span>
                      </div>
                      {onSetUnitDisposition && (isWeak || isSkipped) ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isSkipped ? (
                            <button
                              type="button"
                              onClick={() => onSetUnitDisposition(unit.unitId, null)}
                              className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-muted)]"
                            >
                              撤销跳过
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onSetUnitDisposition(unit.unitId, 'skipped_done')}
                                className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-ink-soft)]"
                              >
                                标完成
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetUnitDisposition(unit.unitId, isDeferred ? null : 'deferred_later')}
                                className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-ink-soft)]"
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
            </div>
          ))}

          {recentEvents.length > 0 ? (
            <div className="rounded-2xl border border-[var(--color-qf-border)] bg-[var(--color-qf-glass)] p-3">
              <div className="mb-1.5 text-[11.5px] font-semibold text-[var(--color-qf-muted)]">刚刚发生</div>
              <div className="space-y-1 text-[11.5px] text-[var(--color-qf-ink-soft)]">
                {recentEvents.slice(0, 4).map((ev) => (
                  <div key={ev.id}>{ev.summary}</div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="qf-answer-theme grid grid-cols-2 gap-2 border-t border-[var(--color-qf-border)] px-4 pt-3">
          {telemetry.weakUnits.length > 0 ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  onClose()
                  onCopyAttackPack()
                }}
              >
                <Copy className="size-3.5" />
                复制攻坚包
              </Button>
              <Button
                type="button"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  onClose()
                  onOpenRemediation()
                }}
              >
                <Sparkles className="size-3.5" />
                补漏 R{remediationRound}
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-[var(--color-qf-muted)]"
            onClick={() => {
              onClose()
              onOpenReceipt()
            }}
          >
            <Receipt className="size-3.5" />
            本轮收据
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-[var(--color-qf-muted)]"
            onClick={() => {
              onClose()
              onOpenClearAi()
            }}
          >
            <Trash2 className="size-3.5" />
            清除 AI 题
          </Button>
        </div>
      </div>
    </div>
  )
}
