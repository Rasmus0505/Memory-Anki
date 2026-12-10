import { useCallback, useEffect, useState } from 'react'
import { Check, Cpu, FlaskConical, Network, RotateCcw, Wand2, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Switch } from '@/shared/components/ui/switch'
import { getAiSettingsApi } from '@/modules/settings/public'
import type { AiRouteOption } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import {
  cancelEngineJobApi,
  createEngineJobApi,
  getEngineHealthApi,
  getEngineSettingsApi,
  listEngineJobsApi,
  listPalaceStructureApi,
  putEngineSettingsApi,
  retryEngineJobApi,
  runReplayApi,
} from '../api/learningEngineApi'
import type { EngineHealth, EngineJob, EngineJobKind, EngineRoute, EngineSettings, PalaceStructure, ReplayReport } from '../model/types'
import { ScienceLibrary } from './ScienceLibrary'

const GATE_TEXT: Record<string, { title: string; plain: (r: ReplayReport) => string }> = {
  log_loss: {
    title: '预测更准',
    plain: (r) => `预测误差比现行规则低 ${pct(r.gates.log_loss.value as number)}（要求 ≥ 5%）`,
  },
  calibration: {
    title: '说多少就是多少',
    plain: (r) => `它说“70% 会对”的题，实际偏差 ${pct(r.gates.calibration.value as number)}（要求 ≤ 5%）`,
  },
  skip: {
    title: '敢跳过且跳得对',
    plain: (r) => {
      const v = r.gates.skip.value as { share: number; accuracy: number | null }
      return `它认为不必再出的题占 ${pct(v.share)}，这些题你实际答对 ${v.accuracy == null ? '—' : pct(v.accuracy)}（要求占比 ≥ 15%、答对 ≥ 93%）`
    },
  },
  capture: {
    title: '不漏掉会错的题',
    plain: (r) => `你答错的题里，它当时会安排的比例 ${pct(r.gates.capture.value as number)}，现行规则 ${pct(r.gates.capture.need as number)}`,
  },
}

function pct(value: number | null | undefined) {
  return value == null ? '—' : `${(value * 100).toFixed(1)}%`
}

const JOB_STATUS: Record<EngineJob['status'], string> = {
  queued: '排队中',
  running: '进行中',
  succeeded: '完成',
  failed: '失败',
  cancelled: '已取消',
}

/** 引擎页：它现在在做什么、凭什么能接管、结构建得怎样、AI 花了多少。 */
export function EngineHealthView() {
  const [health, setHealth] = useState<EngineHealth | null>(null)
  const [settings, setSettings] = useState<EngineSettings | null>(null)
  const [palaces, setPalaces] = useState<PalaceStructure[]>([])
  const [jobs, setJobs] = useState<EngineJob[]>([])
  const [replaying, setReplaying] = useState(false)
  const [routes, setRoutes] = useState<AiRouteOption[]>([])

  const reload = useCallback(async () => {
    const [h, s, p, j] = await Promise.all([getEngineHealthApi(), getEngineSettingsApi(), listPalaceStructureApi(), listEngineJobsApi()])
    setHealth(h)
    setSettings(s.settings)
    setPalaces(p.items)
    setJobs(j.jobs)
  }, [])

  useEffect(() => {
    void reload().catch((error: unknown) => toast.error(error instanceof Error ? error.message : '引擎状态读取失败'))
    void getAiSettingsApi().then((ai) => setRoutes(ai.routes ?? [])).catch(() => undefined)
  }, [reload])

  // 有任务在跑时每 4 秒刷新一次任务列表
  const busy = jobs.some((job) => job.status === 'queued' || job.status === 'running')
  useEffect(() => {
    if (!busy) return
    const timer = window.setInterval(() => {
      void listEngineJobsApi().then((data) => setJobs(data.jobs)).catch(() => undefined)
    }, 4000)
    return () => window.clearInterval(timer)
  }, [busy])

  const save = async (patch: Partial<EngineSettings>) => {
    try {
      const result = await putEngineSettingsApi(patch)
      setSettings(result.settings)
      if (patch.mode) toast.success(patch.mode === 'adaptive' ? '引擎已接管出题顺序' : '引擎退回后台旁听')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存失败')
    }
  }

  const replay = async (refit: boolean) => {
    setReplaying(true)
    try {
      await runReplayApi(refit)
      await reload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '回放失败')
    } finally {
      setReplaying(false)
    }
  }

  const startJob = async (kind: EngineJobKind, palace: PalaceStructure) => {
    try {
      const job = await createEngineJobApi(kind, palace.palace_id)
      setJobs((current) => [job, ...current])
      toast.success(`已开始：${palace.title} · ${job.kind_label}`, { description: '在服务器上跑，关掉页面也不会中断' })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '任务没能开始')
    }
  }

  if (!health || !settings) return <p className="text-sm text-muted-foreground">正在读取引擎状态…</p>
  const report = health.replay
  const adaptive = settings.mode === 'adaptive'
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Cpu className="size-4 text-muted-foreground" />谁在决定出什么题</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{adaptive ? '学习引擎在排题' : '引擎在后台旁听'}</p>
              <p className="mt-0.5 text-muted-foreground">
                {adaptive
                  ? '每道题都按“现在做它能学到多少”挑出来，题卡上的小标签会说明理由。'
                  : `它已经跟着你看了 ${health.answers} 次作答，但出题顺序仍按原来的规则。历史回放四项全部达标后，才能让它接管。`}
              </p>
            </div>
            <Switch
              checked={adaptive}
              disabled={!adaptive && !health.can_take_over}
              onCheckedChange={(checked) => void save({ mode: checked ? 'adaptive' : 'shadow' })}
              aria-label="让学习引擎接管出题"
            />
          </div>
          <label className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-muted-foreground">状态明显下滑时，教练在刷题中提醒一次</span>
            <Switch checked={settings.coach_intervention} onCheckedChange={(checked) => void save({ coach_intervention: checked })} aria-label="教练提醒" />
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><FlaskConical className="size-4 text-muted-foreground" />历史回放：用你过去的每一次作答考它</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {report ? (
            <>
              <ul className="space-y-2">
                {(Object.keys(GATE_TEXT) as (keyof ReplayReport['gates'])[]).map((key) => (
                  <li key={key} className="flex items-start gap-2">
                    {report.gates[key].ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <X className="mt-0.5 size-4 shrink-0 text-destructive" />}
                    <span><span className="font-medium">{GATE_TEXT[key].title}</span><span className="text-muted-foreground"> · {GATE_TEXT[key].plain(report)}</span></span>
                  </li>
                ))}
              </ul>
              <CalibrationChart bins={report.calibration} />
              <p className="text-xs text-muted-foreground">回放了 {report.attempts} 次作答 · {new Date(report.ran_at).toLocaleString()} · 每次都只用“当时之前”的数据预测，不偷看未来。</p>
            </>
          ) : (
            <p className="text-muted-foreground">还没回放过。回放会把你全部的历史作答按时间重放一遍，比较新引擎和现行规则谁预测得更准。</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" loading={replaying} onClick={() => void replay(false)}><RotateCcw />回放</Button>
            <Button size="sm" variant="ghost" disabled={replaying} onClick={() => void replay(true)} title="先在前一半作答上调参数，再回放全部（约 20 秒）">重新拟合后回放</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Network className="size-4 text-muted-foreground" />知识点与关系</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            {health.graph.points} 个知识点（{health.graph.tree_edges} 条来自导图层级），{health.graph.edges} 条前置 / 易混 / 因果关系；
            {health.questions.covered} / {health.questions.total} 道题已挂上知识点
            {health.questions.flagged ? `，${health.questions.flagged} 道被你标错已停用` : ''}。
            起步时按导图节点自动划分；点「AI 精划」会让 AI 按考点重新划分、挖出前置 / 易混关系、给每道题标考点和错因（自动体检后才入库）。
          </p>
          <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
            {palaces.map((palace) => (
              <li key={palace.palace_id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{palace.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {palace.points} 点{palace.ai_points ? '（AI）' : ''} · {palace.edges} 关系 · {palace.questions} 题{palace.ai_tagged ? ` · ${palace.ai_tagged} 题已精标` : ''}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => void startJob('points', palace)} title="划知识点 → 挖关系 → 标考点与错因"><Wand2 />AI 精划</Button>
                <Button size="sm" variant="ghost" onClick={() => void startJob('generate', palace)} title="给薄弱点 / 常犯错的点出新题，质检不过的自动进回收站">补题</Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">AI 用量</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            今天 {health.usage_today.calls} 次调用，约 {health.usage_today.tokens.toLocaleString()} tokens
            {health.usage_today.spent_yuan != null ? `，约 ¥${health.usage_today.spent_yuan}` : ''}。
          </p>
          {routes.length > 1 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <RouteField label="划点 / 连关系 / 补题（要聪明）" routes={routes} value={settings.route_strong} onSave={(route) => void save({ route_strong: route })} />
              <RouteField label="标注 / 质检（要便宜）" routes={routes} value={settings.route_cheap} onSave={(route) => void save({ route_cheap: route })} />
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberField label="每日上限（元）" value={settings.daily_budget_yuan} onSave={(value) => void save({ daily_budget_yuan: value })} />
            <NumberField label="单价（元 / 百万 tokens）" value={settings.price_per_mtok} onSave={(value) => void save({ price_per_mtok: value })} />
          </div>
          {jobs.length ? (
            <ul className="divide-y rounded-lg border">
              {jobs.slice(0, 12).map((job) => (
                <li key={job.job_id} className="flex items-center gap-3 px-3 py-2">
                  <span className={cn('w-12 shrink-0 text-xs font-medium', job.status === 'failed' ? 'text-destructive' : job.status === 'succeeded' ? 'text-success' : 'text-muted-foreground')}>{JOB_STATUS[job.status]}</span>
                  <span className="min-w-0 flex-1 truncate" title={job.error ?? undefined}>
                    {palaces.find((p) => p.palace_id === job.scope.palace_id)?.title ?? '宫殿'} · {job.kind_label}
                    {job.error ? <span className="text-destructive"> · {job.error}</span> : <JobResult job={job} />}
                  </span>
                  {job.status === 'failed' ? <Button size="sm" variant="ghost" onClick={() => void retryEngineJobApi(job.job_id).then(() => reload())}>重试</Button> : null}
                  {job.status === 'queued' || job.status === 'running' ? <Button size="sm" variant="ghost" onClick={() => void cancelEngineJobApi(job.job_id).then(() => reload())}>取消</Button> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <ScienceLibrary enabled={settings.science_cards} onToggle={(on) => void save({ science_cards: on })} />
    </div>
  )
}

function JobResult({ job }: { job: EngineJob }) {
  if (job.status !== 'succeeded') return null
  const r = job.result as Record<string, number | undefined>
  const parts = [
    r.points != null ? `${r.points} 个点` : null,
    r.edges != null ? `${r.edges} 条关系` : null,
    r.dropped ? `体检拦下 ${r.dropped} 条` : null,
    r.tagged != null ? `标了 ${r.tagged} 题` : null,
    r.created != null ? `出了 ${r.created} 题` : null,
    r.passed != null ? `质检通过 ${r.passed}` : null,
    r.failed ? `${r.failed} 题不合格已进回收站` : null,
  ].filter(Boolean)
  return parts.length ? <span className="text-muted-foreground"> · {parts.join('，')}</span> : null
}

function routeKey(route: EngineRoute | null) {
  return route ? `${route.provider_id}|${route.key_id}|${route.model}` : ''
}

/** 选模型线路：空 = 跟随「AI」设置里的默认线路。 */
function RouteField({ label, routes, value, onSave }: { label: string; routes: AiRouteOption[]; value: EngineRoute | null; onSave: (route: EngineRoute | null) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <select
        className="h-9 rounded-md border bg-background px-2 text-sm"
        value={routeKey(value)}
        onChange={(event) => {
          const picked = routes.find((r) => routeKey(r) === event.target.value)
          onSave(picked ? { provider_id: picked.provider_id, key_id: picked.key_id, model: picked.model } : null)
        }}
      >
        <option value="">跟随默认线路</option>
        {routes.map((r) => (
          <option key={routeKey(r)} value={routeKey(r)}>
            {r.provider_name}{r.key_name ? ` · ${r.key_name}` : ''} · {r.model}
          </option>
        ))}
      </select>
    </label>
  )
}

function NumberField({ label, value, onSave }: { label: string; value: number | null; onSave: (value: number | null) => void }) {
  const [draft, setDraft] = useState(value == null ? '' : String(value))
  useEffect(() => setDraft(value == null ? '' : String(value)), [value])
  const commit = () => {
    const trimmed = draft.trim()
    const next = trimmed === '' ? null : Number(trimmed)
    if (next != null && (!Number.isFinite(next) || next < 0)) {
      setDraft(value == null ? '' : String(value))
      return
    }
    if (next !== value) onSave(next)
  }
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-muted-foreground">{label}</span>
      <Input inputMode="decimal" value={draft} placeholder="不限" onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') commit() }} />
    </label>
  )
}

/** 校准图：横轴“引擎说会对的概率”，竖条是实际答对率；越贴着对角线越诚实。 */
function CalibrationChart({ bins }: { bins: ReplayReport['calibration'] }) {
  const shown = bins.filter((bin) => bin.n >= 5)
  if (!shown.length) return null
  return (
    <div className="flex items-end gap-1.5" role="img" aria-label="校准：引擎预测 vs 实际答对率">
      {shown.map((bin) => (
        <div key={bin.from} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`预计 ${pct(bin.predicted)}，实际 ${pct(bin.actual)}（${bin.n} 题）`}>
          <div className="relative h-20 w-full max-w-8 rounded bg-muted">
            <div className="absolute inset-x-0 bottom-0 rounded bg-primary/60" style={{ height: `${bin.actual * 100}%` }} />
            <div className="absolute inset-x-0 h-0.5 bg-foreground" style={{ bottom: `${bin.predicted * 100}%` }} />
          </div>
          <span className="text-[10px] tabular-nums text-muted-foreground">{Math.round(bin.from * 100)}%</span>
        </div>
      ))}
    </div>
  )
}
