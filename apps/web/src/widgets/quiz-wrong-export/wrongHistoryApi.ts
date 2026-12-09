import { request } from '@/shared/api/http'
import type { WrongAttemptRecord } from './remediationPrompts'

/**
 * 拉这些题最近几次做错的记录，出题时给 AI 当上下文。
 *
 * 失败就静默返回空——历史只是加分项，拿不到不该拦住出题。
 */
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
