import { useEffect, useState } from 'react'
import { Brain, Flame, Sparkles, Timer } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { cn } from '@/shared/lib/utils'
import { getGrowthApi } from '../api/learningEngineApi'
import { scienceCard } from '../model/science'
import type { GrowthReport } from '../model/types'
import { ScienceCardView } from './ScienceCardView'

const RANGES = [7, 30] as const

/** 成长报告（白皮书 4.1）：四种变化——记得更久、版图扩张、老毛病消失、变快变稳。 */
export function GrowthReportView() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(7)
  const [report, setReport] = useState<GrowthReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setError(null)
    getGrowthApi(days)
      .then((data) => { if (alive) setReport(data) })
      .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : '成长报告读取失败') })
    return () => { alive = false }
  }, [days])

  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (!report) return <p className="text-sm text-muted-foreground">正在整理你的变化…</p>
  const t = report.totals
  const timed = report.days.filter((d) => d.avg_seconds != null)
  const firstHalf = average(timed.slice(0, Math.ceil(timed.length / 2)).map((d) => d.avg_seconds as number))
  const secondHalf = average(timed.slice(Math.ceil(timed.length / 2)).map((d) => d.avg_seconds as number))
  const guessRate = t.answers ? report.days.reduce((sum, d) => sum + d.guess, 0) / t.answers : 0
  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="时间范围" className="flex gap-1 self-start rounded-lg bg-muted p-0.5 text-sm">
        {RANGES.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={days === value}
            onClick={() => setDays(value)}
            className={cn('rounded-md px-3 py-1 font-medium', days === value ? 'bg-background shadow-sm' : 'text-muted-foreground')}
          >
            近 {value} 天
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<Brain />} label="记得越来越久" value={`${report.stable_points}`} unit="个点能记 30 天+" />
        <Stat icon={<Sparkles />} label="版图在扩张" value={`${report.learned_points}`} unit={`/ ${report.total_points} 个点学过`} />
        <Stat icon={<Flame />} label="老毛病在消失" value={`${report.cured.length}`} unit="个错因治好了" />
        <Stat
          icon={<Timer />}
          label="变快变稳"
          value={secondHalf != null ? `${secondHalf.toFixed(0)} 秒` : '—'}
          unit={firstHalf != null && secondHalf != null ? `前半段 ${firstHalf.toFixed(0)} 秒 · 蒙的 ${Math.round(guessRate * 100)}%` : '每题平均用时'}
        />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">每天做了什么</CardTitle></CardHeader>
        <CardContent>
          <DayBars report={report} />
          <p className="mt-3 text-xs text-muted-foreground">
            共答 {t.answers} 题，答对 {t.correct}；引擎事先预计你会答对 {t.expected} 题。
            两个数越接近，说明它越懂你——这就是“校准”。涟漪顺带巩固 {t.ripple} 次，新学 {t.new} 个点。
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">掌握深度</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {report.depth.filter((d) => d.level > 0).map((d) => (
              <DepthRow key={d.level} label={d.label} count={d.count} total={Math.max(1, report.learned_points)} level={d.level} />
            ))}
            <p className="pt-1 text-xs text-muted-foreground">认得 → 会辨（能和相近点分开）→ 会用（综合题）→ 能迁移（隔天在新材料上也对）。</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">错因</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {report.cured.length ? (
              <div>
                <p className="mb-1 text-xs font-medium text-success">治好了</p>
                <ul className="space-y-1">{report.cured.map((c) => <li key={`${c.name}-${c.error_type}`}>「{c.name}」· {c.label}</li>)}</ul>
              </div>
            ) : null}
            {report.watch.length ? (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">还在盯着</p>
                <ul className="space-y-1">
                  {report.watch.map((w) => (
                    <li key={`${w.name}-${w.error_type}`} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate">「{w.name}」· {w.label}</span>
                      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-destructive/70" style={{ width: `${Math.min(100, w.weight * 33)}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!report.cured.length && !report.watch.length ? <p className="text-muted-foreground">还没攒够数据。做错的题会被归类成“搞混 / 张冠李戴 / 限定词陷阱…”，反复踩的会被盯住，连续避开就算治好。</p> : null}
          </CardContent>
        </Card>
      </div>

      {report.coach?.length ? (
        <Card>
          <CardContent className="flex flex-col gap-3 p-4">
            <h3 className="text-sm font-semibold">教练点评</h3>
            <ul className="flex flex-col gap-2.5">
              {report.coach.map((note) => (
                <li key={note.kind} className="text-sm leading-relaxed">
                  <details className="group">
                    <summary className="cursor-pointer list-none marker:hidden">
                      {note.text}
                      <span className="ml-1.5 text-xs text-muted-foreground group-open:hidden">依据 ›</span>
                    </summary>
                    <p className="mt-1 text-xs text-muted-foreground">{note.basis}</p>
                  </details>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {['metacognition', 'spacing'].map((id) => {
          const card = scienceCard(id)
          return card ? <ScienceCardView key={id} card={card} variant="page" /> : null
        })}
      </div>
    </div>
  )
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

function Stat({ icon, label, value, unit }: { icon: React.ReactNode; label: string; value: string; unit: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1 p-4">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">{icon}{label}</span>
        <span className="text-2xl font-semibold tabular-nums">{value}</span>
        <span className="truncate text-xs text-muted-foreground" title={unit}>{unit}</span>
      </CardContent>
    </Card>
  )
}

function DayBars({ report }: { report: GrowthReport }) {
  const max = Math.max(1, ...report.days.map((d) => d.answers))
  const dense = report.days.length > 10
  return (
    <div className="flex h-36 items-end gap-1" role="img" aria-label="每天作答量、答对数与引擎预计">
      {report.days.map((d) => {
        const h = (d.answers / max) * 100
        const ok = d.answers ? (d.correct / d.answers) * h : 0
        const expected = d.answers ? (d.expected / d.answers) * h : 0
        return (
          <div key={d.day} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.day}：答 ${d.answers}，对 ${d.correct}，预计对 ${d.expected}，涟漪 ${d.ripple}`}>
            <div className="relative w-full max-w-7 rounded-t-md bg-muted" style={{ height: `${h}%` }}>
              <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-primary/70" style={{ height: `${h ? (ok / h) * 100 : 0}%` }} />
              {d.answers ? <div className="absolute inset-x-0 h-0.5 bg-foreground/70" style={{ bottom: `${h ? (expected / h) * 100 : 0}%` }} /> : null}
            </div>
            <span className={cn('text-[10px] tabular-nums text-muted-foreground', dense && 'hidden sm:block')}>{d.day.slice(5)}</span>
          </div>
        )
      })}
    </div>
  )
}

function DepthRow({ label, count, total, level }: { label: string; count: number; total: number; level: number }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${(count / total) * 100}%`, opacity: 0.4 + level * 0.15 }} />
      </span>
      <span className="w-12 shrink-0 text-right tabular-nums">{count}</span>
    </div>
  )
}
