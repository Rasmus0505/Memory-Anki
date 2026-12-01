import type { PalaceShortAnswerFeedback } from '@/shared/api/contracts'

export interface QuizRuntimeState {
  resolved?: boolean
  correct?: boolean
  selectedOptionId?: string
  selectedOptionIds?: string[]
  trueFalseAnswer?: boolean
  blankInputs?: Record<string, string>
  submittedBlankIds?: string[]
  matchingPairs?: Record<string, string>
  selectedLeftId?: string | null
  orderingIds?: string[]
  categorizationAssignments?: Record<string, string>
  selectedCategorizationItemId?: string | null
  statementAnswers?: Record<string, boolean>
  clozeChoices?: Record<string, string>
  activeClozeBlankId?: string | null
  shortAnswerText?: string
  shortAnswerSubmitted?: boolean
  shortAnswerFeedback?: PalaceShortAnswerFeedback | null
  shortAnswerFeedbackLoading?: boolean
  /** 简答自评：提交后对照要点灯自己判（记住了 = 对，有点模糊 / 忘了 = 错）。 */
  selfRating?: 'remembered' | 'fuzzy' | 'forgot'
  skipped?: boolean
  /**
   * Legacy session field from the removed 4-level quiz rating.
   * Old overlay drafts may still carry it; new practice does not write it.
   */
  rating?: number
}
