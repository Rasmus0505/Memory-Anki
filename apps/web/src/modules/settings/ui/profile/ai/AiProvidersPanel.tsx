import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, KeyRound, ListChecks, LoaderCircle, Plus, Save, Trash2, X, XCircle, Zap } from 'lucide-react'
import {
  listAiModelsApi,
  testAiSettingsApi,
  updateAiSettingsApi,
  type AiKeyDraft,
} from '@/modules/settings/domain/preferences-entity/api'
import type { AiConnectionTestResult, AiEffort, AiModelOption, AiProtocol, AiRouteRef, AiSettings } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Switch } from '@/shared/components/ui/switch'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { AiEffortControl } from './AiEffortControl'

const MAX_PROVIDERS = 8
const MAX_KEYS = 8

interface KeyDraft {
  id: string
  name: string
  enabled: boolean
  models: string[]
  apiKey: string
  clearKey: boolean
  has_api_key: boolean
  api_key_hint: string
}

interface ProviderDraft {
  id: string
  saved: boolean
  name: string
  base_url: string
  protocol: AiProtocol
  enabled: boolean
  keys: KeyDraft[]
}

interface KeyRuntime {
  testing?: boolean
  result?: AiConnectionTestResult
  loading?: boolean
  fetched?: AiModelOption[]
  pickerOpen?: boolean
  filter?: string
}

const uid = (prefix: string) => `${prefix}_${Math.random().toString(16).slice(2, 10)}`

function emptyKey(index: number): KeyDraft {
  return { id: uid('k'), name: `密钥 ${index + 1}`, enabled: true, models: [], apiKey: '', clearKey: false, has_api_key: false, api_key_hint: '' }
}

function toDrafts(settings: AiSettings): ProviderDraft[] {
  return settings.providers.map((p) => ({
    id: p.id,
    saved: true,
    name: p.name,
    base_url: p.base_url,
    protocol: p.protocol,
    enabled: p.enabled,
    keys: p.keys.map((k) => ({
      id: k.id, name: k.name, enabled: k.enabled, models: [...k.models], apiKey: '', clearKey: false,
      has_api_key: k.has_api_key, api_key_hint: k.api_key_hint,
    })),
  }))
}

function snapshot(providers: ProviderDraft[], route: AiRouteRef | null, effort: AiEffort) {
  return JSON.stringify({
    route, effort,
    providers: providers.map((p) => [p.id, p.name.trim(), p.base_url.trim(), p.protocol, p.enabled,
      p.keys.map((k) => [k.id, k.name.trim(), k.enabled, k.models, k.apiKey.trim(), k.clearKey])]),
  })
}

const keyReady = (k: KeyDraft) => k.enabled && (Boolean(k.apiKey.trim()) || (k.has_api_key && !k.clearKey))
const hasSecret = (k: KeyDraft) => Boolean(k.apiKey.trim()) || (k.has_api_key && !k.clearKey)

function modelRoutes(providers: ProviderDraft[]) {
  return providers.flatMap((p) => (p.enabled && p.base_url.trim()
    ? p.keys.filter(keyReady).flatMap((k) => k.models.map((model) => ({ provider: p, key: k, model })))
    : []))
}

/**
 * 「模型」页：供应商 → 密钥 → 每把密钥各自的模型。
 * 同一供应商的不同密钥可以对应不同模型；模型从供应商一键拉取后勾选。
 */
export function AiProvidersPanel({ settings, onSaved }: { settings: AiSettings; onSaved: (next: AiSettings) => void }) {
  const [providers, setProviders] = useState<ProviderDraft[]>(() => toDrafts(settings))
  const [route, setRoute] = useState<AiRouteRef | null>(settings.default_route)
  const [effort, setEffort] = useState<AiEffort>(settings.default_effort)
  const [open, setOpen] = useState<string | null>(() => (settings.configured ? null : settings.providers[0]?.id ?? null))
  const [runtime, setRuntime] = useState<Record<string, KeyRuntime>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setProviders(toDrafts(settings))
    setRoute(settings.default_route)
    setEffort(settings.default_effort)
  }, [settings])

  const dirty = useMemo(
    () => snapshot(providers, route, effort) !== snapshot(toDrafts(settings), settings.default_route, settings.default_effort),
    [providers, route, effort, settings],
  )
  const routes = modelRoutes(providers)
  const routeId = (r: AiRouteRef) => `${r.provider_id}|${r.key_id}|${r.model}`
  const current = routes.find((r) => route && routeId({ provider_id: r.provider.id, key_id: r.key.id, model: r.model }) === routeId(route)) ?? routes[0]

  const patchProvider = (id: string, change: Partial<ProviderDraft>) =>
    setProviders((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)))
  const patchKey = (pid: string, kid: string, change: Partial<KeyDraft>) =>
    setProviders((list) => list.map((p) => (p.id === pid ? { ...p, keys: p.keys.map((k) => (k.id === kid ? { ...k, ...change } : k)) } : p)))
  const patchRuntime = (kid: string, change: Partial<KeyRuntime>) =>
    setRuntime((state) => ({ ...state, [kid]: { ...state[kid], ...change } }))

  const addProvider = () => {
    const id = uid('p')
    setProviders((list) => [...list, { id, saved: false, name: `供应商 ${list.length + 1}`, base_url: '', protocol: 'openai', enabled: true, keys: [emptyKey(0)] }])
    setOpen(id)
  }
  const removeProvider = (id: string) => {
    setProviders((list) => (list.length <= 1 ? list : list.filter((p) => p.id !== id)))
    if (open === id) setOpen(null)
  }
  const addKey = (pid: string) =>
    setProviders((list) => list.map((p) => (p.id === pid && p.keys.length < MAX_KEYS ? { ...p, keys: [...p.keys, emptyKey(p.keys.length)] } : p)))
  const removeKey = (pid: string, kid: string) =>
    setProviders((list) => list.map((p) => (p.id === pid ? { ...p, keys: p.keys.filter((k) => k.id !== kid) } : p)))

  const draftOf = (p: ProviderDraft, k: KeyDraft, model?: string): AiKeyDraft => ({
    ...(p.saved ? { provider_id: p.id } : {}),
    ...(p.saved && k.has_api_key ? { key_id: k.id } : {}),
    base_url: p.base_url.trim(),
    protocol: p.protocol,
    ...(k.apiKey.trim() ? { api_key: k.apiKey.trim() } : {}),
    ...(model ? { model } : {}),
  })

  const testKey = async (p: ProviderDraft, k: KeyDraft) => {
    patchRuntime(k.id, { testing: true, result: undefined })
    try {
      patchRuntime(k.id, { testing: false, result: await testAiSettingsApi(draftOf(p, k, k.models[0])) })
    } catch (err) {
      patchRuntime(k.id, { testing: false, result: { ok: false, message: err instanceof Error ? err.message : '测试失败' } })
    }
  }

  const fetchModels = async (p: ProviderDraft, k: KeyDraft) => {
    const state = runtime[k.id]
    if (state?.fetched && !state.loading) {
      patchRuntime(k.id, { pickerOpen: !state.pickerOpen })
      return
    }
    patchRuntime(k.id, { loading: true, pickerOpen: true, filter: '' })
    try {
      const { items } = await listAiModelsApi(draftOf(p, k))
      patchRuntime(k.id, { loading: false, fetched: items })
      if (!items.length) toast.info('供应商没有返回任何模型，可以直接手填模型名')
    } catch (err) {
      patchRuntime(k.id, { loading: false, pickerOpen: false })
      toast.error(err instanceof Error ? err.message : '获取模型列表失败')
    }
  }

  const toggleModel = (pid: string, k: KeyDraft, model: string) =>
    patchKey(pid, k.id, { models: k.models.includes(model) ? k.models.filter((m) => m !== model) : [...k.models, model] })

  const save = async () => {
    setSaving(true)
    try {
      const next = await updateAiSettingsApi({
        default_effort: effort,
        default_route: current ? { provider_id: current.provider.id, key_id: current.key.id, model: current.model } : null,
        providers: providers.map((p) => ({
          id: p.id, name: p.name.trim(), base_url: p.base_url.trim(), protocol: p.protocol, enabled: p.enabled,
          keys: p.keys.map((k) => ({
            id: k.id, name: k.name.trim(), enabled: k.enabled, models: k.models,
            ...(k.apiKey.trim() ? { api_key: k.apiKey.trim() } : {}),
            ...(k.clearKey && !k.apiKey.trim() ? { clear_api_key: true } : {}),
          })),
        })),
      })
      onSaved(next)
      toast.success(next.configured ? `已保存 · ${next.usable_count} 条线路可用` : '已保存（还没有可用线路：需要地址、密钥和至少一个模型）')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const multiKeyOf = (p: ProviderDraft) => p.keys.filter(keyReady).length > 1

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-border/80">
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Label htmlFor="ai-default-route">默认模型</Label>
              <select
                id="ai-default-route"
                value={current ? routeId({ provider_id: current.provider.id, key_id: current.key.id, model: current.model }) : ''}
                onChange={(event) => {
                  const [provider_id, key_id, ...rest] = event.target.value.split('|')
                  setRoute({ provider_id, key_id, model: rest.join('|') })
                }}
                disabled={!routes.length}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                {!routes.length ? <option value="">先添加供应商、密钥并勾选模型</option> : null}
                {routes.map((r) => (
                  <option key={routeId({ provider_id: r.provider.id, key_id: r.key.id, model: r.model })} value={routeId({ provider_id: r.provider.id, key_id: r.key.id, model: r.model })}>
                    {r.model} · {r.provider.name}{multiKeyOf(r.provider) ? ` / ${r.key.name}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>默认思考程度</Label>
              <div><AiEffortControl value={effort} onChange={setEffort} /></div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            补漏 / 预习出题用默认线路；做题时的「AI 问」可以临时换模型和思考程度。选中的线路出错时，会先换其他密钥或供应商里的同名模型，再回到默认线路。
          </p>
        </CardContent>
      </Card>

      <ol className="flex flex-col gap-2">
        {providers.map((p) => {
          const expanded = open === p.id
          const readyKeys = p.keys.filter(keyReady).length
          return (
            <li key={p.id}>
              <Card className={cn('border-border/80', !p.enabled && 'opacity-70')}>
                <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen(expanded ? null : p.id)} aria-expanded={expanded}>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{p.name || '未命名'}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {p.base_url.trim() ? p.base_url.trim().replace(/^https?:\/\//, '') : '未填地址'} · {p.keys.length} 把密钥 · {p.keys.reduce((n, k) => n + k.models.length, 0)} 个模型
                        {readyKeys === 0 ? ' · 无可用密钥' : ''}
                      </span>
                    </span>
                    <ChevronDown className={cn('ml-auto size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                  </button>
                  <Switch checked={p.enabled} onCheckedChange={(v) => patchProvider(p.id, { enabled: v })} aria-label={`启用 ${p.name}`} />
                </div>

                {expanded ? (
                  <CardContent className="space-y-4 border-t border-border/60 pt-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={`p-name-${p.id}`}>名称</Label>
                        <Input id={`p-name-${p.id}`} value={p.name} maxLength={40} onChange={(e) => patchProvider(p.id, { name: e.target.value })} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`p-proto-${p.id}`}>接口格式</Label>
                        <select
                          id={`p-proto-${p.id}`}
                          value={p.protocol}
                          onChange={(e) => patchProvider(p.id, { protocol: e.target.value as AiProtocol })}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        >
                          <option value="gemini">Gemini 格式（generateContent）</option>
                          <option value="openai">OpenAI 格式（chat/completions）</option>
                        </select>
                      </div>
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor={`p-url-${p.id}`}>供应商地址</Label>
                        <Input
                          id={`p-url-${p.id}`}
                          value={p.base_url}
                          onChange={(e) => patchProvider(p.id, { base_url: e.target.value })}
                          placeholder={p.protocol === 'gemini' ? 'https://…/v1beta' : 'https://…/v1'}
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      {p.keys.map((k) => {
                        const state = runtime[k.id] ?? {}
                        const q = (state.filter ?? '').trim().toLowerCase()
                        const fetched = (state.fetched ?? []).filter((m) => !q || m.id.toLowerCase().includes(q))
                        const canFetch = Boolean(p.base_url.trim()) && hasSecret(k)
                        return (
                          <div key={k.id} className={cn('space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3', !k.enabled && 'opacity-70')}>
                            <div className="flex items-center gap-2">
                              <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                              <Input value={k.name} maxLength={40} onChange={(e) => patchKey(p.id, k.id, { name: e.target.value })} className="h-8 max-w-44" aria-label="密钥名称" />
                              <span className="ml-auto flex items-center gap-1">
                                <Switch checked={k.enabled} onCheckedChange={(v) => patchKey(p.id, k.id, { enabled: v })} aria-label={`启用 ${k.name}`} />
                                <Button type="button" variant="ghost" size="icon" onClick={() => removeKey(p.id, k.id)} disabled={p.keys.length <= 1} aria-label={`删除 ${k.name}`} className="text-destructive hover:text-destructive">
                                  <Trash2 className="size-4" />
                                </Button>
                              </span>
                            </div>
                            <div className="flex gap-2">
                              <Input
                                type="password"
                                value={k.apiKey}
                                onChange={(e) => patchKey(p.id, k.id, { apiKey: e.target.value, clearKey: false })}
                                placeholder={k.has_api_key && !k.clearKey ? `已保存${k.api_key_hint ? `（末尾 ${k.api_key_hint}）` : ''}，留空表示不修改` : '粘贴这把密钥'}
                                autoComplete="new-password"
                                spellCheck={false}
                                aria-label="密钥"
                              />
                              {k.has_api_key && !k.clearKey ? (
                                <Button type="button" variant="ghost" size="sm" onClick={() => patchKey(p.id, k.id, { clearKey: true, apiKey: '' })}>清除</Button>
                              ) : null}
                            </div>

                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {k.models.map((model) => (
                                  <span key={model} className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs text-foreground">
                                    {model}
                                    <button type="button" aria-label={`移除 ${model}`} onClick={() => toggleModel(p.id, k, model)} className="text-muted-foreground hover:text-destructive">
                                      <X className="size-3" />
                                    </button>
                                  </span>
                                ))}
                                {!k.models.length ? <span className="text-xs text-muted-foreground">还没有模型：点「选模型」从供应商拉取，或手动添加</span> : null}
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button type="button" variant="outline" size="sm" onClick={() => void fetchModels(p, k)} disabled={!canFetch} title={canFetch ? '从供应商拉取这把密钥能用的模型' : '先填地址和密钥'}>
                                  {state.loading ? <LoaderCircle className="size-4 animate-spin" /> : <ListChecks className="size-4" />}
                                  选模型
                                </Button>
                                <Input
                                  placeholder="手动添加模型名，回车确认"
                                  className="h-8 max-w-56"
                                  spellCheck={false}
                                  onKeyDown={(e) => {
                                    if (e.key !== 'Enter') return
                                    e.preventDefault()
                                    const value = e.currentTarget.value.trim()
                                    if (value && !k.models.includes(value)) patchKey(p.id, k.id, { models: [...k.models, value] })
                                    e.currentTarget.value = ''
                                  }}
                                />
                                <Button type="button" variant="ghost" size="sm" onClick={() => void testKey(p, k)} disabled={state.testing || !canFetch || !k.models.length} title={!k.models.length ? '先勾选一个模型' : '用第一个模型测一次'}>
                                  {state.testing ? <LoaderCircle className="size-4 animate-spin" /> : <Zap className="size-4" />}
                                  测试
                                </Button>
                                {state.result ? (
                                  <span className={cn('inline-flex items-center gap-1 text-xs', state.result.ok ? 'text-success' : 'text-destructive')}>
                                    {state.result.ok ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />}
                                    {state.result.ok ? `${((state.result.latency_ms ?? 0) / 1000).toFixed(1)} 秒` : state.result.message}
                                  </span>
                                ) : null}
                              </div>
                              {state.pickerOpen && state.fetched ? (
                                <div className="rounded-lg border border-border/70 bg-background">
                                  <div className="border-b border-border/60 p-2">
                                    <Input value={state.filter ?? ''} onChange={(e) => patchRuntime(k.id, { filter: e.target.value })} placeholder={`在 ${state.fetched.length} 个模型里搜索…`} className="h-8" autoFocus />
                                  </div>
                                  <ul className="max-h-56 overflow-y-auto p-1">
                                    {fetched.slice(0, 200).map((m) => {
                                      const on = k.models.includes(m.id)
                                      return (
                                        <li key={m.id}>
                                          <button type="button" onClick={() => toggleModel(p.id, k, m.id)} className={cn('flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted', on && 'bg-muted font-medium')}>
                                            <span className="truncate">{m.id}</span>
                                            {on ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : null}
                                          </button>
                                        </li>
                                      )
                                    })}
                                    {!fetched.length ? <li className="px-2 py-3 text-center text-xs text-muted-foreground">没有匹配的模型</li> : null}
                                  </ul>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        )
                      })}
                      <div className="flex items-center justify-between">
                        <Button type="button" variant="ghost" size="sm" onClick={() => addKey(p.id)} disabled={p.keys.length >= MAX_KEYS}>
                          <Plus className="size-4" /> 添加密钥
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => removeProvider(p.id)} disabled={providers.length <= 1} className="text-destructive hover:text-destructive">
                          <Trash2 className="size-4" /> 删除供应商
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                ) : null}
              </Card>
            </li>
          )
        })}
      </ol>

      <div>
        <Button type="button" variant="outline" onClick={addProvider} disabled={providers.length >= MAX_PROVIDERS}>
          <Plus className="size-4" /> 添加供应商
        </Button>
      </div>

      {dirty ? (
        <div className="sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur">
          <span className="text-sm text-muted-foreground">有未保存的修改</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => { setProviders(toDrafts(settings)); setRoute(settings.default_route); setEffort(settings.default_effort) }}>放弃</Button>
            <Button type="button" size="sm" onClick={() => void save()} disabled={saving}>
              {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
              保存
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
