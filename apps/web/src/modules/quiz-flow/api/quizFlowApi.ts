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

/**
 * 服务器只在 map.units 里发一份单元，宫殿里只带 unit_ids（体积减半）。
 * 这里按 id 把同一个单元对象挂回每座宫殿，界面代码照旧读 palace.units。
 */
export function hydrateQuizFlowSession<T extends QuizFlowSession>(session: T): T {
  const byId = new Map(session.map.units.map((unit) => [unit.unit_id, unit]))
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      for (const palace of chapter.palaces) {
        if (palace.unit_ids) palace.units = palace.unit_ids.flatMap((id) => byId.get(id) ?? [])
        else palace.units ??= []
      }
    }
  }
  return session
}

export async function getQuizFlowSessionApi(workspace = 'primary') {
  return hydrateQuizFlowSession(await request<QuizFlowSession>(`/quiz-flow/session?workspace=${encodeURIComponent(workspace)}`))
}

export function postQuizFlowEventsApi(roundId: string, events: QuizFlowEvent[], device: string) {
  return request<QuizFlowEventsResponse>(`/quiz-flow/rounds/${encodeURIComponent(roundId)}/events`, {
    method: 'POST',
    body: JSON.stringify({ events, device }),
  })
}

export async function putQuizFlowSettingsApi(
  roundId: string,
  patch: { quiz?: Partial<QuizPoolSettings>; flow?: Partial<QuizFlowSettings> },
) {
  // 改了评分规则时，服务器会顺带改写已做完单元的排期，结果放在 unit_ratings 里。
  return hydrateQuizFlowSession(await request<QuizFlowSession & { unit_ratings?: QuizFlowUnitRatingChange[] }>(`/quiz-flow/rounds/${encodeURIComponent(roundId)}/settings`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  }))
}

export async function startNextQuizFlowRoundApi(workspace = 'primary', carryRemediation?: unknown, expectedRoundId?: string) {
  return hydrateQuizFlowSession(await request<QuizFlowSession>('/quiz-flow/rounds', {
    method: 'POST',
    body: JSON.stringify({ workspace, carry_remediation: carryRemediation ?? null, expected_round_id: expectedRoundId ?? null }),
  }))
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
