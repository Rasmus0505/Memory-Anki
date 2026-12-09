import type { QuizFlowEvent } from './types'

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
