import type { CSSProperties } from 'react'
import { CheckCircle2, Plus, TriangleAlert } from 'lucide-react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import type { QuizFlowTrack, RemediationRound } from '../remediation/useRemediationSession'

export function PwaBatchEmptyState({
  onClearBatch,
}: {
  onClearBatch?: () => void
}) {
  return (
    <div
      data-testid="pwa-batch-empty-state"
      className="qf-card-surface flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-[var(--color-qf-muted)]"
    >
      <span>所选范围暂无题目</span>
      {onClearBatch ? (
        <button
          type="button"
          onClick={onClearBatch}
          className="qf-top-pill rounded-full px-4 py-1.5 text-xs font-medium"
        >
          全部题目
        </button>
      ) : null}
    </div>
  )
}

export function PwaBatchCompleteBanner({
  answeredCount,
  totalCount,
  weakCount,
  nextBatchLabel,
  onOpenRemediation,
  onSelectNextBatch,
  onClearBatch,
}: {
  answeredCount: number
  totalCount: number
  weakCount: number
  nextBatchLabel?: string | null
  onOpenRemediation?: () => void
  onSelectNextBatch?: () => void
  onClearBatch?: () => void
}) {
  return (
    <div
      data-testid="pwa-batch-complete-banner"
      className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-[12px] font-medium"
      style={{
        borderColor: 'color-mix(in srgb, var(--color-qf-ok) 42%, transparent)',
        backgroundColor: 'color-mix(in srgb, var(--color-qf-ok) 12%, transparent)',
        color: 'var(--color-qf-ok)',
      }}
    >
      <span className="flex items-center gap-1.5">
        <CheckCircle2 className="size-3.5 shrink-0" />
        <span>
          本批已刷完（{answeredCount}/{totalCount}）
          {weakCount > 0 ? ` · 待补 ${weakCount}` : ''}
        </span>
      </span>
      <div className="flex items-center gap-1.5">
        {weakCount > 0 && onOpenRemediation ? (
          <button
            type="button"
            onClick={onOpenRemediation}
            className="rounded-lg border border-current/35 px-2 py-0.5 text-[11.5px] font-semibold"
          >
            去补漏
          </button>
        ) : null}
        {nextBatchLabel && onSelectNextBatch ? (
          <button
            type="button"
            onClick={onSelectNextBatch}
            className="rounded-lg bg-[var(--color-qf-ok)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--color-qf-ink-on-accent)]"
          >
            下一批：{nextBatchLabel}
          </button>
        ) : null}
        {onClearBatch ? (
          <button
            type="button"
            onClick={onClearBatch}
            className="rounded-lg border border-[var(--color-qf-border-strong)] px-2 py-0.5 text-[11.5px] text-[var(--color-qf-ink)]"
          >
            全部题目
          </button>
        ) : null}
      </div>
    </div>
  )
}

export function PwaTrackSwitcherBar({
  activeTrack,
  historyMode,
  hasPreview,
  previewAnsweredCount,
  previewTotal,
  previewImportVisible,
  remediationRounds,
  activeRemediationRoundNumber,
  remediationImportVisible,
  remediationBadgeCount,
  onSelectPreview,
  onSelectMain,
  onSelectRemediationRound,
  onTogglePreviewImport,
  onOpenNewRemediation,
}: {
  activeTrack: QuizFlowTrack
  historyMode: boolean
  hasPreview: boolean
  previewAnsweredCount: number
  previewTotal: number
  previewImportVisible: boolean
  remediationRounds: readonly RemediationRound[]
  activeRemediationRoundNumber?: number
  remediationImportVisible: boolean
  remediationBadgeCount: number
  onSelectPreview: () => void
  onSelectMain: () => void
  onSelectRemediationRound: (roundNumber: number) => void
  onTogglePreviewImport: () => void
  onOpenNewRemediation: () => void
}) {
  return (
    <div
      data-testid="pwa-track-switcher"
      className="qf-no-scrollbar mb-1.5 flex shrink-0 items-center gap-1.5 overflow-x-auto px-0.5"
    >
      {hasPreview && !historyMode ? (
        <button
          type="button"
          data-testid="pwa-track-preview"
          onClick={onSelectPreview}
          className="qf-chip h-7 shrink-0 px-2.5 text-[11.5px] font-semibold transition-opacity"
          style={{
            '--qf-chip-color': activeTrack === 'preview' ? 'var(--color-qf-amber)' : 'var(--color-qf-muted)',
            opacity: activeTrack === 'preview' ? 1 : 0.72,
          } as CSSProperties}
        >
          {previewTotal > 0 ? `预习 · ${previewAnsweredCount}/${previewTotal}` : '预习'}
        </button>
      ) : null}

      <button
        type="button"
        data-testid="pwa-track-main"
        onClick={onSelectMain}
        className="qf-chip h-7 shrink-0 px-2.5 text-[11.5px] font-semibold transition-opacity"
        style={{
          '--qf-chip-color': activeTrack === 'main' ? 'var(--color-qf-sky)' : 'var(--color-qf-muted)',
          opacity: activeTrack === 'main' ? 1 : 0.72,
        } as CSSProperties}
      >
        {historyMode ? '原题' : '真题'}
      </button>

      {remediationRounds.map((round) => {
        const isSelected =
          activeTrack === 'remediation'
          && !remediationImportVisible
          && round.roundNumber === activeRemediationRoundNumber
        return (
          <button
            key={round.roundNumber}
            type="button"
            data-testid={`pwa-track-r${round.roundNumber}`}
            onClick={() => onSelectRemediationRound(round.roundNumber)}
            className="qf-chip h-7 shrink-0 px-2.5 text-[11.5px] font-semibold transition-opacity"
            style={{
              '--qf-chip-color': isSelected ? 'var(--color-qf-variant)' : 'var(--color-qf-muted)',
              opacity: isSelected ? 1 : 0.78,
            } as CSSProperties}
          >
            R{round.roundNumber} · {round.items.length}
          </button>
        )
      })}

      {activeTrack === 'preview' && hasPreview ? (
        <button
          type="button"
          data-testid="pwa-preview-add-toggle"
          onClick={onTogglePreviewImport}
          className="qf-chip ml-auto h-7 shrink-0 px-2.5 text-[11.5px] font-semibold"
          style={{ '--qf-chip-color': 'var(--color-qf-amber)' } as CSSProperties}
        >
          <Plus className="size-3" />
          {previewImportVisible && previewTotal > 0 ? '继续练' : '预习新题'}
        </button>
      ) : (
        <button
          type="button"
          data-testid="pwa-remediation-toggle"
          onClick={onOpenNewRemediation}
          className="qf-chip ml-auto h-7 shrink-0 px-2.5 text-[11.5px] font-semibold"
          style={{
            '--qf-chip-color': remediationImportVisible
              ? 'var(--color-qf-variant)'
              : remediationBadgeCount > 0
                ? 'var(--color-qf-bad)'
                : 'var(--color-qf-muted)',
          } as CSSProperties}
        >
          <Plus className="size-3" />
          {remediationImportVisible && remediationRounds.length > 0
            ? '继续刷'
            : remediationRounds.length === 0 && remediationBadgeCount > 0
              ? `补漏·${remediationBadgeCount}`
              : '新题'}
        </button>
      )}
    </div>
  )
}

export function PwaRemediationClosureNotice({
  activeRoundNumber,
  items,
  states,
  wrongCount,
  batchLocked,
  activeBatchSummary,
  onSelectMain,
  onStartNextRound,
  onResolveBatch,
  onOpenNextBatch,
}: {
  activeRoundNumber: number
  items: readonly RemediationQuestionItem[]
  states: Readonly<Record<number, QuizRuntimeState>>
  wrongCount: number
  batchLocked?: boolean
  activeBatchSummary?: {
    activeTotal: number
    pendingCount: number
    missingImportCount: number
    remainingUnexportedCount: number
  }
  onSelectMain: () => void
  onStartNextRound: () => void
  onResolveBatch?: (mode: 'waive' | 'pass' | 'defer', affectedUnitIds: readonly string[]) => void
  onOpenNextBatch?: () => void
}) {
  const missingImportCount = activeBatchSummary?.missingImportCount ?? 0
  const hasRemainingBatch = (activeBatchSummary?.remainingUnexportedCount ?? 0) > 0
  const needsClosure = wrongCount > 0 || (Boolean(batchLocked) && missingImportCount > 0)
  const affectedUnitIds = [...new Set(
    items
      .filter((item) => {
        const st = states[item.id]
        return st?.resolved && st.correct === false
      })
      .map((item) => item.remediationMeta.unitId),
  )]
  const statusText = !needsClosure
    ? `R${activeRoundNumber} 全通`
    : [
        wrongCount > 0 ? `仍有 ${wrongCount} 题未通` : null,
        missingImportCount > 0 ? `漏出 ${missingImportCount} 题` : null,
      ].filter(Boolean).join(' · ')

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium"
      style={{
        borderColor: !needsClosure
          ? 'color-mix(in srgb, var(--color-qf-ok) 45%, transparent)'
          : 'color-mix(in srgb, var(--color-qf-bad) 40%, transparent)',
        backgroundColor: !needsClosure
          ? 'color-mix(in srgb, var(--color-qf-ok) 12%, transparent)'
          : 'color-mix(in srgb, var(--color-qf-bad) 12%, transparent)',
        color: !needsClosure ? 'var(--color-qf-ok)' : 'var(--color-qf-bad)',
      }}
    >
      <span className="flex items-center gap-1.5">
        {!needsClosure ? <CheckCircle2 className="size-3.5" /> : <TriangleAlert className="size-3.5" />}
        {statusText}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {!needsClosure ? (
          <>
            {hasRemainingBatch && onOpenNextBatch ? (
              <button
                type="button"
                onClick={onOpenNextBatch}
                className="rounded-lg border border-current/30 px-2 py-0.5 text-[11.5px] font-semibold"
              >
                下一批
              </button>
            ) : null}
            <button
              type="button"
              onClick={onSelectMain}
              className="rounded-lg bg-[var(--color-qf-ok)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--color-qf-ink-on-accent)]"
            >
              回主线
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onStartNextRound}
              className="rounded-lg bg-[var(--color-qf-bad)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--color-qf-ink-on-accent)]"
            >
              第 {activeRoundNumber + 1} 轮
            </button>
            {onResolveBatch && batchLocked ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onResolveBatch('defer', affectedUnitIds)
                    onOpenNextBatch?.()
                  }}
                  className="rounded-lg border border-[var(--color-qf-border-strong)] px-2 py-0.5 text-[11.5px] text-[var(--color-qf-ink)]"
                >
                  切下一批
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResolveBatch('waive', affectedUnitIds)
                    if (hasRemainingBatch) onOpenNextBatch?.()
                  }}
                  className="rounded-lg border border-[var(--color-qf-border-strong)] px-2 py-0.5 text-[11.5px] text-[var(--color-qf-ink)]"
                >
                  放过
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResolveBatch('pass', affectedUnitIds)
                    if (hasRemainingBatch) onOpenNextBatch?.()
                  }}
                  className="rounded-lg border border-[var(--color-qf-ok)]/40 px-2 py-0.5 text-[11.5px] text-[var(--color-qf-ok)]"
                >
                  已掌握
                </button>
              </>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
