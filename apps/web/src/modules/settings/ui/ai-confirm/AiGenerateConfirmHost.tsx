import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import type { AiEffort, AiRouteOption, AiSettings } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import { getAiSettingsApi } from '../../domain/preferences-entity/api'
import {
  lastAiGenerateChoice,
  settleAiGenerateConfirm,
  switchPendingToManual,
  usePendingAiGenerate,
} from '../../domain/preferences-entity/model/aiGenerateConfirm'

const EFFORTS: ReadonlyArray<{ value: AiEffort; label: string; hint: string }> = [
  { value: 'off', label: '不思考', hint: '最快' },
  { value: 'low', label: '浅', hint: '较快' },
  { value: 'medium', label: '中', hint: '均衡' },
  { value: 'high', label: '深', hint: '最慢最细' },
]

const sameRoute = (a: AiRouteOption, b: { provider_id: string; key_id: string; model: string } | null) =>
  b != null && a.provider_id === b.provider_id && a.key_id === b.key_id && a.model === b.model

const routeId = (route: AiRouteOption) => `${route.provider_id}|${route.key_id}|${route.model}`

function routeName(route: AiRouteOption) {
  return `${route.model} · ${route.provider_name}${route.key_name ? `（${route.key_name}）` : ''}`
}

/**
 * 「AI 出题用哪个模型」弹窗：只在还没确认过模型、或主动「换模型」时出现。
 * 确认后会记住，之后出题直接用它；点取消就什么都不会生成。
 * 自动触发的出题多一个「改用复制 / 导入」：点了以后不再自动出题，也不会再弹这个窗。
 * 挂在应用最外层，所有 AI 出题入口共用。
 */
export function AiGenerateConfirmHost() {
  const request = usePendingAiGenerate()
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [picked, setPicked] = useState<string>('')
  const [effort, setEffort] = useState<AiEffort>('off')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!request) return
    let alive = true
    setSettings(null)
    setFailed(false)
    void getAiSettingsApi().then((next) => {
      if (!alive) return
      setSettings(next)
      const last = lastAiGenerateChoice()
      const route = next.routes.find((item) => sameRoute(item, last?.route ?? null))
        ?? next.routes.find((item) => item.is_default)
        ?? next.routes[0]
      setPicked(route ? routeId(route) : '')
      setEffort(last?.effort ?? next.default_effort ?? 'off')
    }).catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [request])

  const routes = settings?.routes ?? []
  const route = routes.find((item) => routeId(item) === picked) ?? null
  const ready = route != null

  const confirm = () => {
    if (!route) return
    settleAiGenerateConfirm({ route: { provider_id: route.provider_id, key_id: route.key_id, model: route.model }, effort })
  }

  return (
    <Dialog open={request != null} onOpenChange={(open) => { if (!open) settleAiGenerateConfirm(null) }}>
      <DialogContent className="max-w-md" data-testid="ai-generate-confirm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" />确认 AI 模型</DialogTitle>
          <DialogDescription>{request ? `即将让 AI 生成：${request.purpose}。选好后会记住，之后出题直接用它，不再弹出；想换在补漏页点「换模型」。` : ''}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-1 py-2">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">模型</p>
            {failed ? (
              <p className="text-sm text-destructive">读不到 AI 设置，请检查网络后重试。</p>
            ) : !settings ? (
              <p className="text-sm text-muted-foreground">正在读取已配置的模型…</p>
            ) : !routes.length ? (
              <p className="text-sm text-muted-foreground">还没有可用的模型：请先到「设置 → AI」添加供应商、密钥和模型。</p>
            ) : (
              <div role="radiogroup" aria-label="模型" className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                {routes.map((item) => {
                  const active = routeId(item) === picked
                  return (
                    <button
                      key={routeId(item)}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPicked(routeId(item))}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition',
                        active ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent',
                      )}
                    >
                      <span className="truncate">{routeName(item)}</span>
                      {item.is_default ? <span className="shrink-0 text-[11px] text-muted-foreground">默认</span> : null}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">思考程度</p>
            <div role="radiogroup" aria-label="思考程度" className="grid grid-cols-4 gap-1.5">
              {EFFORTS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={effort === item.value}
                  onClick={() => setEffort(item.value)}
                  className={cn(
                    'rounded-lg border px-2 py-1.5 text-center text-sm transition',
                    effort === item.value ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent',
                  )}
                >
                  <span className="block">{item.label}</span>
                  <span className="block text-[11px] text-muted-foreground">{item.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {request?.onSwitchToManual ? (
            <Button type="button" variant="outline" onClick={switchPendingToManual} title="以后不再自动出题，错题用「复制 / 导入」自己补">改用复制 / 导入</Button>
          ) : <span className="hidden sm:block" />}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => settleAiGenerateConfirm(null)}>取消</Button>
            <Button type="button" disabled={!ready} onClick={confirm}>确认</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
