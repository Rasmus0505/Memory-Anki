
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
  /** 简答自评：提交后对照要点灯自己判（记住了 = 对，有点模糊 / 忘了 = 错）。 */
  selfRating?: 'remembered' | 'fuzzy' | 'forgot'
  skipped?: boolean
  rating?: number
  /** 诚实键（学习引擎）：作答前按「不会」= unknown；答对后按「蒙的」= guess。引擎据此不给记忆加分。 */
  honest?: 'guess' | 'unknown'
  /** 第一次动手（选第一个选项 / 敲第一个字）前的犹豫时长。 */
  hesitation_ms?: number
  /** 判定前撤掉已选选项的次数（改主意）。 */
  changes?: number
}
