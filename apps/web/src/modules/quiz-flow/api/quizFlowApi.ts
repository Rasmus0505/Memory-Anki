import { request } from '@/shared/api/http'
import type {
  QuizFlowEvent,
  QuizFlowEventsResponse,
  QuizFlowHistoryItem,
  QuizFlowUnitRatingChange,
  QuizFlowSession,
  QuizFlowSettings,
  QuizPoolSettings,
} from '../model/types'

export function getQuizFlowSessionApi(workspace = 'primary') {
  return request<QuizFlowSession>(`/quiz-flow/session?workspace=${encodeURIComponent(workspace)}`)
}

export function postQuizFlowEventsApi(roundId: string, events: QuizFlowEvent[], device: string) {
  return request<QuizFlowEventsResponse>(`/quiz-flow/rounds/${encodeURIComponent(roundId)}/events`, {
    method: 'POST',
    body: JSON.stringify({ events, device }),
  })
}

export function putQuizFlowSettingsApi(
  roundId: string,
  patch: { quiz?: Partial<QuizPoolSettings>; flow?: Partial<QuizFlowSettings> },
) {
  // 改了评分规则时，服务器会顺带改写已做完单元的排期，结果放在 unit_ratings 里。
  return request<QuizFlowSession & { unit_ratings?: QuizFlowUnitRatingChange[] }>(`/quiz-flow/rounds/${encodeURIComponent(roundId)}/settings`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
}

export function startNextQuizFlowRoundApi(workspace = 'primary', carryRemediation?: unknown) {
  return request<QuizFlowSession>('/quiz-flow/rounds', {
    method: 'POST',
    body: JSON.stringify({ workspace, carry_remediation: carryRemediation ?? null }),
  })
}

export function getQuizFlowHistoryApi(workspace = 'primary') {
  return request<{ items: QuizFlowHistoryItem[] }>(
    `/quiz-flow/history?workspace=${encodeURIComponent(workspace)}`,
  )
}

export function rateQuizFlowUnitApi(roundId: string, unitId: string, rating: number) {
  return request<{ change: { unit_id: string; rating: number; due_date?: string } | null; flow: Record<string, unknown> }>(
    `/quiz-flow/rounds/${encodeURIComponent(roundId)}/unit-rating`,
    { method: 'POST', body: JSON.stringify({ unit_id: unitId, rating }) },
  )
}
