import { useCallback, useEffect, useState } from 'react'
import { getAiSettingsApi } from '@/modules/settings/domain/preferences-entity/api'
import type { AiReasoningEffort, AiRouteRef, AiRuntimeOptions } from '@/shared/api/contracts'
import { useAiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import { lastAiGenerateChoice, requestAiGenerateConfirm } from './aiGenerateConfirm'

/**
 * 刷题流 AI（补漏/预习出题）用的模型。`config` 只回答「配好了没有」和显示用的名字；
 * 真正出题前调用 `confirm()`：确认过一次的模型会记住，之后直接用、不再弹窗；
 * 还没确认过（或记住的模型已经删了）才弹窗选模型和思考程度。`ask: true` 强制弹窗（「换模型」）。
 * 返回带 `options.route` / `effort` 的配置；没配置或点了取消返回 null（什么都不生成）。
 */
export interface SavedQuizAiConfig {
  options: AiRuntimeOptions
  effort: AiReasoningEffort
  label: string
}

export interface QuizAiConfirmOptions {
  /** 强制弹窗（换模型） */
  ask?: boolean
  /** 自动触发：弹窗里多一个「改用复制 / 导入」 */
  onSwitchToManual?: () => void
}

const sameRoute = (a: AiRouteRef, b: AiRouteRef) => a.provider_id === b.provider_id && a.key_id === b.key_id && a.model === b.model

export function useSavedQuizAiConfig(enabled: boolean) {
  const [config, setConfig] = useState<SavedQuizAiConfig | null>(null)
  const [loading, setLoading] = useState(false)
  const [routes, setRoutes] = useState<AiRouteRef[]>([])
  const [prefs] = useAiRemediationPrefs()

  const reload = useCallback(async (): Promise<SavedQuizAiConfig | null> => {
    setLoading(true)
    try {
      const settings = await getAiSettingsApi()
      setRoutes(settings.routes ?? [])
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

  const confirm = useCallback(async (purpose: string, options?: QuizAiConfirmOptions): Promise<SavedQuizAiConfig | null> => {
    let available: AiRouteRef[] = []
    let saved: SavedQuizAiConfig | null
    try {
      const settings = await getAiSettingsApi()
      available = settings.routes ?? []
      setRoutes(available)
      saved = settings.configured ? { options: {}, effort: 'default', label: settings.model } : null
      setConfig(saved)
    } catch {
      saved = null
    }
    if (!saved) return null
    const remembered = lastAiGenerateChoice()
    const usable = remembered?.route && available.some((route) => sameRoute(route, remembered.route!)) ? remembered : null
    const choice = !options?.ask && usable
      ? usable
      : await requestAiGenerateConfirm({ purpose, onSwitchToManual: options?.onSwitchToManual })
    if (!choice) return null
    return {
      options: { route: choice.route },
      effort: choice.effort,
      label: choice.route?.model ?? saved.label,
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void reload()
  }, [enabled, reload])

  /** 自动出题会用的模型（已确认过且还在）；没有时为 null，第一次出题会弹窗。 */
  const rememberedRoute = prefs.aiRoute
  const rememberedValid = rememberedRoute && routes.some((route) => sameRoute(route, rememberedRoute))
    ? { route: rememberedRoute, effort: prefs.aiEffort ?? 'off' }
    : null

  return { config, loading, reload, confirm, remembered: rememberedValid }
}
