import { useEffect, useState } from 'react'
import { CheckCircle2, LoaderCircle, Save, Sparkles, XCircle } from 'lucide-react'
import {
  getAiSettingsApi,
  testAiSettingsApi,
  updateAiSettingsApi,
} from '@/modules/settings/domain/preferences-entity/api'
import { ProfileLayout } from '@/modules/settings/ui/profile/ProfileLayout'
import type { AiConnectionTestResult, AiSettings } from '@/shared/api/contracts'
import { LoadingState } from '@/shared/components/state-placeholders'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Switch } from '@/shared/components/ui/switch'
import { toast } from '@/shared/feedback/toast'

/**
 * AI 设置只有一张卡片：全应用唯一的模型（默认 gpt-6.1-sol），
 * 刷题流的补漏/预习出题和「AI 问」都用它。密钥只写不读。
 */
export default function ProfileAiPage() {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [error, setError] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [protocol, setProtocol] = useState<AiSettings['protocol']>('gemini')
  const [thinking, setThinking] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(null)

  const apply = (next: AiSettings) => {
    setSettings(next)
    setBaseUrl(next.base_url)
    setModel(next.model)
    setProtocol(next.protocol)
    setThinking(next.thinking_enabled)
    setApiKey('')
  }

  const load = () => {
    setError('')
    void getAiSettingsApi()
      .then(apply)
      .catch((err) => setError(err instanceof Error ? err.message : '读取 AI 设置失败'))
  }
  useEffect(load, [])

  const dirty = settings != null && (
    baseUrl.trim() !== settings.base_url
    || model.trim() !== settings.model
    || protocol !== settings.protocol
    || thinking !== settings.thinking_enabled
    || apiKey.trim() !== ''
  )

  const save = async () => {
    setSaving(true)
    setTestResult(null)
    try {
      apply(await updateAiSettingsApi({
        base_url: baseUrl.trim(),
        model: model.trim(),
        protocol,
        thinking_enabled: thinking,
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      }))
      toast.success('AI 设置已保存')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const test = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      setTestResult(await testAiSettingsApi())
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : '测试失败' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <ProfileLayout title="AI">
      {error ? (
        <div className="flex flex-col items-center justify-center gap-3 py-24">
          <p className="text-sm text-destructive">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={load}>重试</Button>
        </div>
      ) : !settings ? (
        <LoadingState text="正在读取 AI 设置…" />
      ) : (
        <Card className="max-w-2xl border-border/80">
          <CardContent className="space-y-5 pt-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 text-primary" />
                  <h2 className="text-base font-semibold text-foreground">刷题流 AI</h2>
                </div>
                <p className="text-sm text-muted-foreground">
                  全应用只用这一个模型：刷题流的补漏 / 预习出题和做题时的「AI 问」。
                </p>
              </div>
              <Badge variant={settings.configured ? 'secondary' : 'outline'} className="shrink-0 whitespace-nowrap">
                {settings.configured ? '已配置' : '未配置'}
              </Badge>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="ai-base-url">中转站地址</Label>
                <Input
                  id="ai-base-url"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://…/v1beta"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-model">模型名</Label>
                <Input
                  id="ai-model"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  placeholder="gpt-6.1-sol"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-protocol">接口格式</Label>
                <select
                  id="ai-protocol"
                  value={protocol}
                  onChange={(event) => setProtocol(event.target.value as AiSettings['protocol'])}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="gemini">Gemini 格式（generateContent）</option>
                  <option value="openai">OpenAI 格式（chat/completions）</option>
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="ai-key">密钥</Label>
                <Input
                  id="ai-key"
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={settings.has_api_key
                    ? `已保存${settings.api_key_hint ? `（末尾 ${settings.api_key_hint}）` : ''}，留空表示不修改`
                    : '粘贴中转站密钥'}
                  autoComplete="new-password"
                  spellCheck={false}
                />
              </div>
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5 sm:col-span-2">
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium text-foreground">深度思考</span>
                  <span className="block text-xs text-muted-foreground">更准但更慢；模型不支持时自动忽略</span>
                </span>
                <Switch checked={thinking} onCheckedChange={setThinking} aria-label="深度思考" />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={() => void save()} disabled={!dirty || saving}>
                {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
                保存
              </Button>
              <Button type="button" variant="outline" onClick={() => void test()} disabled={testing || dirty || !settings.configured}>
                {testing ? <LoaderCircle className="size-4 animate-spin" /> : null}
                测试连接
              </Button>
              {dirty ? <span className="text-xs text-muted-foreground">先保存再测试</span> : null}
            </div>

            {testResult ? (
              <div
                role="status"
                className={testResult.ok
                  ? 'flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm'
                  : 'flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm'}
              >
                {testResult.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />}
                <span>
                  {testResult.message}
                  {testResult.ok && testResult.latency_ms != null ? ` · ${(testResult.latency_ms / 1000).toFixed(1)} 秒` : ''}
                  {testResult.reply ? ` · 回复：${testResult.reply}` : ''}
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </ProfileLayout>
  )
}
