import type { PalaceQuizQuestion } from '@/shared/api/contracts'

export const REVIEW_CONDENSED_SOURCE_KIND = 'review_condensed'/** Local bump before the attempt API returns authoritative counts. */
export function withOptimisticQuizAttempt(question: PalaceQuizQuestion, correct: boolean): PalaceQuizQuestion {
  const prevSignal = question.probe_signal
  const nextConsecutiveCorrect = correct ? (prevSignal?.consecutive_correct ?? 0) + 1 : 0
  return {
    ...question,
    attempt_count: question.attempt_count + 1,
    correct_count: correct ? question.correct_count + 1 : question.correct_count,
    incorrect_count: correct ? question.incorrect_count : question.incorrect_count + 1,
    probe_signal: prevSignal
      ? {...prevSignal, consecutive_correct: nextConsecutiveCorrect, last_is_correct: correct }
      : {
          consecutive_correct: nextConsecutiveCorrect,
          consecutive_fast_correct: correct ? 1 : 0,
          last_duration_ms: null,
          last_is_correct: correct,
          last_attempted_at: new Date().toISOString(),
        },
  }
}
