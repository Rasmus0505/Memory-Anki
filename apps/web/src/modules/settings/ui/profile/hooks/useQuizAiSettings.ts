import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createOrUpdateAiModelApi,
  deleteAiModelApi,
  discoverAiProviderModelsApi,
  getAiModelScenariosApi,
  testAiModelApi,
  testAiProviderApi,
  updateAiModelScenariosApi,
  type DiscoveredAiModel,
} from '@/modules/settings/domain/preferences-entity/api'
import type {
  AiModelCatalogItem,
  AiModelSettingsResponse,
  AiProviderSettings,
  AiReasoningEffort,
  AiSceneBinding,
} from '@/shared/api/contracts'
import {
  isGemini3ProModel,
  isQuizProviderConfigured,
  normalizeQuizReasoningEffort,
  QUIZ_REMEDIATION_SCENE_KEY,
} from '@/modules/settings/domain/preferences-entity/model/quizAiConfig'
import { appConfirm } from '@/shared/components/ui/native-dialog'
import { toast } from '@/shared/feedback/toast'

export { isGemini3ProModel }

export interface ProviderDraft {
  label: string
  protocol: 'openai' | 'gemini'
  baseUrl: string
  apiKeyInput: string
}

export const EMPTY_CREATE_PROVIDER_DRAFT: ProviderDraft = {
  label: '',
  protocol: 'openai',
  baseUrl: '',
  apiKeyInput: '',
}

const QUIZ_SCENE_KEY = QUIZ_REMEDIATION_SCENE_KEY

function buildCustomProviderKey(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
  return `custom_${slug || 'relay'}_${Date.now().toString(36)}`
}

export function useQuizAiSettings() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rawResponse, setRawResponse] = useState<AiModelSettingsResponse | null>(null)

  const [selectedModelKey, setSelectedModelKey] = useState('')
  const [thinkingEnabled, setThinkingEnabled] = useState(false)
  const [reasoningEffort, setReasoningEffort] = useState<AiReasoningEffort>('default')

  const [providerDrafts, setProviderDrafts] = useState<Record<string, ProviderDraft>>({})
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, DiscoveredAiModel[]>>({})
  const [discoveryErrors, setDiscoveryErrors] = useState<Record<string, string>>({})
  const [savingKeys, setSavingKeys] = useState<Record<string, boolean>>({})

  const withSaving = useCallback(async <T,>(key: string, task: () => Promise<T>) => {
    setSavingKeys((current) => ({ ...current, [key]: true }))
    try {
      return await task()
    } finally {
      setSavingKeys((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
    }
  }, [])

  const hydrate = useCallback((response: AiModelSettingsResponse) => {
    setRawResponse(response)
    const scenes = response.scenes ?? response.scenarios ?? []
    const quizScene = scenes.find((scene) => scene.key === QUIZ_SCENE_KEY) ?? null

    const visibleProviderKeys = new Set(
      (response.providers ?? [])
        .filter((provider) => provider.is_custom || provider.has_api_key)
        .map((provider) => provider.key),
    )
    const validModels = (quizScene?.available_models ?? []).filter((model) =>
      visibleProviderKeys.has(model.provider) ||
      (model.provider === 'qwen' && visibleProviderKeys.has('dashscope')),
    )

    const effectiveModel = quizScene?.effective_model ?? ''
    const hasEffectiveInValid = validModels.some((model) => model.key === effectiveModel)
    setSelectedModelKey(hasEffectiveInValid ? effectiveModel : (validModels[0]?.key ?? ''))
    setThinkingEnabled(Boolean(quizScene?.effective_thinking_enabled))
    setReasoningEffort(quizScene?.reasoning_effort ?? 'default')

    const nextDrafts: Record<string, ProviderDraft> = {}
    for (const provider of response.providers ?? []) {
      nextDrafts[provider.key] = {
        label: provider.label,
        protocol: provider.protocol ?? 'openai',
        baseUrl: provider.base_url,
        apiKeyInput: '',
      }
    }
    setProviderDrafts(nextDrafts)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await getAiModelScenariosApi()
      hydrate(response)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载 AI 配置失败。')
    } finally {
      setLoading(false)
    }
  }, [hydrate])

  useEffect(() => {
    void load()
  }, [load])

  const quizScene: AiSceneBinding | null = useMemo(() => {
    const scenes = rawResponse?.scenes ?? rawResponse?.scenarios ?? []
    return scenes.find((scene) => scene.key === QUIZ_SCENE_KEY) ?? null
  }, [rawResponse])

  const visibleProviders: AiProviderSettings[] = useMemo(
    () => (rawResponse?.providers ?? []).filter((provider) => provider.is_custom || provider.has_api_key),
    [rawResponse],
  )

  const visibleProviderKeys = useMemo(
    () => new Set(visibleProviders.map((provider) => provider.key)),
    [visibleProviders],
  )

  const availableModels: AiModelCatalogItem[] = useMemo(
    () =>
      (quizScene?.available_models ?? []).filter(
        (model) =>
          visibleProviderKeys.has(model.provider) ||
          (model.provider === 'qwen' && visibleProviderKeys.has('dashscope')),
      ),
    [quizScene, visibleProviderKeys],
  )

  const selectedModel = useMemo(
    () => availableModels.find((model) => model.key === selectedModelKey) ?? null,
    [availableModels, selectedModelKey],
  )

  const selectedModelConfigured = useMemo(() => {
    if (!selectedModel) return false
    const providerKey = selectedModel.provider === 'qwen' ? 'dashscope' : selectedModel.provider
    const provider = visibleProviders.find((item) => item.key === providerKey)
    return Boolean(provider && isQuizProviderConfigured(provider))
  }, [selectedModel, visibleProviders])

  const modelsByProvider = useMemo(() => {
    const grouped: Record<string, AiModelCatalogItem[]> = {}
    for (const model of rawResponse?.models ?? []) {
      const key = model.provider === 'qwen' ? 'dashscope' : model.provider
      if (!grouped[key]) grouped[key] = []
      grouped[key].push(model)
    }
    return grouped
  }, [rawResponse])

  const isDirtyQuizConfig = useMemo(() => {
    if (!selectedModelKey) return false
    const savedModel = quizScene?.effective_model ?? ''
    const savedThinking = Boolean(quizScene?.effective_thinking_enabled)
    const savedEffort = quizScene?.reasoning_effort ?? 'default'
    return (
      selectedModelKey !== savedModel ||
      thinkingEnabled !== savedThinking ||
      reasoningEffort !== savedEffort
    )
  }, [quizScene, reasoningEffort, selectedModelKey, thinkingEnabled])

  const handleSaveQuizConfig = useCallback(async () => {
    if (!selectedModelKey) {
      toast.error('请先选择模型。')
      return
    }
    const normalizedEffort = normalizeQuizReasoningEffort(
      selectedModel?.api_model ?? selectedModelKey,
      reasoningEffort,
    )
    try {
      await withSaving('quiz:save', async () => {
        const response = await updateAiModelScenariosApi({
          scene_updates: {
            [QUIZ_SCENE_KEY]: {
              default_model: selectedModelKey,
              default_thinking_enabled: selectedModel?.supports_thinking ? thinkingEnabled : false,
              reasoning_effort: normalizedEffort,
            },
          },
        })
        hydrate(response)
      })
      toast.success('已保存')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败。')
    }
  }, [hydrate, reasoningEffort, selectedModel, selectedModelKey, thinkingEnabled, withSaving])

  const handleTestSelectedModel = useCallback(async () => {
    if (!selectedModelKey) {
      toast.error('请先选择模型。')
      return
    }
    try {
      const result = await withSaving('quiz:test', () => testAiModelApi(selectedModelKey))
      if (result.ok) {
        toast.success(`连接成功（${result.latency_ms}ms）`)
      } else {
        toast.error(result.error || '连接测试失败。')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '连接测试失败。')
    }
  }, [selectedModelKey, withSaving])

  const handleCreateProvider = useCallback(
    async (draft: ProviderDraft) => {
      const label = draft.label.trim()
      const baseUrl = draft.baseUrl.trim()
      if (!label || !baseUrl) {
        toast.error('请填写名称和 Base URL。')
        return false
      }
      const key = buildCustomProviderKey(label)
      try {
        await withSaving('provider:create', async () => {
          const response = await updateAiModelScenariosApi({
            provider_updates: {
              [key]: {
                label,
                protocol: draft.protocol,
                base_url: baseUrl,
                api_key: draft.apiKeyInput.trim(),
              },
            },
          })
          hydrate(response)
        })
        toast.success(`已添加 ${label}`)
        return true
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '添加服务商失败。')
        return false
      }
    },
    [hydrate, withSaving],
  )

  const handleSaveProvider = useCallback(
    async (providerKey: string) => {
      const draft = providerDrafts[providerKey]
      const provider = visibleProviders.find((item) => item.key === providerKey)
      if (!draft || !provider) return
      const payload: {
        base_url: string
        label?: string
        protocol?: 'openai' | 'gemini'
        api_key?: string
      } = {
        base_url: draft.baseUrl.trim(),
      }
      if (provider.is_custom) {
        payload.label = draft.label.trim()
        payload.protocol = draft.protocol
      }
      if (draft.apiKeyInput.trim()) {
        payload.api_key = draft.apiKeyInput.trim()
      }
      try {
        await withSaving(`provider:save:${providerKey}`, async () => {
          const response = await updateAiModelScenariosApi({
            provider_updates: { [providerKey]: payload },
          })
          hydrate(response)
        })
        toast.success(`已保存 ${draft.label.trim() || provider.label}`)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '保存服务商失败。')
      }
    },
    [hydrate, providerDrafts, visibleProviders, withSaving],
  )

  const handleClearProviderKey = useCallback(
    async (providerKey: string) => {
      const provider = visibleProviders.find((item) => item.key === providerKey)
      if (!provider) return
      const confirmed = await appConfirm(
        `清空「${provider.label}」的 API Key？`,
        { title: '清空密钥', confirmText: '清空', tone: 'danger' },
      )
      if (!confirmed) return
      try {
        await withSaving(`provider:clear:${providerKey}`, async () => {
          const response = await updateAiModelScenariosApi({
            provider_updates: { [providerKey]: { api_key: '' } },
          })
          hydrate(response)
        })
        toast.success('已清空密钥')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '清空密钥失败。')
      }
    },
    [hydrate, visibleProviders, withSaving],
  )

  const handleDeleteProvider = useCallback(
    async (providerKey: string) => {
      const provider = visibleProviders.find((item) => item.key === providerKey)
      if (!provider || !provider.is_custom) return
      const confirmed = await appConfirm(
        `删除服务商「${provider.label}」及其已添加的模型？`,
        { title: '删除服务商', confirmText: '删除', tone: 'danger' },
      )
      if (!confirmed) return
      try {
        await withSaving(`provider:delete:${providerKey}`, async () => {
          const providerModels = modelsByProvider[providerKey] ?? []
          for (const model of providerModels) {
            await deleteAiModelApi(model.key)
          }
          const response = await updateAiModelScenariosApi({
            provider_updates: { [providerKey]: { delete: true } },
          })
          hydrate(response)
        })
        toast.success(`已删除 ${provider.label}`)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '删除服务商失败。')
      }
    },
    [hydrate, modelsByProvider, visibleProviders, withSaving],
  )

  const handleDiscoverModels = useCallback(
    async (providerKey: string) => {
      try {
        const result = await withSaving(`provider:discover:${providerKey}`, () =>
          discoverAiProviderModelsApi(providerKey),
        )
        setDiscoveredModels((current) => ({ ...current, [providerKey]: result.items }))
        setDiscoveryErrors((current) => {
          const next = { ...current }
          delete next[providerKey]
          return next
        })
        if (result.items.length === 0) {
          toast.info('未拉取到模型，可手动输入模型 ID 添加。')
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '拉取模型失败。'
        setDiscoveryErrors((current) => ({ ...current, [providerKey]: message }))
        toast.error(message)
      }
    },
    [withSaving],
  )

  const handleAddModel = useCallback(
    async (providerKey: string, modelId: string, displayName?: string) => {
      const trimmedId = modelId.trim()
      if (!trimmedId) return
      const provider = visibleProviders.find((item) => item.key === providerKey)
      const key = provider?.is_custom ? `${providerKey}:${trimmedId}` : trimmedId
      try {
        const response = await withSaving(`model:add:${providerKey}:${trimmedId}`, () =>
          createOrUpdateAiModelApi({
            key,
            api_model: trimmedId,
            display_name: displayName?.trim() || trimmedId,
            provider: providerKey,
            model_type: 'llm',
            has_vision: true,
            supports_thinking: true,
            supports_temperature: true,
          }),
        )
        hydrate(response)
        if (!selectedModelKey) {
          setSelectedModelKey(key)
        }
        toast.success(`已添加模型 ${displayName?.trim() || trimmedId}`)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '添加模型失败。')
      }
    },
    [hydrate, selectedModelKey, visibleProviders, withSaving],
  )

  const handleDeleteModel = useCallback(
    async (modelKey: string) => {
      try {
        const released = await withSaving(`model:delete:${modelKey}`, async () => {
          const response = await deleteAiModelApi(modelKey)
          hydrate(response)
          return response.released ?? []
        })
        if (modelKey === selectedModelKey) setSelectedModelKey('')
        toast.success(
          released.length
            ? `已移除模型，${released.join('、')}改回未配置，请重新选择模型`
            : '已移除模型',
        )
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '移除模型失败。')
      }
    },
    [hydrate, selectedModelKey, withSaving],
  )

  const handleTestProvider = useCallback(
    async (providerKey: string) => {
      try {
        const result = await withSaving(`provider:test:${providerKey}`, () =>
          testAiProviderApi(providerKey),
        )
        if (result.ok) {
          toast.success(`连接成功（${result.model} · ${result.latency_ms}ms）`)
        } else {
          toast.error(result.error || '连接测试失败。')
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '连接测试失败。')
      }
    },
    [withSaving],
  )

  return {
    loading,
    error,
    reload: load,
    quizScene,
    visibleProviders,
    availableModels,
    modelsByProvider,
    selectedModelKey,
    setSelectedModelKey,
    selectedModel,
    selectedModelConfigured,
    thinkingEnabled,
    setThinkingEnabled,
    reasoningEffort,
    setReasoningEffort,
    isDirtyQuizConfig,
    providerDrafts,
    setProviderDrafts,
    discoveredModels,
    discoveryErrors,
    savingKeys,
    handleSaveQuizConfig,
    handleTestSelectedModel,
    handleCreateProvider,
    handleSaveProvider,
    handleClearProviderKey,
    handleDeleteProvider,
    handleDiscoverModels,
    handleAddModel,
    handleDeleteModel,
    handleTestProvider,
  }
}
