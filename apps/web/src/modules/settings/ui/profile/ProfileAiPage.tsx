import { useState } from 'react'
import { Plus, Save, Sparkles } from 'lucide-react'
import { CreateAiProviderDialog } from '@/modules/settings/ui/profile/components/CreateAiProviderDialog'
import { QuizAiProviderCard } from '@/modules/settings/ui/profile/components/QuizAiProviderCard'
import {
  isGemini3ProModel,
  useQuizAiSettings,
} from '@/modules/settings/ui/profile/hooks/useQuizAiSettings'
import { ProfileLayout } from '@/modules/settings/ui/profile/ProfileLayout'
import type { AiReasoningEffort } from '@/shared/api/contracts'
import { LoadingState } from '@/shared/components/state-placeholders'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { Label } from '@/shared/components/ui/label'
import { Switch } from '@/shared/components/ui/switch'

const EFFORT_OPTIONS: ReadonlyArray<{ value: AiReasoningEffort; label: string }> = [
  { value: 'default', label: '模型默认' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
]

export default function ProfileAiPage() {
  const ai = useQuizAiSettings()
  const [createOpen, setCreateOpen] = useState(false)

  const hideMediumEffort = isGemini3ProModel(ai.selectedModel?.api_model ?? ai.selectedModelKey)
  const effortOptions = hideMediumEffort
    ? EFFORT_OPTIONS.filter((item) => item.value !== 'medium')
    : EFFORT_OPTIONS

  return (
    <ProfileLayout title="AI 管理">
      {ai.loading ? (
        <LoadingState text="正在加载 AI 配置…" />
      ) : ai.error ? (
        <div className="flex flex-col items-center justify-center gap-3 py-24">
          <p className="text-sm text-destructive">{ai.error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void ai.reload()}>
            重试
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          <Card className="border-border/80">
            <CardContent className="space-y-4 pt-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 text-primary" />
                  <h2 className="text-base font-semibold text-foreground">刷题自动补漏</h2>
                </div>
                <Badge variant={ai.selectedModelConfigured ? 'secondary' : 'outline'}>
                  {ai.selectedModelConfigured ? '已配置' : '未配置'}
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="quiz-ai-model">模型</Label>
                  <select
                    id="quiz-ai-model"
                    value={ai.selectedModelKey}
                    onChange={(event) => ai.setSelectedModelKey(event.target.value)}
                    disabled={ai.availableModels.length === 0}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
                  >
                    {ai.availableModels.length === 0 ? (
                      <option value="">请先添加服务商和模型</option>
                    ) : (
                      ai.availableModels.map((model) => (
                        <option key={model.key} value={model.key}>
                          {model.display_name || model.api_model || model.key} · {model.provider_label}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="quiz-ai-effort">思考强度</Label>
                  <select
                    id="quiz-ai-effort"
                    value={hideMediumEffort && ai.reasoningEffort === 'medium' ? 'high' : ai.reasoningEffort}
                    onChange={(event) =>
                      ai.setReasoningEffort(event.target.value as AiReasoningEffort)
                    }
                    disabled={!ai.selectedModel || !ai.selectedModel.supports_thinking || !ai.thinkingEnabled}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
                  >
                    {effortOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {ai.selectedModel?.supports_thinking ? (
                <div className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2">
                  <Label htmlFor="quiz-ai-thinking" className="cursor-pointer text-sm">
                    开启思考
                  </Label>
                  <Switch
                    id="quiz-ai-thinking"
                    checked={ai.thinkingEnabled}
                    onCheckedChange={ai.setThinkingEnabled}
                  />
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  disabled={!ai.selectedModelKey || !ai.isDirtyQuizConfig || Boolean(ai.savingKeys['quiz:save'])}
                  onClick={() => void ai.handleSaveQuizConfig()}
                >
                  <Save className="size-3.5" />
                  {ai.savingKeys['quiz:save'] ? '保存中…' : '保存配置'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!ai.selectedModelKey || Boolean(ai.savingKeys['quiz:test'])}
                  onClick={() => void ai.handleTestSelectedModel()}
                >
                  {ai.savingKeys['quiz:test'] ? '测试中…' : '测试连接'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">服务商</h2>
              {ai.visibleProviders.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="size-3.5" />
                  新增服务商
                </Button>
              ) : null}
            </div>

            {ai.visibleProviders.length === 0 ? (
              <Card className="border-dashed border-border/80">
                <CardContent className="flex flex-col items-center justify-center gap-3 py-10">
                  <Button
                    type="button"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="size-4" />
                    新增服务商
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {ai.visibleProviders.map((provider) => {
                  const draft = ai.providerDrafts[provider.key] ?? {
                    label: provider.label,
                    protocol: provider.protocol ?? 'openai',
                    baseUrl: provider.base_url,
                    apiKeyInput: '',
                  }
                  return (
                    <QuizAiProviderCard
                      key={provider.key}
                      provider={provider}
                      draft={draft}
                      models={ai.modelsByProvider[provider.key] ?? []}
                      discovered={ai.discoveredModels[provider.key]}
                      discoveryError={ai.discoveryErrors[provider.key]}
                      savingKeys={ai.savingKeys}
                      onDraftChange={(next) =>
                        ai.setProviderDrafts((current) => ({ ...current, [provider.key]: next }))
                      }
                      onSave={() => void ai.handleSaveProvider(provider.key)}
                      onClearKey={() => void ai.handleClearProviderKey(provider.key)}
                      onDelete={() => void ai.handleDeleteProvider(provider.key)}
                      onDiscover={() => void ai.handleDiscoverModels(provider.key)}
                      onAddModel={(modelId, displayName) =>
                        void ai.handleAddModel(provider.key, modelId, displayName)
                      }
                      onDeleteModel={(modelKey) => void ai.handleDeleteModel(modelKey)}
                      onTest={() => void ai.handleTestProvider(provider.key)}
                    />
                  )
                })}
              </div>
            )}
          </section>

          <CreateAiProviderDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            saving={Boolean(ai.savingKeys['provider:create'])}
            onSubmit={ai.handleCreateProvider}
          />
        </div>
      )}
    </ProfileLayout>
  )
}
