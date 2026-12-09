/** Live wrong-question set for the active quiz-flow round (hits /api/v1/quiz-flow/wrong-questions). */
import { useSyncExternalStore } from 'react'
import { request } from '@/shared/api/http'

const WORKSPACE_POLL_MS = 20_000

let currentWrongIds: ReadonlySet<number> = new Set()
const listeners = new Set<() => void>()

function emit(nextIds: number[]) {
  const next = new Set(nextIds.filter((n) => Number.isFinite(n) && n > 0))
  if (next.size === currentWrongIds.size && [...next].every((id) => currentWrongIds.has(id))) {
    return
  }
  currentWrongIds = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useQuizFlowWrongQuestions(): ReadonlySet<number> {
  return useSyncExternalStore(subscribe, () => currentWrongIds, () => currentWrongIds)
}

export function startQuizFlowWrongStateSync(): () => void {
  let controller: AbortController | null = null
  let alive = true

  const refresh = () => {
    if (!alive) return
    controller?.abort()
    controller = new AbortController()
    void request<{ wrong_question_ids?: number[] }>('/quiz-flow/wrong-questions?workspace=primary', {
      signal: controller.signal,
    })
      .then((res) => {
        if (!alive) return
        emit(Array.isArray(res?.wrong_question_ids) ? res.wrong_question_ids : [])
      })
      .catch(() => undefined)
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible') refresh()
  }
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', onVisible)
  const poll = window.setInterval(onVisible, WORKSPACE_POLL_MS)
  refresh()

  return () => {
    alive = false
    controller?.abort()
    window.clearInterval(poll)
    window.removeEventListener('focus', refresh)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
