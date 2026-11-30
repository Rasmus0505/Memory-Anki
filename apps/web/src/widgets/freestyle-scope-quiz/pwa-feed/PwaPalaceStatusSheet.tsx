import { useMemo, useState } from 'react'
import { ChevronRight, Copy, Flag, Sparkles, Trash2, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import { unitLedgerStatusLabel, UnitScheduleDot } from '../remediation/QuizLedgerPalaceSection'
import type { UnitPreviewCoverage } from '../remediation/previewModel'
import { isQuizMapUnitPassed, quizMapPassedCount } from '../remediation/unitStatusModel'
import type {
  LiveQuizTelemetry,
  PalaceLiveSnapshot,
  UnitLiveSnapshot,
  UnitRemediationDisposition,
} from '../remediation/unitStatusModel'

export function PwaPalaceStatusSheet({
  open,
  onClose,
  telemetry,
  hasScheduleTracking = false,
  remediationRound,
  onCopyAttackPack,
  onOpenRemediation,
  onOpenEndRound,
  onOpenClearAi,
  onSetUnitDisposition,
  onJumpToUnit,
  onPassUnit,
  onUndoUnit,
  onSkipNoQuestionUnit,
  previewCoverageByUnit,
  onPreviewCurrentUnit,
}: {
  open: boolean
  onClose: () => void
  telemetry: LiveQuizTelemetry
  hasScheduleTracking?: boolean
  remediationRound: number
  onCopyAttackPack: () => void
  onOpenRemediation: () => void
  onOpenEndRound?: () => void
  onOpenClearAi: () => void
  onSetUnitDisposition?: (unitId: string, disposition: UnitRemediationDisposition | null) => void
  onJumpToUnit?: (unit: UnitLiveSnapshot) => void
  onPassUnit?: (unit: UnitLiveSnapshot) => void
  onUndoUnit?: (unit: UnitLiveSnapshot) => void
  onSkipNoQuestionUnit?: (unit: UnitLiveSnapshot) => void
  previewCoverageByUnit?: ReadonlyMap<string, UnitPreviewCoverage>
  onPreviewCurrentUnit?: () => void
}) {
  const [showCleared, setShowCleared] = useState(false)

  const { activePalaces, clearedPalaces } = useMemo(() => {
    const active: PalaceLiveSnapshot[] = []
    const cleared: PalaceLiveSnapshot[] = []
    for (const palace of telemetry.palaces) {
      const done = quizMapPassedCount(palace, hasScheduleTracking) === palace.totalUnitCount
      if (done) cleared.push(palace)
      else active.push(palace)
    }
    return { activePalaces: active, clearedPalaces: cleared }
  }, [hasScheduleTracking, telemetry.palaces])

  if (!open) return null

  const summary = telemetry.roundSummary
  const passedTotal = telemetry.units.filter((unit) => isQuizMapUnitPassed(unit, hasScheduleTracking)).length

  const renderPalaceCard = (palace: PalaceLiveSnapshot) => {
    const passed = quizMapPassedCount(palace, hasScheduleTracking)
    return (
      <div
        key={palace.palaceId}
        className="rounded-2xl border border-[var(--color-qf-border)] bg-[var(--color-qf-glass)] p-3"
      >
        <div className="mb-2 flex items-center justify-between text-[13px] font-semibold text-[var(--color-qf-ink-strong)]">
          <span className="truncate">{palace.title}</span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--color-qf-muted)]">
            {passed}/{palace.totalUnitCount}
          </span>
        </div>
        <div className="space-y-2">
          {palace.units.map((unit) => {
            const status = unitLedgerStatusLabel(unit, hasScheduleTracking)
            const isWeak = unit.phase === 'weak_pending' || unit.phase === 'remediating'
            const isNoQuestions = unit.phase === 'no_questions'
            const isSkipped = unit.finalizedBy === 'skipped'
            const isDeferred = unit.disposition === 'deferred_later'
            const canJump = unit.hasQuestions && Boolean(onJumpToUnit)
            const cov = previewCoverageByUnit?.get(unit.unitId)

            return (
              <div key={unit.unitId} className="space-y-1 text-[12px]">
                <button
                  type="button"
                  disabled={!canJump}
                  onClick={() => {
                    if (!canJump) return
                    onClose()
                    onJumpToUnit?.(unit)
                  }}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <UnitScheduleDot unit={unit} />
                    <span className="truncate text-[var(--color-qf-ink)]">{unit.title}</span>
                    {cov && cov.totalNodes > 0 && cov.coveredNodes > 0 ? (
                      <span className="shrink-0 font-mono text-[10px] text-[var(--color-qf-amber)]">
                        预习 {cov.percent}%
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--color-qf-muted)]">
                    {status.text}
                  </span>
                </button>
                {(isWeak || isNoQuestions || isSkipped) ? (
                  <div className="flex flex-wrap items-center gap-1.5 pl-3.5">
                    {isSkipped ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onUndoUnit) onUndoUnit(unit)
                          else onSetUnitDisposition?.(unit.unitId, null)
                        }}
                        className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-muted)]"
                      >
                        撤销
                      </button>
                    ) : null}
                    {(isWeak || isNoQuestions) ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onPassUnit) onPassUnit(unit)
                          else onSetUnitDisposition?.(unit.unitId, 'skipped_done')
                        }}
                        className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-ink-soft)]"
                      >
                        标掌握
                      </button>
                    ) : null}
                    {isNoQuestions && onSkipNoQuestionUnit ? (
                      <button
                        type="button"
                        onClick={() => onSkipNoQuestionUnit(unit)}
                        className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-muted)]"
                      >
                        跳过本轮
                      </button>
                    ) : null}
                    {isWeak && onSetUnitDisposition ? (
                      <button
                        type="button"
                        onClick={() => onSetUnitDisposition(unit.unitId, isDeferred ? null : 'deferred_later')}
                        className="rounded border border-[var(--color-qf-border)] px-2 py-0.5 text-[10.5px] text-[var(--color-qf-ink-soft)]"
                      >
                        {isDeferred ? '恢复补漏' : '留后补'}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="本轮进度"
      className="fixed inset-0 z-[265] flex flex-col justify-end"
    >
      <div className="qf-sheet-scrim absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="qf-sheet-panel relative z-10 flex max-h-[82dvh] flex-col rounded-t-[26px] pb-[max(env(safe-area-inset-bottom,0px),1rem)]">
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[var(--color-qf-border-strong)]" />
        <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-3">
          <div className="flex items-baseline gap-2.5">
            <h3 className="text-[14px] font-semibold text-[var(--color-qf-ink-strong)]">本轮进度</h3>
            <span className="font-mono text-[12px] tabular-nums text-[var(--color-qf-muted)]">
              {hasScheduleTracking ? '已入排期' : '已通过'} {passedTotal}/{summary.totalUnits}
              {summary.weakUnits > 0 ? ` · 待攻坚 ${summary.weakUnits}` : ''}
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭抽屉" className="qf-icon-btn size-8">
            <X className="size-4" />
          </button>
        </div>

        <div className="qf-scroll-panel qf-no-scrollbar min-h-0 flex-1 space-y-3 px-4 pb-3 pt-1">
          {activePalaces.map(renderPalaceCard)}

          {clearedPalaces.length > 0 ? (
            <div className="space-y-2">
              {activePalaces.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={showCleared}
                  onClick={() => setShowCleared((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-[12px] font-medium text-[var(--color-qf-ok)]"
                >
                  <span className="flex items-center gap-1">
                    <ChevronRight className={cn('size-3.5 transition-transform', showCleared && 'rotate-90')} />
                    已全部通关
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--color-qf-muted)]">
                    {clearedPalaces.length} 宫殿
                  </span>
                </button>
              ) : null}
              {(activePalaces.length === 0 || showCleared) ? clearedPalaces.map(renderPalaceCard) : null}
            </div>
          ) : null}
        </div>

        <div className="qf-answer-theme space-y-2 border-t border-[var(--color-qf-border)] px-4 pt-3">
          <div className={cn('grid gap-2', (summary.weakUnits > 0 || onPreviewCurrentUnit) && onOpenEndRound ? 'grid-cols-2' : 'grid-cols-1')}>
            {summary.weakUnits > 0 ? (
              <Button
                type="button"
                variant="outline"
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
            ) : null}
            {onPreviewCurrentUnit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  onClose()
                  onPreviewCurrentUnit()
                }}
              >
                <Sparkles className="size-3.5" />
                先预习本节
              </Button>
            ) : null}
            {onOpenEndRound ? (
              <Button
                type="button"
                size="sm"
                className={cn('gap-1.5', summary.weakUnits > 0 && onPreviewCurrentUnit ? 'col-span-2' : '')}
                onClick={() => {
                  onClose()
                  onOpenEndRound()
                }}
              >
                <Flag className="size-3.5" />
                结束本轮
              </Button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 text-xs text-[var(--color-qf-muted)]"
              onClick={() => {
                onClose()
                onCopyAttackPack()
              }}
            >
              <Copy className="size-3" />
              攻坚包
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 text-xs text-[var(--color-qf-muted)]"
              onClick={() => {
                onClose()
                onOpenClearAi()
              }}
            >
              <Trash2 className="size-3" />
              清AI题
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
