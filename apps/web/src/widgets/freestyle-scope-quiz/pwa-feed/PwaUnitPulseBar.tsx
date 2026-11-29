import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronRight, Sparkles } from 'lucide-react'
import type { CausalEvent, UnitLiveSnapshot } from '../remediation/unitStatusModel'

export function PwaUnitPulseBar({
  unit,
  latestReceipt,
  weakCount,
  onOpenSheet,
}: {
  unit: UnitLiveSnapshot | null
  latestReceipt: CausalEvent | null
  weakCount: number
  onOpenSheet: () => void
}) {
  const [stampEvent, setStampEvent] = useState<CausalEvent | null>(null)

  useEffect(() => {
    if (!latestReceipt) return
    if (latestReceipt.kind !== 'unit_final_remembered' && latestReceipt.kind !== 'remediation_flipped_remembered') {
      return
    }
    setStampEvent(latestReceipt)
    const timer = window.setTimeout(() => setStampEvent(null), 1800)
    return () => window.clearTimeout(timer)
  }, [latestReceipt])

  if (!unit && !stampEvent && weakCount === 0) return null

  const tone = stampEvent
    ? (stampEvent.kind === 'remediation_flipped_remembered' ? 'flip' : 'final')
    : unit?.phase === 'weak_pending' || unit?.phase === 'remediating'
      ? 'weak'
      : unit?.phase === 'final_passed'
        ? 'final'
        : 'neutral'

  const statusText = stampEvent
    ? stampEvent.summary
    : unit
      ? unit.phase === 'final_passed'
        ? '终评·记得'
        : unit.phase === 'weak_pending'
          ? (unit.effectiveRating === 2 ? '暂评·困难' : '暂评·忘记')
          : unit.phase === 'remediating'
            ? `R${unit.remediationRound} ${unit.remediationAnswered}/${unit.remediationTotal}`
            : `差${Math.max(1, unit.mainTotal - unit.mainAnswered)}题定评`
      : `待攻坚 ${weakCount}`

  return (
    <button
      type="button"
      data-testid="pwa-unit-pulse-bar"
      data-tone={tone}
      onClick={onOpenSheet}
      className={`qf-pulse-bar mb-2 flex h-6 w-full shrink-0 items-center justify-between gap-2 rounded-full px-3 text-[11px] font-medium ${stampEvent ? 'qf-pulse-flip' : ''}`}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {stampEvent?.kind === 'remediation_flipped_remembered' ? (
          <Sparkles className="size-3 shrink-0" />
        ) : tone === 'final' ? (
          <CheckCircle2 className="size-3 shrink-0" />
        ) : null}
        <span className="truncate">{stampEvent ? stampEvent.summary : unit?.title ?? '本轮战况'}</span>
      </span>
      {!stampEvent ? (
        <span className="flex shrink-0 items-center gap-1 font-mono text-[10.5px]">
          <span>{statusText}</span>
          <ChevronRight className="size-3 opacity-70" />
        </span>
      ) : null}
    </button>
  )
}
