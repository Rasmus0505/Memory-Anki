import { useSyncExternalStore } from 'react'
import type { AiEffort, AiRouteRef } from '@/shared/api/contracts'

/**
 * 每次让 AI 生成补漏/预习题之前，都要先弹窗确认一次「用哪个模型、思考多深」。
 * 这里只管排队和结果：谁要生成就 await requestAiGenerateConfirm()，用户点「确认生成」才继续，点取消就是 null。
 * 同时有好几处想生成（例如连着答错）时共用同一个弹窗，不会叠好几层。
 */
export interface AiGenerateChoice {
  route: AiRouteRef | null
  effort: AiEffort
}

export interface AiGenerateRequest {
  /** 弹窗里一句话说清楚这次要生成什么，例如「R1 补漏题」。 */
  purpose: string
}

interface Pending extends AiGenerateRequest {
  resolve: (choice: AiGenerateChoice | null) => void
}

let pending: Pending | null = null
let shared: Promise<AiGenerateChoice | null> | null = null
// 上一次确认的选择：只用来当弹窗里的默认选中项，不会跳过确认。
let lastChoice: AiGenerateChoice | null = null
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
        if (choice) lastChoice = choice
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

export function lastAiGenerateChoice() {
  return lastChoice
}

export function usePendingAiGenerate(): AiGenerateRequest | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => pending,
  )
}
