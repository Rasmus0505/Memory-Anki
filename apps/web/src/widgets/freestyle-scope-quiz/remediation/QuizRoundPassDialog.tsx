import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, CheckCircle2, LoaderCircle, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { cn } from '@/shared/lib/utils'
import { toast } from '@/shared/feedback/toast'
import type { QuizUnitSyncHandler } from '../quizUnitRatings'
import { buildRoundEndImpact, type RoundEndWriteReason } from './roundEndImpact'
import { ratingShortLabel, type LiveQuizTelemetry } from './unitStatusModel'

function reasonBadgeText(reason: RoundEndWriteReason): string {
  if (reason === 'quiz_passed') return '全对'
  if (reason === 'no_questions') return '无题'
  if (reason === 'untested') return '未做完'
  if (reason === 'weak_override') return '改评'
  return '错题'
}

export function QuizRoundPassDialog({
  open,
  onOpenChange,
  telemetry,
  onSyncRatings,
  onSynced,
  onSettleAndStartNextRound,
  onOpenPalaceRangeConfig,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  telemetry: LiveQuizTelemetry
  onSyncRatings?: QuizUnitSyncHandler
  onSynced?: (items: readonly { cardId: string; computedRating: 1 | 2 | 3 | 4 }[]) => void
  onSettleAndStartNextRound: () => Promise<void> | void
  onOpenPalaceRangeConfig?: () => void
}) {
  const [passWeakUnits, setPassWeakUnits] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) {
      setPassWeakUnits(false)
      setBusy(false)
      setError('')
    }
  }, [open])

  const impact = useMemo(
    () => buildRoundEndImpact(telemetry, { passWeakUnits }),
    [passWeakUnits, telemetry],
  )

  const canWrite = Boolean(onSyncRatings) && impact.writes.length > 0
  const priorSyncedTotal = impact.alreadySyncedPassed.length + impact.alreadySyncedWeakKept.length

  const handleConfirmWithWrite = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (canWrite && onSyncRatings) {
        const payload = impact.writes.map((item) => ({
          cardId: item.cardId,
          rating: item.rating,
        }))
        await onSyncRatings(payload)
        onSynced?.(payload.map((entry) => ({
          cardId: entry.cardId,
          computedRating: entry.rating,
        })))
      }
      onOpenChange(false)
      await onSettleAndStartNextRound()
    } catch (reason: unknown) {
      const message = reason instanceof Error ? reason.message : '写入排期失败，请重试。'
      setError(message || '写入排期失败，请重试。')
      toast.error(message || '写入排期失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  const handleEndWithoutWrite = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onSettleAndStartNextRound()
      onOpenChange(false)
    } catch (reason: unknown) {
      const message = reason instanceof Error ? reason.message : '结束本轮失败，请重试。'
      setError(message || '结束本轮失败，请重试。')
      toast.error(message || '结束本轮失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  const primaryLabel = busy
    ? '正在处理…'
    : !canWrite
      ? '确认结束并开下一轮'
      : impact.writeWeakCount === 0
        ? `写入「记得」(${impact.writeRememberedCount}) 并开下一轮`
        : `按清单写入 (${impact.writes.length}) 并开下一轮`

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
      <DialogContent className="max-w-lg" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>结束本轮</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-3 divide-x divide-border/70 border-y border-border/70 py-2.5 text-center">
          <div>
            <div className="ma-figure text-2xl font-semibold text-success-strong">
              {priorSyncedTotal}
            </div>
            <div className="text-[11px] text-muted-foreground">已入排期</div>
          </div>
          <div>
            <div className="ma-figure text-2xl font-semibold text-foreground">
              {impact.writes.length}
            </div>
            <div className="text-[11px] text-muted-foreground">待写入</div>
          </div>
          <div>
            <div className={cn(
              'ma-figure text-2xl font-semibold',
              impact.weakUnits.length > 0 ? 'text-mark' : 'text-muted-foreground',
            )}
            >
              {impact.weakUnits.length}
            </div>
            <div className="text-[11px] text-muted-foreground">待攻坚</div>
          </div>
        </div>

        {impact.weakUnits.length > 0 ? (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/60 p-1">
            <button
              type="button"
              disabled={busy}
              aria-pressed={!passWeakUnits}
              onClick={() => setPassWeakUnits(false)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                !passWeakUnits
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              薄弱保留原评 · 入历史
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={passWeakUnits}
              onClick={() => setPassWeakUnits(true)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                passWeakUnits
                  ? 'bg-card text-success-strong shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              薄弱改评「记得」过关
            </button>
          </div>
        ) : null}

        <div className="max-h-[42vh] overflow-y-auto pr-1 text-xs">
          {impact.palaceImpacts.length > 0 ? (
            <div className="divide-y divide-border/60">
              {impact.palaceImpacts.map((palace) => {
                const rememberedWrites = palace.writes.filter((w) => w.rating === 3).length
                const weakWrites = palace.writes.filter((w) => w.rating !== 3).length
                return (
                  <section key={palace.palaceId} className="space-y-1.5 py-2.5 first:pt-0.5 last:pb-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-foreground">{palace.title}</span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {[
                          rememberedWrites > 0 ? `记记得 ${rememberedWrites}` : null,
                          weakWrites > 0 ? `记薄弱 ${weakWrites}` : null,
                          palace.keptWeakCount > 0 ? `保留薄弱 ${palace.keptWeakCount}` : null,
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    {palace.writes.length > 0 ? (
                      <ul className="space-y-1 pl-2">
                        {palace.writes.map((item) => (
                          <li key={item.unit.unitId} className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={cn(
                                  'size-1.5 shrink-0 rounded-full',
                                  item.rating === 3 ? 'bg-success' : 'bg-mark',
                                )}
                                aria-hidden="true"
                              />
                              <span className="truncate text-foreground">{item.unit.title}</span>
                              <span className="shrink-0 text-[10.5px] text-muted-foreground">
                                {reasonBadgeText(item.reason)}
                              </span>
                            </span>
                            <span
                              className={cn(
                                'shrink-0 font-medium',
                                item.rating === 3 ? 'text-success-strong' : 'text-mark',
                              )}
                            >
                              → {ratingShortLabel(item.rating)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {palace.keptWeakCount > 0 && palace.writes.length === 0 ? (
                      <div className="flex items-center gap-1.5 pl-2 text-mark">
                        <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                        <span>{palace.keptWeakCount} 个薄弱单元已入排期，结算后收入历史待攻坚</span>
                      </div>
                    ) : null}
                  </section>
                )
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 py-4 text-success-strong">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span>本轮 {telemetry.roundSummary.totalUnits} 个单元均已入排期</span>
            </div>
          )}
        </div>

        {impact.hasPriorSyncedUnits && canWrite ? (
          <p className="text-[11px] text-muted-foreground">
            此前已写入的 {priorSyncedTotal} 个单元已生效，「不改排期」不会回退它们。
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs font-medium text-mark">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              className="flex-1 gap-1.5"
              disabled={busy}
              onClick={() => void handleConfirmWithWrite()}
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              {primaryLabel}
            </Button>
            {canWrite ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleEndWithoutWrite()}
              >
                不改排期，直接结束
              </Button>
            ) : onOpenPalaceRangeConfig ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="gap-1.5"
                onClick={() => {
                  onOpenChange(false)
                  onOpenPalaceRangeConfig()
                }}
              >
                <SlidersHorizontal className="size-3.5" />
                调整范围
              </Button>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
