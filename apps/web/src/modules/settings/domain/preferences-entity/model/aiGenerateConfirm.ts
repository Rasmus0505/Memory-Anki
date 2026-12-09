import { useSyncExternalStore } from 'react'
import type { AiEffort, AiRouteRef } from '@/shared/api/contracts'
import { readAiRemediationPrefs, writeAiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'

export interface AiGenerateChoice {
  route: AiRouteRef | null
  effort: AiEffort
}

export interface AiGenerateRequest {
  /** 弹窗里一句话说清楚这次要生成什么，例如「R1 补漏题」。 */
  purpose: string
  /** 自动触发的出题：弹窗里多给一个「改用复制 / 导入」，点了就不再自动出题。 */
  onSwitchToManual?: () => void
}

interface Pending extends AiGenerateRequest {
  resolve: (choice: AiGenerateChoice | null) => void
}

let pending: Pending | null = null
let shared: Promise<AiGenerateChoice | null> | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function requestAiGenerateConfirm(request: AiGenerateRequest): Promise<AiGenerateChoice | null> {
  if (shared) return shared
  shared = new Promise<AiGenerateChoice | null>((resolve) => {
    pending = {
      ...request,
      resolve: (choice) => {
        if (choice) rememberAiGenerateChoice(choice)
        pending = null
        shared = null
        emit()
        resolve(choice)
      },
    }
    emit()
  })
  return shared
}

export function settleAiGenerateConfirm(choice: AiGenerateChoice | null) {
  pending?.resolve(choice)
}

/** 弹窗里点「改用复制 / 导入」：先切方式，再按取消处理。 */
export function switchPendingToManual() {
  const current = pending
  if (!current) return
  current.onSwitchToManual?.()
  current.resolve(null)
}

/** 上次确认过的选择（没有就是 null）。 */
export function lastAiGenerateChoice(): AiGenerateChoice | null {
  const prefs = readAiRemediationPrefs()
  return prefs.aiRoute ? { route: prefs.aiRoute, effort: prefs.aiEffort ?? 'off' } : null
}

export function rememberAiGenerateChoice(choice: AiGenerateChoice) {
  const prefs = readAiRemediationPrefs()
  const same = JSON.stringify(prefs.aiRoute) === JSON.stringify(choice.route) && prefs.aiEffort === choice.effort
  if (!same) writeAiRemediationPrefs({ aiRoute: choice.route, aiEffort: choice.effort })
}

export function usePendingAiGenerate(): AiGenerateRequest | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => pending,
  )
}
