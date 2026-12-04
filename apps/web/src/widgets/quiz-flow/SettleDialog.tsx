import { useState } from 'react'
import type { QuizFlowProgress, QuizFlowSession } from '@/modules/quiz-flow/public'
import { cn } from '@/shared/lib/utils'

const LABEL: Record<number, string> = { 1: '忘记', 2: '困难', 3: '记得', 4: '轻松' }

/**
 * 结束本轮前说清楚后果：做了多少、错了多少、哪些单元已写进排期、哪些不会改、
 * 没做的题怎么处理、下一轮从哪来。确认后才结算。
 */
export function SettleDialog({
  session,
  progress,
  onConfirm,
  onClose,
  remediationOpen,
}: {
  remediationOpen: number
  session: QuizFlowSession
  progress: QuizFlowProgress
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const total = progress.question_ids.length
  const answered = progress.completed_ids.length
  const wrong = Object.values(progress.states).filter((s) => s.resolved && s.correct === false).length
  const manual = session.settings.flow.manual_ratings ?? {}
  const units = session.map.units
  const written = units.filter((u) => u.synced_rating || manual[u.unit_id])
  const pendingUnits = units.filter((u) => !u.synced_rating && !manual[u.unit_id] && u.answered > 0)
  const auto = session.settings.flow.auto_schedule
  return (
    <div className="qf-phone-layer qf-m-scrim fixed inset-0 z-[120] flex items-center justify-center bg-qf-scrim p-4" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-label="结算本轮"
        onClick={(event) => event.stopPropagation()}
        className="qf-m-dialog max-h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-2rem)] w-full max-w-[520px] overflow-y-auto rounded-3xl border border-qf-border-strong bg-qf-sheet p-6 text-qf-ink shadow-[0_30px_80px_-30px_var(--color-qf-shadow)]"
      >
        <h2 className="font-serif text-xl font-semibold">结算本轮</h2>
        <p className="mt-1 text-xs text-qf-muted">结算的是整轮（全部真题和补漏），不是某一批。只想换下一批补漏，在补漏页点「开始第 N 批」。</p>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            ['已做', `${answered}/${total}`, 'text-qf-ink'],
            ['答错', String(wrong), 'text-qf-bad'],
            ['写入排期', `${written.length} 单元`, 'text-qf-ok'],
          ].map(([label, value, tone]) => (
            <div key={label} className="rounded-2xl bg-qf-glass px-2 py-3">
              <div className={cn('text-lg font-semibold tabular-nums', tone)}>{value}</div>
              <div className="text-[11px] text-qf-muted">{label}</div>
            </div>
          ))}
        </div>
        <ul className="mt-4 space-y-1.5 text-[13px] leading-relaxed text-qf-ink-soft">
          {written.length ? (
            <li>
              已写入排期：
              {written.slice(0, 6).map((u) => `${u.title}（${LABEL[manual[u.unit_id] ?? u.synced_rating ?? 0] ?? ''}）`).join('、')}
              {written.length > 6 ? ` 等 ${written.length} 个` : ''}
            </li>
          ) : null}
          {pendingUnits.length ? (
            <li className="text-qf-amber">
              {pendingUnits.length} 个单元做了题但没写入排期
              {auto ? '（题还没做完、也没做错）' : '（自动入排期已关闭）'}，结束后它们的复习时间不变。
            </li>
          ) : null}
          {remediationOpen ? (
            <li className="text-qf-amber">还有 {remediationOpen} 道错题没补完，会连同已出的补漏题一起带到下一轮继续，不会丢。</li>
          ) : null}
          {total - answered > 0 ? <li>没做的 {total - answered} 题不记分，下一轮按当天到期重新出题。</li> : null}
          <li>本轮的作答与错题进「历史」，随时可回看、重练。</li>
        </ul>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">再做一会儿</button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void onConfirm().finally(() => setBusy(false))
            }}
            className="rounded-xl bg-qf-ok px-4 py-2 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-8px_var(--color-qf-ok-shade)] disabled:opacity-60"
          >
            {busy ? '结算中…' : '结算并开下一轮'}
          </button>
        </div>
      </div>
    </div>
  )
}
