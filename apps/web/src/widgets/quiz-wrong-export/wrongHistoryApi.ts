import { request } from '@/shared/api/http'
import type { WrongAttemptRecord } from './remediationPrompts'

export async function fetchWrongHistory(
  questionIds: readonly number[],
  limitPerQuestion = 3,
): Promise<Record<string, WrongAttemptRecord[]>> {
  const ids = questionIds.filter((id) => Number.isInteger(id) && id > 0)
  if (!ids.length) return {}
  try {
    const body = await request<{ history?: Record<string, WrongAttemptRecord[]> }>(
      '/quiz-remediation/wrong-history',
      {
        method: 'POST',
        body: JSON.stringify({ question_ids: ids, limit_per_question: limitPerQuestion }),
        persistence: false,
      },
    )
    return body.history ?? {}
  } catch {
    return {}
  }
}
