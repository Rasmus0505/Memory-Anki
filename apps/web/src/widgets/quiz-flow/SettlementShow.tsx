import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { settlementGrade, type SettlementSummary } from '@/modules/quiz-flow/public'
import { soundComboMilestone, soundCorrect } from '@/modules/quiz/public'
import { RollingNumber } from '@/shared/components/ui/rolling-number'
import { prefersReducedMotion } from '@/shared/lib/prefersReducedMotion'
import { cn } from '@/shared/lib/utils'
import './settlementShow.css'

const RATING_LABEL: Record<number, string> = { 1: '忘记', 2: '困难', 3: '记得', 4: '轻松' }
const RATING_TONE: Record<number, string> = { 1: 'text-qf-bad', 2: 'text-qf-amber', 3: 'text-qf-ok', 4: 'text-qf-sky' }
const CONFETTI = ['var(--color-qf-amber)', 'var(--color-qf-ok)', 'var(--color-qf-sky)', 'var(--color-qf-violet)', 'var(--color-qf-rose)']
const RING = 2 * Math.PI * 54
const STAMP_MS = 1250

/**
 * 结算页（整轮 / 某个范围共用）。节奏：卡片升起 + 彩纸炸开 → 圆环走到正确率 →
 * 评语「盖章」配一声 → 数字和写进排期的单元依次落下。系统减弱动效时直接给结果。
 */
export function SettlementShow({
  kind,
  summary,
  onClose,
  onUndo,
}: {
  kind: 'range' | 'round'
  summary: SettlementSummary
  onClose: () => void
  /** 点错了：撤销这次结算（只有范围结算提供） */
  onUndo?: () => void
}) {
  const accuracy = summary.answered ? summary.correct / summary.answered : 0
  const grade = settlementGrade(summary)
  const [armed, setArmed] = useState(false)
  const perfect = summary.answered > 0 && summary.correct === summary.answered

  const confetti = useMemo(() => Array.from({ length: perfect ? 42 : 28 }, (_, i) => {
    const angle = (i / (perfect ? 42 : 28)) * Math.PI * 2 + (i % 3) * 0.35
    const reach = 150 + ((i * 37) % 120)
    return {
      '--qf-dx': `${Math.cos(angle) * reach}px`,
      '--qf-dy': `${Math.sin(angle) * reach * 0.75 + 60}px`,
      '--qf-r': `${((i * 83) % 540) - 270}deg`,
      '--qf-c': CONFETTI[i % CONFETTI.length],
      '--qf-w': `${5 + (i % 3) * 2}px`,
      '--qf-h': `${8 + (i % 4) * 3}px`,
      '--qf-delay': `${(i % 6) * 30}ms`,
    } as CSSProperties
  }), [perfect])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setArmed(true))
    const reduced = prefersReducedMotion()
    soundCorrect('real', 1)
    const stamp = window.setTimeout(() => soundComboMilestone('real', perfect ? 3 : grade.tone === 'ok' ? 2 : 1), reduced ? 0 : STAMP_MS)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') onClose()
      else if (onUndo && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        onUndo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(stamp)
      window.removeEventListener('keydown', onKey)
    }
  }, [grade.tone, onClose, onUndo, perfect])

  const stats: [string, string, string][] = [
    ['做了', `${summary.answered}`, summary.questions > summary.answered ? `/${summary.questions} 题` : '题'],
    ['答对', `${summary.correct}`, '题'],
    ['错题已补', `${summary.wrong_cleared}`, `/${summary.wrong}`],
    ['写入排期', `${summary.rated.length}`, '单元'],
  ]
  const chips = summary.rated.slice(0, 10)
  const gradeTone = grade.tone === 'ok' ? 'text-qf-ok border-qf-ok/60' : grade.tone === 'amber' ? 'text-qf-amber border-qf-amber/60' : 'text-qf-bad border-qf-bad/60'
  const ringTone = grade.tone === 'ok' ? 'var(--color-qf-ok)' : grade.tone === 'amber' ? 'var(--color-qf-amber)' : 'var(--color-qf-bad)'

  return (
    <div className="qf-settle-backdrop qf-phone-layer fixed inset-0 z-[130] flex items-center justify-center overflow-hidden bg-qf-scrim p-4" role="presentation" onClick={onClose}>
      {confetti.map((style, i) => <span key={i} className="qf-confetti" style={style} />)}
      <div
        role="dialog"
        aria-label="结算完成"
        onClick={(event) => event.stopPropagation()}
        className="qf-settle-card relative w-full max-w-[440px] overflow-hidden rounded-[28px] border border-qf-border-strong bg-qf-sheet px-6 pb-6 pt-7 text-center text-qf-ink shadow-[0_40px_100px_-30px_var(--color-qf-shadow)]"
      >
        <div aria-hidden="true" className="qf-settle-glow pointer-events-none absolute left-1/2 top-4 size-64 -translate-x-1/2" />
        <p className="relative text-xs tracking-[0.2em] text-qf-muted">{kind === 'round' ? '本轮结算' : `${summary.scope_kind ?? '范围'}结算`}</p>
        <h2 className="relative mx-auto mt-1 max-w-[90%] truncate font-serif text-lg font-semibold" title={summary.title}>
          {kind === 'round' ? '这一轮收工了' : `「${summary.title}」收工`}
        </h2>

        <div className="relative mx-auto mt-4 size-[148px]">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
            <circle cx="60" cy="60" r="54" fill="none" stroke="var(--color-qf-glass-hover)" strokeWidth="8" />
            <circle
              cx="60" cy="60" r="54" fill="none" stroke={ringTone} strokeWidth="8" strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={armed ? RING * (1 - accuracy) : RING}
              className="qf-settle-ring"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-serif text-4xl font-semibold tabular-nums">
              {summary.answered ? <RollingNumber value={`${Math.round(accuracy * 100)}`} /> : '—'}
              {summary.answered ? <span className="text-lg text-qf-muted">%</span> : null}
            </span>
            <span className="text-[11px] text-qf-muted">正确率</span>
          </div>
          <span
            className={cn('qf-settle-stamp absolute -right-14 -top-1 rounded-xl border-2 px-2.5 py-1 font-serif text-base font-bold tracking-wider', gradeTone)}
            style={{ '--qf-stamp-delay': `${STAMP_MS}ms` } as CSSProperties}
          >
            {grade.label}
          </span>
        </div>

        <div className="relative mt-5 grid grid-cols-4 gap-1.5">
          {stats.map(([label, value, unit], i) => (
            <div key={label} className="qf-settle-up rounded-2xl bg-qf-glass px-1 py-2.5" style={{ '--qf-delay': `${STAMP_MS + 150 + i * 90}ms` } as CSSProperties}>
              <div className="text-lg font-semibold tabular-nums">
                <RollingNumber value={value} />
                <span className="text-[11px] font-normal text-qf-faint">{unit}</span>
              </div>
              <div className="text-[11px] text-qf-muted">{label}</div>
            </div>
          ))}
        </div>

        {chips.length ? (
          <div className="relative mt-4 flex flex-wrap justify-center gap-1.5">
            {chips.map((line, i) => (
              <span
                key={line.unit_id}
                className="qf-settle-pop flex max-w-[11rem] items-center gap-1 rounded-full bg-qf-glass px-2.5 py-1 text-[12px]"
                style={{ '--qf-delay': `${STAMP_MS + 600 + i * 70}ms` } as CSSProperties}
              >
                <span className="truncate text-qf-ink-soft">{line.title}</span>
                <span className={cn('shrink-0 font-semibold', RATING_TONE[line.rating ?? 0])}>{RATING_LABEL[line.rating ?? 0]}</span>
              </span>
            ))}
            {summary.rated.length > chips.length ? <span className="px-1 py-1 text-[12px] text-qf-faint">等 {summary.rated.length} 个</span> : null}
          </div>
        ) : null}

        <p className="qf-settle-up relative mt-4 text-[12px] text-qf-muted" style={{ '--qf-delay': `${STAMP_MS + 500}ms` } as CSSProperties}>
          {kind === 'round'
            ? '作答和错题已存进「历史」，新一轮按今天到期的单元出题。'
            : summary.wrong > summary.wrong_cleared
              ? '没补完的错题还在补漏页等你。'
              : '这一块本轮不再出题，去啃下一块吧。'}
        </p>

        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="qf-settle-up relative mt-5 w-full rounded-2xl bg-qf-amber py-3 text-sm font-semibold text-qf-ink-on-accent shadow-[0_10px_24px_-10px_var(--color-qf-cta-shade)] transition hover:-translate-y-px"
          style={{ '--qf-delay': `${STAMP_MS + 700}ms` } as CSSProperties}
        >
          {kind === 'round' ? '开始新一轮' : '继续做题'}
        </button>
        {onUndo ? (
          <button
            type="button"
            onClick={onUndo}
            title="Ctrl+Z"
            className="qf-settle-up relative mt-2 w-full rounded-xl py-2 text-[13px] text-qf-muted transition hover:bg-qf-glass-hover hover:text-qf-ink-soft"
            style={{ '--qf-delay': `${STAMP_MS + 800}ms` } as CSSProperties}
          >
            点错了，撤销结算
          </button>
        ) : null}
      </div>
    </div>
  )
}
