import { useCallback, useEffect, useState } from 'react'
import { getAiModelScenariosApi } from '@/modules/settings/domain/preferences-entity/api'
import type {
  AiModelSettingsResponse,
  AiProviderSettings,
  AiReasoningEffort,
  AiRuntimeOptions,
} from '@/shared/api/contracts'

export const QUIZ_REMEDIATION_SCENE_KEY = 'quiz_remediation'

export interface SavedQuizAiConfig {
  options: AiRuntimeOptions
  effort: AiReasoningEffort
  label: string
}

const EFFORT_LABELS: Record<Exclude<AiReasoningEffort, 'default'>, string> = {
  low: '低',
  medium: '中',
  high: '高',
}

export function isGemini3ProModel(modelKeyOrApiId: string | null | undefined): boolean {
  const normalized = (modelKeyOrApiId ?? '').toLowerCase()
  return normalized.includes('gemini-3') && normalized.includes('pro')
}

export function normalizeQuizReasoningEffort(
  modelKeyOrApiId: string | null | undefined,
  effort: AiReasoningEffort | null | undefined,
): AiReasoningEffort {
  const resolved: AiReasoningEffort = effort ?? 'default'
  if (isGemini3ProModel(modelKeyOrApiId) && resolved === 'medium') {
    return 'high'
  }
  return resolved
}

export function isQuizProviderConfigured(provider: AiProviderSettings): boolean {
  return Boolean(provider.has_api_key)
}

export function resolveSavedQuizAiConfig(
  response: AiModelSettingsResponse,
): SavedQuizAiConfig | null {
  const scenes = response.scenes ?? response.scenarios ?? []
  const quizScene = scenes.find((scene) => scene.key === QUIZ_REMEDIATION_SCENE_KEY)
  if (!quizScene) return null

  const configuredProviders = new Set(
    (response.providers ?? [])
      .filter(isQuizProviderConfigured)
      .map((provider) => provider.key),
  )
  const model = quizScene.available_models.find(
    (item) =>
      item.key === quizScene.effective_model &&
      (configuredProviders.has(item.provider) ||
        (item.provider === 'qwen' && configuredProviders.has('dashscope'))),
  )
  if (!model) return null

  const thinkingEnabled = model.supports_thinking ? Boolean(quizScene.effective_thinking_enabled) : false
  const effort: AiReasoningEffort = thinkingEnabled
    ? normalizeQuizReasoningEffort(model.api_model ?? model.key, quizScene.reasoning_effort)
    : 'default'
  const modelName = model.display_name || model.api_model || model.key
  const label = effort === 'default' ? modelName : `${modelName} · 思考 ${EFFORT_LABELS[effort]}`

  return {
    options: {
      model: model.key,
      protocol: model.protocol ?? 'openai',
      thinking_enabled: thinkingEnabled,
    },
    effort,
    label,
  }
}

export function useSavedQuizAiConfig(enabled: boolean) {
  const [config, setConfig] = useState<SavedQuizAiConfig | null>(null)
  const [loading, setLoading] = useState(false)

  const reload = useCallback(async (): Promise<SavedQuizAiConfig | null> => {
    setLoading(true)
    try {
      const response = await getAiModelScenariosApi()
      const resolved = resolveSavedQuizAiConfig(response)
      setConfig(resolved)
      return resolved
    } catch {
      setConfig(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void reload()
  }, [enabled, reload])

  return { config, loading, reload }
}
