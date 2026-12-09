import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, LoaderCircle, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { clearAiCallLogsApi, getAiCallLogsApi } from '@/modules/settings/domain/preferences-entity/api'
import type { AiCallLogResponse, AiCallScene } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'

const SCENE_LABEL: Record<AiCallScene, string> = {
  remediation: '补漏出题',
  preview: '预习出题',
  ask: 'AI 问',
  test: '测试连接',
  other: '其他',
}

const FILTERS: ReadonlyArray<{ id: string; label: string }> = [
  { id: '', label: '全部' },
  { id: 'remediation', label: '补漏' },
  { id: 'preview', label: '预习' },
  { id: 'ask', label: 'AI 问' },
  { id: 'failed', label: '只看失败' },
]

const EFFORT_TEXT: Record<string, string> = {
  off: '思考关',
  low: '思考低',
  medium: '思考中',
  high: '思考高',
}

function timeText(ts: number) {
  const date = new Date(ts * 1000)
  const sameDay = date.toDateString() === new Date().toDateString()
  const hm = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  return sameDay ? hm : `${date.getMonth() + 1}/${date.getDate()} ${hm}`
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`

/** 「调用记录」页：每次 AI 调用用了哪条线路、多久、成败、失败原因；只记元信息，不记提示词和回答。 */
export function AiLogsPanel() {
  const [filter, setFilter] = useState('')
  const [data, setData] = useState<AiCallLogResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await getAiCallLogsApi({
        limit: 100,
        scene: filter && filter !== 'failed' ? filter : undefined,
        failedOnly: filter === 'failed',
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取调用记录失败')
    } finally {
      setLoading(false)
    }
  }, [filter])
  useEffect(() => { void load() }, [load])

  const clear = async () => {
    try {
      const { deleted } = await clearAiCallLogsApi()
      toast.success(`已清空 ${deleted} 条记录`)
      void load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清空失败')
    }
  }

  const summary = data?.summary
  return (
    <div className="flex flex-col gap-4">
      {summary ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ['24 小时调用', String(summary.calls_24h)],
            ['成功', summary.calls_24h ? `${Math.round((summary.ok_24h / summary.calls_24h) * 100)}%` : '—'],
            ['自动备用救场', String(summary.fallback_24h)],
            ['平均耗时', summary.avg_latency_ms ? seconds(summary.avg_latency_ms) : '—'],
          ].map(([label, value]) => (
            <Card key={label} className="border-border/80">
              <CardContent className="px-4 py-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-xl font-semibold tabular-nums text-foreground">{value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn('rounded-full border px-3 py-1 text-xs transition-colors', filter === item.id ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground')}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} 刷新
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void clear()} disabled={!data?.total} className="text-destructive hover:text-destructive">
            <Trash2 className="size-4" /> 清空
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {data && !data.items.length ? <p className="py-10 text-center text-sm text-muted-foreground">还没有记录。出一次题或问一次 AI 就会出现在这里。</p> : null}
      <ul className="flex flex-col gap-1.5">
        {data?.items.map((row, index) => (
          <li key={`${row.ts}-${index}`} className="rounded-xl border border-border/70 bg-card px-3 py-2">
            <div className="flex items-center gap-2 text-sm">
              {row.ok ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <XCircle className="size-4 shrink-0 text-destructive" />}
              <span className="font-medium text-foreground">{SCENE_LABEL[row.scene] ?? row.scene}</span>
              <span className="min-w-0 truncate text-muted-foreground">{row.model} · {row.relay}</span>
              {row.effort && EFFORT_TEXT[row.effort] ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{EFFORT_TEXT[row.effort]}</span> : null}
              {row.attempt > 1 ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">备用 #{row.attempt}</span> : null}
              {row.stopped ? <span className="shrink-0 text-[11px] text-muted-foreground">已停止</span> : null}
              <span className="ml-auto shrink-0 tabular-nums text-xs text-muted-foreground">{seconds(row.latency_ms)} · {timeText(row.ts)}</span>
            </div>
            {row.label ? <p className="mt-0.5 truncate pl-6 text-xs text-muted-foreground">{row.label}</p> : null}
            {row.error ? <p className="mt-1 break-words pl-6 text-xs text-destructive">{row.error}</p> : null}
            {row.ok && (row.prompt_chars || row.reply_chars || row.reasoning_tokens) ? (
              <p className="mt-0.5 pl-6 text-[11px] text-muted-foreground">
                发出 {row.prompt_chars} 字 · 收到 {row.reply_chars} 字
                {row.reasoning_tokens ? ` · 思考 ${row.reasoning_tokens} tok` : ''}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
