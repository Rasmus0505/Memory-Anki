import { useEffect, useState, type ReactNode } from 'react'
import { getAiSettingsApi } from '@/modules/settings/domain/preferences-entity/api'
import { ProfileLayout } from '@/modules/settings/ui/profile/ProfileLayout'
import type { AiSettings } from '@/shared/api/contracts'
import { LoadingState } from '@/shared/components/state-placeholders'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { AiLogsPanel } from './ai/AiLogsPanel'
import { AiProvidersPanel } from './ai/AiProvidersPanel'

/**
 * AI 设置：模型（供应商 → 密钥 → 模型 + 默认思考程度）、出题方案、调用记录。
 * 「出题方案」由页面层传进来（它属于刷题流的出题组件）。密钥只写不读。
 */
export default function ProfileAiPage({ plansPanel }: { plansPanel?: ReactNode }) {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [error, setError] = useState('')

  const load = () => {
    setError('')
    void getAiSettingsApi().then(setSettings).catch((err) => setError(err instanceof Error ? err.message : '读取 AI 设置失败'))
  }
  useEffect(load, [])

  return (
    <ProfileLayout title="AI" description="刷题流的补漏 / 预习出题和做题时的「AI 问」都用这里的模型。">
      {error ? (
        <div className="flex flex-col items-center justify-center gap-3 py-24">
          <p className="text-sm text-destructive">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={load}>重试</Button>
        </div>
      ) : !settings ? (
        <LoadingState text="正在读取 AI 设置…" />
      ) : (
        <Tabs defaultValue="models" className="max-w-3xl">
          <div className="flex items-center gap-3">
            <TabsList>
              <TabsTrigger value="models">模型</TabsTrigger>
              {plansPanel ? <TabsTrigger value="plans">出题方案</TabsTrigger> : null}
              <TabsTrigger value="logs">调用记录</TabsTrigger>
            </TabsList>
            <Badge variant={settings.configured ? 'secondary' : 'outline'} className="whitespace-nowrap">
              {settings.configured ? `${settings.usable_count} 条线路可用` : '未配置'}
            </Badge>
          </div>
          <TabsContent value="models" className="mt-4">
            <AiProvidersPanel settings={settings} onSaved={setSettings} />
          </TabsContent>
          {plansPanel ? <TabsContent value="plans" className="mt-4">{plansPanel}</TabsContent> : null}
          <TabsContent value="logs" className="mt-4"><AiLogsPanel /></TabsContent>
        </Tabs>
      )}
    </ProfileLayout>
  )
}
