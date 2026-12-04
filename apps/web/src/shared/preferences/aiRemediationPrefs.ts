import { useSyncExternalStore } from 'react'
import type { AiEffort, AiRouteRef } from '@/shared/api/contracts'
import { onAppEvent } from '@/shared/events/appEvents'
import {
  CLIENT_PREFERENCES_UPDATED_EVENT,
  getClientPreferenceCacheStatus,
  hasLoadedClientPreferences,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'

export type AiRemediationMode = 'manual' | 'automatic'
export type AiRemediationTriggerTiming = 'background' | 'blocking' | 'after_round'
export type AiRemediationPlacement = 'random_interleave' | 'remediation_block'
export type AiRemediationEscalation = 'confirm' | 'until_all_correct'
export type AiRemediationBatchMode = 'all' | 'count' | 'percent'

/**
 * 补漏方式（全应用只有这一份，跨轮次、跨设备沿用）：刷题流每一轮的补漏设置从这里来，
 * 在任何地方改了都写回这里。`aiRoute` / `aiEffort` 是上次确认过的出题模型：记住后自动出题不再弹窗。
 */
export interface AiRemediationPrefs {
  mode: AiRemediationMode
  triggerTiming: AiRemediationTriggerTiming
  placement: AiRemediationPlacement
  escalation: AiRemediationEscalation
  batchMode: AiRemediationBatchMode
  batchValue: number
  aiRoute: AiRouteRef | null
  aiEffort: AiEffort | null
}

export const DEFAULT_AI_REMEDIATION_PREFS: AiRemediationPrefs = {
  mode: 'manual',
  triggerTiming: 'background',
  placement: 'remediation_block',
  escalation: 'confirm',
  batchMode: 'all',
  batchValue: 30,
  aiRoute: null,
  aiEffort: null,
}

export const AI_REMEDIATION_MAX_AUTO_ROUND = 5

export const AI_REMEDIATION_PREFS_STORAGE_KEY = 'memory_anki.ai_remediation_prefs.v1'
const STORAGE_KEY = AI_REMEDIATION_PREFS_STORAGE_KEY

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export function sanitizeAiRemediationPrefs(
  raw: Partial<AiRemediationPrefs> | null | undefined,
): AiRemediationPrefs {
  const input = raw ?? {}
  const mode: AiRemediationMode = input.mode === 'automatic' ? 'automatic' : 'manual'
  const triggerTiming: AiRemediationTriggerTiming =
    input.triggerTiming === 'blocking' || input.triggerTiming === 'after_round'
      ? input.triggerTiming
      : 'background'
  const placement: AiRemediationPlacement =
    input.placement === 'random_interleave' ? 'random_interleave' : 'remediation_block'
  const escalation: AiRemediationEscalation =
    input.escalation === 'until_all_correct' ? 'until_all_correct' : 'confirm'
  const batchMode: AiRemediationBatchMode =
    input.batchMode === 'count' || input.batchMode === 'percent' ? input.batchMode : 'all'
  const rawValue = Number(input.batchValue)
  const batchValue = Number.isFinite(rawValue) && rawValue >= 1
    ? Math.min(Math.round(rawValue), batchMode === 'percent' ? 100 : 200)
    : batchMode === 'count' ? 5 : 30
  const route = input.aiRoute
  const aiRoute: AiRouteRef | null = route && typeof route === 'object'
    && typeof route.provider_id === 'string' && typeof route.key_id === 'string' && typeof route.model === 'string'
    ? { provider_id: route.provider_id, key_id: route.key_id, model: route.model }
    : null
  const aiEffort: AiEffort | null = input.aiEffort === 'off' || input.aiEffort === 'low' || input.aiEffort === 'medium' || input.aiEffort === 'high'
    ? input.aiEffort
    : null
  return { mode, triggerTiming, placement, escalation, batchMode, batchValue, aiRoute, aiEffort }
}

const listeners = new Set<() => void>()
let cachedRaw: string | null | undefined
let cachedSnapshot: AiRemediationPrefs = DEFAULT_AI_REMEDIATION_PREFS

function readRawFromStorage(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function readAiRemediationPrefs(): AiRemediationPrefs {
  if (hasLoadedClientPreferences()) {
    const cached = getClientPreferenceCacheStatus('ai_remediation_prefs', isRecord)
    if (cached.value) {
      const next = sanitizeAiRemediationPrefs(cached.value as Partial<AiRemediationPrefs>)
      const serialized = JSON.stringify(next)
      if (serialized !== cachedRaw) {
        cachedRaw = serialized
        cachedSnapshot = next
      }
      return cachedSnapshot
    }
  }
  const raw = readRawFromStorage()
  if (raw === cachedRaw) return cachedSnapshot
  cachedRaw = raw
  if (!raw) {
    cachedSnapshot = DEFAULT_AI_REMEDIATION_PREFS
    return cachedSnapshot
  }
  try {
    cachedSnapshot = sanitizeAiRemediationPrefs(JSON.parse(raw) as Partial<AiRemediationPrefs>)
  } catch {
    cachedSnapshot = DEFAULT_AI_REMEDIATION_PREFS
  }
  return cachedSnapshot
}

export function writeAiRemediationPrefs(
  patch: Partial<AiRemediationPrefs>,
): AiRemediationPrefs {
  const current = readAiRemediationPrefs()
  const next = sanitizeAiRemediationPrefs({ ...current, ...patch })
  const serialized = JSON.stringify(next)
  cachedRaw = serialized
  cachedSnapshot = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized)
    } catch {
      // Keep the in-memory snapshot usable when storage is blocked or full.
      cachedRaw = readRawFromStorage()
    }
  }
  void saveClientPreference('ai_remediation_prefs', next as unknown as Record<string, unknown>)
  for (const listener of listeners) listener()
  return next
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener)
    }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      cachedRaw = undefined
      listener()
    }
  }
  const offPrefs = onAppEvent(CLIENT_PREFERENCES_UPDATED_EVENT, (detail) => {
    if (detail && typeof detail === 'object' && !Object.prototype.hasOwnProperty.call(detail, 'ai_remediation_prefs')) {
      return
    }
    const next = readAiRemediationPrefs()
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage quota errors
    }
    listener()
  })
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    offPrefs()
    window.removeEventListener('storage', onStorage)
  }
}

export function useAiRemediationPrefs(): [
  AiRemediationPrefs,
  (patch: Partial<AiRemediationPrefs>) => AiRemediationPrefs,
] {
  const prefs = useSyncExternalStore(
    subscribe,
    readAiRemediationPrefs,
    () => DEFAULT_AI_REMEDIATION_PREFS,
  )
  return [prefs, writeAiRemediationPrefs]
}
