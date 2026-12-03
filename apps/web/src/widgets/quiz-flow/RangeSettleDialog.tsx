import { useEffect, useState } from 'react'
import { settlementWarnings, type SettlementSummary } from '@/modules/quiz-flow/public'
import { cn } from '@/shared/lib/utils'

/**
 * 范围结算的二次确认：先把这一块的真实情况摆出来（做了多少、错题补没补完、
 * 有没有没做的），免得以为做完了其实没做完就结算掉。
 */
export function RangeSettleDialog({
  summary,
  onConfirm,
  onClose,
  onGoUnfinished,
}: {
  summary: SettlementSummary
  onConfirm: () => Promise<void>
  onClose: () => void
  onGoUnfinished: () => void
}) {
  const [busy, setBusy] = useState(false)
  const warnings = settlementWarnings(summary)
  const left = summary.questions - summary.answered
  const openWrong = summary.wrong - summary.wrong_cleared
  const ready = left === 0 && openWrong === 0
  const accuracy = summary.answered ? Math.round((summary.correct / summary.answered) * 100) : 0
  const pct = (n: number) => (summary.questions ? `${(n / summary.questions) * 100}%` : '0%')

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="qf-phone-layer qf-m-scrim fixed inset-0 z-[120] flex items-center justify-center bg-qf-scrim p-4" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-label={`结算「${summary.title}」`}
        onClick={(event) => event.stopPropagation()}
        className="qf-m-dialog max-h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-2rem)] w-full max-w-[460px] overflow-y-auto rounded-3xl border border-qf-border-strong bg-qf-sheet p-6 text-qf-ink shadow-[0_30px_80px_-30px_var(--color-qf-shadow)]"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-qf-muted">
              {/^\d/.test(summary.scope_kind ?? '') ? `结算 ${summary.scope_kind}` : `结算${summary.scope_kind ?? '这一块'}`}
              {summary.scope_detail ? <span className="text-qf-faint"> · {summary.scope_detail}</span> : null}
            </p>
            <h2 className="mt-0.5 line-clamp-2 font-serif text-xl font-semibold leading-snug" title={summary.title}>{summary.title}</h2>
          </div>
          <span className={cn('mt-1 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold', ready ? 'bg-qf-ok/15 text-qf-ok' : 'bg-qf-amber/15 text-qf-amber')}>
            {ready ? '✓ 全部做完' : '还没做完'}
          </span>
        </div>

        {/* 一根条看全貌：对 / 错已补 / 错待补 / 没做 */}
        <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-qf-glass" aria-hidden="true">
          <span className="bg-qf-ok" style={{ width: pct(summary.correct) }} />
          <span className="bg-qf-ok/50" style={{ width: pct(summary.wrong_cleared) }} />
          <span className="bg-qf-bad" style={{ width: pct(openWrong) }} />
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-qf-muted">
          <span><i className="mr-1 inline-block size-2 rounded-full bg-qf-ok" />答对 {summary.correct}</span>
          {summary.wrong_cleared ? <span><i className="mr-1 inline-block size-2 rounded-full bg-qf-ok/50" />错题已补 {summary.wrong_cleared}</span> : null}
          {openWrong ? <span><i className="mr-1 inline-block size-2 rounded-full bg-qf-bad" />错题待补 {openWrong}</span> : null}
          {left ? <span><i className="mr-1 inline-block size-2 rounded-full bg-qf-glass-hover" />没做 {left}</span> : null}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            ['已做', `${summary.answered}/${summary.questions}`, left ? 'text-qf-amber' : 'text-qf-ink'],
            ['正确率', summary.answered ? `${accuracy}%` : '—', 'text-qf-ink'],
            ['写入排期', `${summary.rated.length}/${summary.units}`, 'text-qf-ok'],
          ].map(([label, value, tone]) => (
            <div key={label} className="rounded-2xl bg-qf-glass px-2 py-3">
              <div className={cn('text-lg font-semibold tabular-nums', tone)}>{value}</div>
              <div className="text-[11px] text-qf-muted">{label}</div>
            </div>
          ))}
        </div>

        <ul className="mt-4 space-y-1.5 text-[13px] leading-relaxed">
          {warnings.length ? warnings.map((w) => (
            <li key={w.text} className={cn('flex gap-2', w.tone === 'warn' ? 'text-qf-amber' : 'text-qf-ink-soft')}>
              <span aria-hidden="true">{w.tone === 'warn' ? '!' : '·'}</span>
              <span>{w.text}</span>
            </li>
          )) : (
            <li className="flex gap-2 text-qf-ok"><span aria-hidden="true">✓</span><span>这一块做完了，错题也都补完了，放心结算。</span></li>
          )}
        </ul>
        <p className="mt-3 text-[11px] leading-relaxed text-qf-faint">
          结算后这一块本轮不再出题，地图上记为「已结算」；已写入的复习排期不变。点错了可以右键「撤销结算」。
        </p>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">再做一会儿</button>
          {left ? (
            <button type="button" onClick={onGoUnfinished} className="rounded-xl border border-qf-amber/50 px-4 py-2 text-sm text-qf-amber hover:bg-qf-amber/10">
              先去做没做的 {left} 题
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            autoFocus={ready}
            onClick={() => {
              setBusy(true)
              void onConfirm().finally(() => setBusy(false))
            }}
            className={cn(
              'rounded-xl px-4 py-2 text-sm font-semibold text-qf-ink-on-accent disabled:opacity-60',
              ready ? 'bg-qf-ok shadow-[0_8px_20px_-8px_var(--color-qf-ok-shade)]' : 'bg-qf-amber/85',
            )}
          >
            {busy ? '结算中…' : ready ? '结算' : '仍然结算'}
          </button>
        </div>
      </div>
    </div>
  )
}
