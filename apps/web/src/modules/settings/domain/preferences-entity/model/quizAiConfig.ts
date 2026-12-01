import { useCallback, useEffect, useState } from 'react'
import { getAiSettingsApi } from '@/modules/settings/domain/preferences-entity/api'
import type { AiReasoningEffort, AiRuntimeOptions } from '@/shared/api/contracts'

/**
 * 刷题流 AI（补漏/预习出题）用的模型。只有一个模型（设置 → AI），这里只回答
 * 「配好了没有」和显示用的名字；callers keep passing `options` / `effort`, which the
 * server no longer needs (it always uses the one configured model).
 */
export interface SavedQuizAiConfig {
  options: AiRuntimeOptions
  effort: AiReasoningEffort
  label: string
}

export function useSavedQuizAiConfig(enabled: boolean) {
  const [config, setConfig] = useState<SavedQuizAiConfig | null>(null)
  const [loading, setLoading] = useState(false)

  const reload = useCallback(async (): Promise<SavedQuizAiConfig | null> => {
    setLoading(true)
    try {
      const settings = await getAiSettingsApi()
      const resolved = settings.configured
        ? { options: {}, effort: 'default' as const, label: settings.model }
        : null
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
