import { useCallback, useEffect, useState } from 'react'
import { getAiSettingsApi } from '@/modules/settings/domain/preferences-entity/api'
import type { AiReasoningEffort, AiRuntimeOptions } from '@/shared/api/contracts'
import { requestAiGenerateConfirm } from './aiGenerateConfirm'

/**
 * 刷题流 AI（补漏/预习出题）用的模型。`config` 只回答「配好了没有」和显示用的名字；
 * 真正出题前必须调用 `confirm()`：弹窗让你选模型和思考程度，点「确认生成」后才返回
 * 带 `options.route` / `effort` 的配置，点取消返回 null（什么都不生成）。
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

  /** 每次出题前的确认：没配置 → null；用户取消 → null；确认 → 这一次要用的配置。 */
  const confirm = useCallback(async (purpose: string): Promise<SavedQuizAiConfig | null> => {
    const saved = await reload()
    if (!saved) return null
    const choice = await requestAiGenerateConfirm({ purpose })
    if (!choice) return null
    return {
      options: { route: choice.route },
      effort: choice.effort,
      label: choice.route?.model ?? saved.label,
    }
  }, [reload])

  useEffect(() => {
    if (!enabled) return
    void reload()
  }, [enabled, reload])

  return { config, loading, reload, confirm }
}
