import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, Copy, SlidersHorizontal, Sparkles, TriangleAlert } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import type { LiveQuizTelemetry } from './unitStatusModel'

export function QuizSettlementReceiptDialog({
  open,
  onOpenChange,
  telemetry,
  onCopyNextRound,
  onGoToRemediation,
  onSettleAndStartNextRound,
  onOpenPalaceRangeConfig,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  telemetry: LiveQuizTelemetry
  onCopyNextRound: () => void
  onGoToRemediation: () => void
  onSettleAndStartNextRound?: () => void
  onOpenPalaceRangeConfig?: () => void
}) {
  const [confirmArchiveNext, setConfirmArchiveNext] = useState(false)
  useEffect(() => {
    if (!open) setConfirmArchiveNext(false)
  }, [open])

  const directPassed = telemetry.units.filter((u) => u.phase === 'final_passed' && u.finalizedBy === 'direct')
  const remediatedPassed = telemetry.units.filter((u) => u.phase === 'final_passed' && u.finalizedBy === 'remediated')
  const stillWeak = telemetry.weakUnits
  const pending = telemetry.units.filter((u) => u.phase === 'untested' || u.phase === 'in_progress')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>本轮终评收据</DialogTitle>
        </DialogHeader>

        <div className="ma-stamp-pop grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-muted/25 p-3 text-center">
          <div>
            <div className="ma-figure text-2xl font-semibold text-success-strong">{directPassed.length}</div>
            <div className="text-[11px] text-muted-foreground">一次终评记得</div>
          </div>
          <div>
            <div className="ma-figure text-2xl font-semibold text-warning-strong">{remediatedPassed.length}</div>
            <div className="text-[11px] text-muted-foreground">补漏翻盘记得</div>
          </div>
          <div>
            <div className="ma-figure text-2xl font-semibold text-mark">{stillWeak.length}</div>
            <div className="text-[11px] text-muted-foreground">仍待攻坚</div>
          </div>
        </div>

        <div className="max-h-[48vh] space-y-3 overflow-y-auto pr-1 text-xs">
          {remediatedPassed.length > 0 ? (
            <section className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-success-strong">
                <Sparkles className="size-3.5" />
                经补漏翻盘 · 终评「记得」
              </div>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60">
                {remediatedPassed.map((u) => (
                  <div key={u.unitId} className="flex items-center justify-between px-3 py-1.5">
                    <span className="truncate font-medium">{u.title}</span>
                    <span className="shrink-0 rounded bg-success-soft px-1.5 py-0.5 text-[11px] text-success-strong">
                      R{u.finalizedRound} 通关
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {directPassed.length > 0 ? (
            <section className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-success-strong">
                <CheckCircle2 className="size-3.5" />
                一次通过 · 终评「记得」
              </div>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60">
                {directPassed.map((u) => (
                  <div key={u.unitId} className="flex items-center justify-between px-3 py-1.5">
                    <span className="truncate font-medium">{u.title}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{u.mainTotal}/{u.mainTotal}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {stillWeak.length > 0 ? (
            <section className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-mark">
                <TriangleAlert className="size-3.5" />
                仍待攻坚
              </div>
              <div className="divide-y divide-border/50 rounded-lg border border-mark/30">
                {stillWeak.map((u) => (
                  <div key={u.unitId} className="flex items-center justify-between px-3 py-1.5">
                    <span className="truncate font-medium">{u.title}</span>
                    <span className="text-[11px] text-mark">
                      {u.effectiveRating === 2 ? '困难' : '忘记'} · 错 {u.mainWrong} 题
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {pending.length > 0 ? (
            <div className="text-muted-foreground">
              另有 {pending.length} 个单元尚未做完，暂未定评。
            </div>
          ) : null}
        </div>

        {stillWeak.length > 0 ? (
          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              className="flex-1 gap-1.5"
              onClick={onCopyNextRound}
            >
              <Copy className="size-4" />
              复制攻坚包
            </Button>
            <Button
              type="button"
              className="flex-1 gap-1.5"
              onClick={() => {
                onOpenChange(false)
                onGoToRemediation()
              }}
            >
              <Sparkles className="size-4" />
              进入补漏回合
            </Button>
          </div>
        ) : null}

        {onSettleAndStartNextRound || onOpenPalaceRangeConfig ? (
          <div className="space-y-2 border-t border-border/60 pt-3">
            {confirmArchiveNext && stillWeak.length > 0 && onSettleAndStartNextRound ? (
              <div className="space-y-2 rounded-lg border border-mark/35 bg-mark-soft/40 p-2.5 text-xs">
                <p className="text-foreground">
                  还有 {stillWeak.length} 个薄弱单元未攻坚，结算后将自动收入「历史战绩」随时回练
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setConfirmArchiveNext(false)
                      onOpenChange(false)
                      onGoToRemediation()
                    }}
                  >
                    先去补漏攻坚
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setConfirmArchiveNext(false)
                      onOpenChange(false)
                      onSettleAndStartNextRound()
                    }}
                  >
                    确认归档并开下一轮
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {onSettleAndStartNextRound ? (
                  <Button
                    type="button"
                    variant={stillWeak.length === 0 ? 'default' : 'outline'}
                    className="flex-1 gap-1.5"
                    onClick={() => {
                      if (stillWeak.length > 0) {
                        setConfirmArchiveNext(true)
                        return
                      }
                      onOpenChange(false)
                      onSettleAndStartNextRound()
                    }}
                  >
                    <ArrowRight className="size-4" />
                    结算并开下一轮新题
                  </Button>
                ) : null}
                {onOpenPalaceRangeConfig ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => {
                      onOpenChange(false)
                      onOpenPalaceRangeConfig()
                    }}
                  >
                    <SlidersHorizontal className="size-4" />
                    调整宫殿与章节范围
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
