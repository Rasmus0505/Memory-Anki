import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { getAiSettingsApi } from '@/modules/settings/public'
import type { AiEffort, AiRouteOption, AiRouteRef, AiSettings } from '@/shared/api/contracts'

/**
 * 「AI 问」里临时选的模型、思考程度和回答风格。只存在这台设备上；没选过就跟设置里的默认。
 * 选的线路被删掉/停用了，自动回到默认，不会报错。
 */
export type QuizAiStyle = 'concise' | 'balanced' | 'detailed'

interface Choice {
  route: AiRouteRef | null
  effort: AiEffort | null
  style: QuizAiStyle
}

const STORAGE_KEY = 'memory_anki.quiz_ai_choice.v1'
const EFFORTS: readonly string[] = ['off', 'low', 'medium', 'high']
const STYLES: readonly string[] = ['concise', 'balanced', 'detailed']

function readChoice(): Choice {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') as Partial<Choice>
    const route = raw.route && raw.route.provider_id && raw.route.key_id && raw.route.model ? raw.route : null
    return {
      route,
      effort: raw.effort && EFFORTS.includes(raw.effort) ? raw.effort : null,
      style: raw.style && STYLES.includes(raw.style) ? raw.style : 'balanced',
    }
  } catch {
    return { route: null, effort: null, style: 'balanced' }
  }
}

let choice: Choice = typeof window === 'undefined' ? { route: null, effort: null, style: 'balanced' } : readChoice()
let settings: AiSettings | null = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()
// useSyncExternalStore needs a stable snapshot object that changes only on update.
let snapshot = { choice, settings }

function emit() {
  snapshot = { choice, settings }
  listeners.forEach((listener) => listener())
}

function setChoice(next: Partial<Choice>) {
  choice = { ...choice, ...next }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choice))
  } catch {
    // 存不下就只在本次有效
  }
  emit()
}

export function refreshQuizAiSettings(): Promise<void> {
  loading ??= getAiSettingsApi()
    .then((next) => { settings = next })
    .catch(() => undefined)
    .finally(() => { loading = null; emit() })
  return loading
}

const sameRoute = (a: AiRouteRef | null, b: AiRouteRef) =>
  a != null && a.provider_id === b.provider_id && a.key_id === b.key_id && a.model === b.model

/** 当前生效的线路：选的 → 默认。 */
export function activeRoute(all: AiSettings | null, picked: AiRouteRef | null): AiRouteOption | null {
  const routes = all?.routes ?? []
  return routes.find((r) => sameRoute(picked, r)) ?? routes.find((r) => r.is_default) ?? routes[0] ?? null
}

/** 发给服务器的选择：只发用户真的改过的，其余让服务器用默认。 */
export function quizAiChoiceBody(): { route?: AiRouteRef; effort?: AiEffort; style: QuizAiStyle } {
  const picked = choice.route && activeRoute(settings, choice.route) && sameRoute(choice.route, activeRoute(settings, choice.route)!) ? choice.route : null
  return {
    ...(picked ? { route: picked } : {}),
    ...(choice.effort ? { effort: choice.effort } : {}),
    style: choice.style,
  }
}

export function useQuizAiChoice() {
  const current = useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => snapshot,
  )
  useEffect(() => { void refreshQuizAiSettings() }, [])
  const route = activeRoute(current.settings, current.choice.route)
  const effort: AiEffort = current.choice.effort ?? current.settings?.default_effort ?? 'off'
  return {
    settings: current.settings,
    route,
    effort,
    style: current.choice.style,
    pickRoute: useCallback((next: AiRouteRef) => setChoice({ route: { provider_id: next.provider_id, key_id: next.key_id, model: next.model } }), []),
    pickEffort: useCallback((next: AiEffort) => setChoice({ effort: next }), []),
    pickStyle: useCallback((next: QuizAiStyle) => setChoice({ style: next }), []),
  }
}
