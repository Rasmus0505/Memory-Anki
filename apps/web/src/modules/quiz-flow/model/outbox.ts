import type { QuizFlowEvent } from './types'

/**
 * 离线发件箱：只存"还没送达服务器的事件"，不存第二份进度。
 * 刷新、断网、切后台都不会丢；送达后立刻删除。事件编号唯一，重发无害。
 */
const PREFIX = 'quiz-flow:outbox:'

export function readOutbox(roundId: string): QuizFlowEvent[] {
  try {
    const raw = window.localStorage.getItem(PREFIX + roundId)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as QuizFlowEvent[]) : []
  } catch {
    return []
  }
}

export function writeOutbox(roundId: string, events: readonly QuizFlowEvent[]) {
  try {
    if (events.length) window.localStorage.setItem(PREFIX + roundId, JSON.stringify(events))
    else window.localStorage.removeItem(PREFIX + roundId)
  } catch {
    // 存储满或被禁用：事件仍在内存里，下次送达即可
  }
}

export function newEventId() {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `c-${random}`
}
