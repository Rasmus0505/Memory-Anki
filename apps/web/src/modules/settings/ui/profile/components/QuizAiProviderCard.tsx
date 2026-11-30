import { useState } from 'react'
import { Plus, RefreshCw, Save, Trash2, X } from 'lucide-react'
import type { DiscoveredAiModel } from '@/modules/settings/domain/preferences-entity/api'
import type { ProviderDraft } from '@/modules/settings/ui/profile/hooks/useQuizAiSettings'
import type { AiModelCatalogItem, AiProviderSettings } from '@/shared/api/contracts'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'

export function QuizAiProviderCard({
  provider,
  draft,
  models,
  discovered,
  discoveryError,
  savingKeys,
  onDraftChange,
  onSave,
  onClearKey,
  onDelete,
  onDiscover,
  onAddModel,
  onDeleteModel,
  onTest,
}: {
  provider: AiProviderSettings
  draft: ProviderDraft
  models: AiModelCatalogItem[]
  discovered?: DiscoveredAiModel[]
  discoveryError?: string
  savingKeys: Record<string, boolean>
  onDraftChange: (next: ProviderDraft) => void
  onSave: () => void
  onClearKey: () => void
  onDelete: () => void
  onDiscover: () => void
  onAddModel: (modelId: string, displayName?: string) => void
  onDeleteModel: (modelKey: string) => void
  onTest: () => void
}) {
  const [manualModelId, setManualModelId] = useState('')
  const [discoverFilter, setDiscoverFilter] = useState('')

  const dirty =
    draft.baseUrl.trim() !== provider.base_url ||
    draft.apiKeyInput.trim().length > 0 ||
    (provider.is_custom &&
      (draft.label.trim() !== provider.label ||
        draft.protocol !== (provider.protocol ?? 'openai')))

  const registeredIds = new Set(models.map((item) => item.api_model || item.key))
  const filteredDiscovered = (discovered ?? []).filter((item) => {
    const query = discoverFilter.trim().toLowerCase()
    if (!query) return true
    return (
      item.id.toLowerCase().includes(query) ||
      item.display_name.toLowerCase().includes(query)
    )
  })

  const handleManualAdd = () => {
    const trimmed = manualModelId.trim()
    if (!trimmed) return
    onAddModel(trimmed)
    setManualModelId('')
  }

  return (
    <Card className="border-border/80">
      <CardContent className="space-y-4 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">{provider.label}</h3>
            <Badge variant="outline">
              {provider.protocol === 'gemini' ? 'Gemini' : 'OpenAI'}
            </Badge>
            <Badge variant={provider.has_api_key ? 'secondary' : 'outline'}>
              {provider.has_api_key ? '已配密钥' : '未配密钥'}
            </Badge>
          </div>
          {provider.is_custom ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7 text-muted-foreground hover:text-destructive"
              aria-label={`删除 ${provider.label}`}
              disabled={Boolean(savingKeys[`provider:delete:${provider.key}`])}
              onClick={onDelete}
            >
              <Trash2 className="size-3.5" />
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`base-url-${provider.key}`} className="text-xs">
              Base URL
            </Label>
            <Input
              id={`base-url-${provider.key}`}
              value={draft.baseUrl}
              onChange={(event) => onDraftChange({ ...draft, baseUrl: event.target.value })}
              placeholder="https://api.example.com/v1"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`api-key-${provider.key}`} className="text-xs">
              API Key
            </Label>
            <Input
              id={`api-key-${provider.key}`}
              type="password"
              autoComplete="new-password"
              value={draft.apiKeyInput}
              onChange={(event) => onDraftChange({ ...draft, apiKeyInput: event.target.value })}
              placeholder={provider.has_api_key ? provider.api_key_masked || '已配置，输入可更新' : '输入 API Key'}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={!dirty || Boolean(savingKeys[`provider:save:${provider.key}`])}
            onClick={onSave}
          >
            <Save className="size-3.5" />
            {savingKeys[`provider:save:${provider.key}`] ? '保存中…' : '保存'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={!provider.has_api_key || Boolean(savingKeys[`provider:discover:${provider.key}`])}
            onClick={onDiscover}
          >
            <RefreshCw className="size-3.5" />
            {savingKeys[`provider:discover:${provider.key}`] ? '拉取中…' : '拉取模型'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={
              !provider.has_api_key ||
              models.length === 0 ||
              Boolean(savingKeys[`provider:test:${provider.key}`])
            }
            onClick={onTest}
          >
            {savingKeys[`provider:test:${provider.key}`] ? '测试中…' : '测试连接'}
          </Button>
          {provider.has_api_key ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              disabled={Boolean(savingKeys[`provider:clear:${provider.key}`])}
              onClick={onClearKey}
            >
              清空密钥
            </Button>
          ) : null}
        </div>

        <div className="space-y-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {models.map((model) => (
              <span
                key={model.key}
                className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-xs text-foreground"
              >
                <span>{model.display_name || model.api_model || model.key}</span>
                {!model.is_builtin ? (
                  <button
                    type="button"
                    aria-label={`移除 ${model.display_name || model.key}`}
                    className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                    disabled={Boolean(savingKeys[`model:delete:${model.key}`])}
                    onClick={() => onDeleteModel(model.key)}
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>

          <div className="flex gap-2">
            <Input
              value={manualModelId}
              onChange={(event) => setManualModelId(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  handleManualAdd()
                }
              }}
              placeholder="手动输入模型 ID（如 gemini-2.5-pro）"
              className="h-8 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 shrink-0 gap-1"
              disabled={!manualModelId.trim()}
              onClick={handleManualAdd}
            >
              <Plus className="size-3.5" />
              添加模型
            </Button>
          </div>

          {discoveryError ? (
            <p className="text-xs text-destructive">{discoveryError}</p>
          ) : null}

          {discovered && discovered.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-2.5">
              {discovered.length > 8 ? (
                <Input
                  value={discoverFilter}
                  onChange={(event) => setDiscoverFilter(event.target.value)}
                  placeholder="筛选已拉取模型…"
                  className="h-7 text-xs"
                />
              ) : null}
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {filteredDiscovered.map((item) => {
                  const alreadyAdded = registeredIds.has(item.id)
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      size="sm"
                      variant={alreadyAdded ? 'secondary' : 'outline'}
                      className="h-7 px-2 text-xs"
                      disabled={
                        alreadyAdded ||
                        Boolean(savingKeys[`model:add:${provider.key}:${item.id}`])
                      }
                      onClick={() => onAddModel(item.id, item.display_name)}
                    >
                      {alreadyAdded ? item.id : `+ ${item.id}`}
                    </Button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
