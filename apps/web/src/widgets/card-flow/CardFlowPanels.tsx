import { useEffect, useState } from 'react'
import { ChevronDown, Clock, Menu, Trophy } from 'lucide-react'
import { openAppNav } from '@/shared/lib/appNav'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { stripMindMapHtml } from '@/shared/lib/mindmapRichText'
import { cn } from '@/shared/lib/utils'
import type { CardOverview, CardRoundSummary } from './cardFlowApi'
import { useRouteActiveRef } from '@/shared/routing/RouteResidency'

function pu(palaces: number, units: number) {
  return units ? `${palaces} 宫 · ${units} 张` : '0'
}

function clock(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * 刷卡开场页：一个大数字（今天还要刷几张）和一个「开始刷卡」（空格也行）。
 * 其余信息压成一行小字；「昨天的回顾」收成一行，点开才看最常忘的几张。
 */
export function CardFlowGate({ overview, showYesterday, onStart }: { overview: CardOverview | null; showYesterday: boolean; onStart: () => void }) {
  const [yesterdayOpen, setYesterdayOpen] = useState(false)
  const round = overview?.round.counts
  const weak = overview?.yesterday.weak_units.slice(0, 3) ?? []
  const milestones = overview?.milestones?.groups ?? []
  const hasWork = !overview || (round?.remaining ?? 0) > 0 || (round?.waiting ?? 0) > 0
  const remaining = round?.remaining ?? 0

  const routeActiveRef = useRouteActiveRef()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return // 页面在后台常驻时不响应键盘
      if (event.key !== ' ' && event.key !== 'Enter') return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"], button, a')) return
      event.preventDefault()
      onStart()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [routeActiveRef, onStart])

  const facts = round ? [
    round.palaces ? `${round.palaces} 个宫殿` : '',
    round.new ? `${round.new} 张第一次学` : '',
    round.done ? `已评 ${round.done} 张` : '',
    round.waiting ? `${round.waiting} 张重练在等时间` : '',
    round.sprint ? `含新宫冲刺 ${round.sprint} 张` : '',
  ].filter(Boolean) : []

  return (
    <div className="qf-m-banner absolute inset-0 z-30 flex flex-col overflow-y-auto bg-qf-bg px-4 pb-[calc(var(--safe-bottom)+1rem)] pt-[calc(var(--safe-top)+1rem)]">
      {/* 沉浸页在手机上没有底栏：开场页留一个出口。 */}
      <button
        type="button"
        onClick={openAppNav}
        aria-label="切换页面"
        title="切换页面"
        className="qf-press absolute left-3 top-[calc(var(--safe-top)+0.75rem)] grid size-10 place-items-center rounded-full text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink md:hidden"
      >
        <Menu className="size-5" />
      </button>
      <div className="m-auto flex w-full max-w-md flex-col items-center gap-6 text-center">
        <span className="text-xs tabular-nums text-qf-muted">
          {new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date())}
        </span>
        {overview ? (
          <div className="flex flex-col items-center gap-2">
            <span className="font-serif text-[88px] font-semibold leading-none tabular-nums text-qf-amber">{hasWork ? remaining : 0}</span>
            <span className="text-base text-qf-ink-soft">{hasWork ? '张卡今天要刷' : '今天的卡都刷完了'}</span>
            {facts.length ? <span className="text-xs text-qf-muted">{facts.join(' · ')}</span> : null}
          </div>
        ) : (
          <div aria-label="正在读今天的安排" className="flex flex-col items-center gap-3">
            <Skeleton className="h-[88px] w-40 rounded-2xl bg-qf-glass" />
            <Skeleton className="h-4 w-28 bg-qf-glass" />
          </div>
        )}

        <button
          type="button"
          data-testid="card-flow-start"
          onClick={onStart}
          className="qf-press flex h-14 w-full max-w-xs items-center justify-center gap-2 rounded-2xl bg-qf-amber text-base font-semibold text-qf-ink-on-accent shadow-[0_12px_32px_-12px_var(--color-qf-amber)]"
        >
          {hasWork ? '开始刷卡' : '看看这一轮'}
          <kbd className="qf-kbd">空格</kbd>
        </button>

        {milestones.length ? (
          <div className="flex flex-col items-center gap-1.5">
            {milestones.slice(0, 2).map((group) => (
              <div key={group.date} className="flex flex-wrap items-baseline justify-center gap-2 text-xs text-qf-ink-soft">
                <span className="rounded-md bg-qf-amber/15 px-1.5 py-0.5 font-semibold tabular-nums text-qf-amber">
                  {group.days_left === 0 ? '今天' : `${group.days_left} 天后`}
                </span>
                {group.items.map((item) => <span key={item.id}>{stripMindMapHtml(item.title)}</span>)}
              </div>
            ))}
          </div>
        ) : null}

        {showYesterday && overview ? (
          <section aria-label="昨天的回顾" className="w-full">
            <button
              type="button"
              onClick={() => setYesterdayOpen((open) => !open)}
              aria-expanded={yesterdayOpen}
              disabled={!weak.length}
              className="mx-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-qf-muted transition-colors hover:bg-qf-glass-hover hover:text-qf-ink disabled:hover:bg-transparent"
            >
              昨天学了 {pu(overview.yesterday.learned_palace_count, overview.yesterday.learned_units)}
              {overview.yesterday.learned_units === 0 ? '（休息了）' : weak.length ? ` · ${weak.length} 张最常忘` : ''}
              {weak.length ? <ChevronDown className={cn('size-3.5 transition-transform', yesterdayOpen && 'rotate-180')} /> : null}
            </button>
            {yesterdayOpen ? (
              <ul className="qf-m-pop mt-2 flex flex-col divide-y divide-qf-border/60 rounded-2xl border border-qf-border bg-qf-sheet px-4 text-left">
                {weak.map((unit) => (
                  <li key={unit.unit_id} className="flex items-baseline justify-between gap-3 py-2 text-xs">
                    <span className="min-w-0 truncate text-qf-ink-soft">
                      {stripMindMapHtml(unit.name)}
                      <span className="text-qf-muted"> · {stripMindMapHtml(unit.palace_name)}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-qf-bad">忘记 {Math.round(unit.again_ratio * 100)}%</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 一轮刷完：
 * - 还有重练没到点 → 等待页（不算完成，不催结算）；「今天到此为止」写明重练今天不再安排。
 * - 全部做完 → 成就页：奖杯 + 评了多少 + 几个宫殿今日已清；结算在刷题页统一做（错题补漏会结转）。
 */
export function CardFlowFinish({ summary, onWait, onSettle }: { summary: CardRoundSummary | null; onWait: () => void; onSettle: () => void }) {
  const [details, setDetails] = useState(false)
  if (!summary) return null
  const c = summary.counts
  if (c.waiting > 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <Clock className="size-8 text-qf-violet" />
        <div>
          <p className="font-serif text-xl font-semibold text-qf-ink-strong">还有 {c.waiting} 张重练在等时间</p>
          <p className="mt-1 text-sm text-qf-muted">最早 {clock(summary.next_waiting_at)} 回来——到点会自动排回队列，做完才算这一轮完成</p>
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
