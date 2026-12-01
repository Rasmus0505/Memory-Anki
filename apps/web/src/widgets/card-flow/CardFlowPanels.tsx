import { useState } from 'react'
import { ChevronDown, Clock, LoaderCircle, Trophy } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { CardOverview, CardRoundSummary } from './cardFlowApi'

function pu(palaces: number, units: number) {
  return units ? `${palaces} 宫 · ${units} 张` : '0'
}

function clock(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function Big({ label, value, tone }: { label: string; value: string; tone?: 'amber' | 'ok' | 'sky' }) {
  return (
    <div className="flex flex-col gap-1 px-5 py-4">
      <span className="text-[11px] text-qf-muted">{label}</span>
      <span
        className={cn(
          'font-serif text-3xl font-semibold tabular-nums',
          tone === 'amber' ? 'text-qf-amber' : tone === 'ok' ? 'text-qf-ok' : tone === 'sky' ? 'text-qf-sky' : 'text-qf-ink-strong',
        )}
      >
        {value}
      </span>
    </div>
  )
}

/**
 * 开始概览：每次进来先看到——本轮几宫几张、其中第一次学几张；今天总共到期多少。
 * 每天第一次打开再加「昨天的回顾」（学了多少、哪几张最常忘）。
 */
export function CardFlowGate({
  overview,
  showYesterday,
  onStart,
}: {
  overview: CardOverview | null
  showYesterday: boolean
  onStart: () => void
}) {
  const round = overview?.round.counts
  const weak = overview?.yesterday.weak_units.slice(0, 3) ?? []
  const milestones = overview?.milestones?.groups ?? []
  const hasWork = !overview || (round?.remaining ?? 0) > 0 || (round?.waiting ?? 0) > 0
  return (
    <div className="absolute inset-0 z-30 flex flex-col overflow-y-auto bg-qf-bg/95 px-3 pb-[calc(var(--safe-bottom)+1rem)] pt-[calc(var(--safe-top)+3rem)] backdrop-blur-sm">
      <div className="m-auto flex w-full max-w-2xl flex-col gap-3">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="font-serif text-2xl font-semibold text-qf-ink-strong">今天的刷卡</h2>
          <span className="text-xs tabular-nums text-qf-muted">
            {new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date())}
          </span>
        </div>

        {showYesterday && overview ? (
          <section className="rounded-[22px] border border-qf-border bg-qf-sheet px-5 py-4" aria-label="昨天的回顾">
            <p className="text-xs font-semibold text-qf-muted">昨天的回顾</p>
            <p className="mt-1 text-sm text-qf-ink">
              学了 <b className="tabular-nums text-qf-ink-strong">{pu(overview.yesterday.learned_palace_count, overview.yesterday.learned_units)}</b>
              {overview.yesterday.learned_units === 0 ? '（昨天休息了）' : ''}
            </p>
            {weak.length ? (
              <ul className="mt-2 flex flex-col divide-y divide-qf-border/60">
                {weak.map((unit) => (
                  <li key={unit.unit_id} className="flex items-baseline justify-between gap-3 py-1.5 text-xs">
                    <span className="min-w-0 truncate text-qf-ink-soft">
                      {unit.name}
                      <span className="text-qf-muted"> · {unit.palace_name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-qf-bad">忘记 {Math.round(unit.again_ratio * 100)}%</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        <section className="overflow-hidden rounded-[22px] border border-qf-border bg-qf-sheet" aria-label="开始概览">
          {overview ? (
            <>
              <div className="grid grid-cols-2 divide-x divide-qf-border/60 border-b border-qf-border/60">
                <Big label="本轮要刷" value={pu(round?.palaces ?? 0, round?.units ?? 0)} tone="amber" />
                <Big label="其中第一次学" value={String(round?.new ?? 0)} tone="ok" />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 px-5 py-3 text-xs text-qf-muted">
                <span>已评 {round?.done ?? 0} 张，还剩 {round?.remaining ?? 0} 张</span>
                {round?.waiting ? <span className="text-qf-violet">{round.waiting} 张重练在等时间</span> : null}
                {round?.sprint ? <span className="text-qf-ok">含新宫冲刺 {round.sprint} 张（自动加入）</span> : null}
                <span>今天总共到期 {overview.today.due_count} 张 · 新学 {overview.today.new_unit_count} 张</span>
              </div>
              {milestones.length ? (
                <div className="flex flex-col gap-1.5 border-t border-qf-border/60 px-5 py-3">
                  {milestones.slice(0, 2).map((group) => (
                    <div key={group.date} className="flex flex-wrap items-baseline gap-2 text-xs text-qf-ink-soft">
                      <span className="rounded-md bg-qf-amber/15 px-1.5 py-0.5 font-semibold tabular-nums text-qf-amber">
                        {group.days_left === 0 ? '今天' : `${group.days_left} 天后`}
                      </span>
                      {group.items.map((item) => <span key={item.id}>{item.title}</span>)}
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-qf-muted">
              <LoaderCircle className="size-4 animate-spin" /> 正在读今天的安排…
            </div>
          )}
          <div className="border-t border-qf-border/60 p-3">
            <button
              type="button"
              data-testid="card-flow-start"
              onClick={onStart}
              className="h-11 w-full rounded-2xl bg-qf-amber text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_24px_-10px_var(--color-qf-amber)] transition hover:brightness-110"
            >
              {hasWork ? '开始刷卡' : '看看这一轮'}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

/**
 * 一轮刷完：
 * - 还有重练没到点 → 等待页（不算完成，不催结算）；「今天到此为止」写明重练今天不再安排。
 * - 全部做完 → 成就页：奖杯 + 评了多少 + 几个宫殿今日已清；结算在刷题页统一做（错题补漏会结转）。
 */
export function CardFlowFinish({
  summary,
  onWait,
  onSettle,
}: {
  summary: CardRoundSummary | null
  onWait: () => void
  onSettle: () => void
}) {
  const [details, setDetails] = useState(false)
  if (!summary) return null
  const c = summary.counts
  if (c.waiting > 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <Clock className="size-8 text-qf-violet" />
        <div>
          <p className="font-serif text-xl font-semibold text-qf-ink-strong">还有 {c.waiting} 张重练在等时间</p>
          <p className="mt-1 text-sm text-qf-muted">
            最早 {clock(summary.next_waiting_at)} 回来——到点会自动排回队列，做完才算这一轮完成
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={onWait} className="rounded-2xl bg-qf-violet px-5 py-2.5 text-sm font-semibold text-qf-ink-on-accent">
            回去等它们
          </button>
          <button type="button" onClick={onSettle} className="rounded-2xl border border-qf-border px-5 py-2.5 text-sm text-qf-ink-soft hover:bg-qf-glass-hover">
            今天到此为止
          </button>
        </div>
        <p className="max-w-sm text-[11px] text-qf-muted">选「今天到此为止」：这 {c.waiting} 张重练今天不再安排，按排期明天再见。</p>
      </div>
    )
  }
  const ring = c.units ? Math.round((c.done / c.units) * 100) : 100
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-6 py-6 text-center">
      <div
        className="relative flex size-32 items-center justify-center rounded-full"
        style={{ background: `conic-gradient(var(--color-qf-ok) ${ring * 3.6}deg, color-mix(in oklab, var(--color-qf-ok) 15%, transparent) 0deg)` }}
      >
        <div className="flex size-[104px] flex-col items-center justify-center rounded-full bg-qf-sheet">
          <Trophy className="size-7 text-qf-amber" />
          <span className="mt-1 font-serif text-2xl font-semibold tabular-nums text-qf-ink-strong">{c.done}</span>
          <span className="text-[10px] text-qf-muted">张评完</span>
        </div>
      </div>
      <div>
        <p className="font-serif text-xl font-semibold text-qf-ink-strong">这一轮刷完了</p>
        <p className="mt-1 text-sm text-qf-ok">{c.cleared_palaces} 个宫殿今日已清</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2 text-xs">
        <span className="rounded-full bg-qf-ok/15 px-3 py-1 text-qf-ok">记住 {c.passed}</span>
        {c.new ? <span className="rounded-full bg-qf-sky/15 px-3 py-1 text-qf-sky">新学 {c.new}</span> : null}
        {c.forgot ? <span className="rounded-full bg-qf-bad/15 px-3 py-1 text-qf-bad">重练过 {c.forgot}</span> : null}
      </div>
      <button type="button" onClick={onSettle} className="rounded-2xl bg-qf-amber px-6 py-2.5 text-sm font-semibold text-qf-ink-on-accent">
        结算本轮
      </button>
      <p className="max-w-sm text-[11px] text-qf-muted">结算在刷题页完成：刷题进度一起落定，没补完的错题会带进下一轮。</p>
      <button type="button" onClick={() => setDetails((v) => !v)} className="flex items-center gap-1 text-xs text-qf-muted">
        按学科看 <ChevronDown className={cn('size-3.5 transition', details && 'rotate-180')} />
      </button>
      {details ? (
        <ul className="w-full max-w-sm divide-y divide-qf-border/60 text-left text-xs">
          {summary.by_subject.map((s) => (
            <li key={s.name} className="flex justify-between py-1.5">
              <span className="text-qf-ink-soft">{s.name}</span>
              <span className="tabular-nums text-qf-muted">{s.done} / {s.total}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
