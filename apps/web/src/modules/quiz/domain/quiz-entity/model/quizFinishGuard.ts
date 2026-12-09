import type { QuizRuntimeState } from './quizRuntime'

export interface UnfinishedQuizSummary {
  /** 第一道未完成题目的索引；全部完成时为 -1。 */
  firstOpenIndex: number
  /** 还有多少道题未完成。 */
  unfinishedCount: number
}

export function inspectUnfinishedQuiz(
  count: number,
  stateAt: (index: number) => QuizRuntimeState | undefined,
): UnfinishedQuizSummary {
  let firstOpenIndex = -1
  let unfinishedCount = 0
  for (let index = 0; index < count; index += 1) {
    if (!stateAt(index)?.resolved) {
      if (firstOpenIndex < 0) firstOpenIndex = index
      unfinishedCount += 1
    }
  }
  return { firstOpenIndex, unfinishedCount }
}

/**
 * 刷题底部「完成」按钮的统一文案与动作：
 * - 只要还有未完成题目：按钮提示剩余题数，点击跳到第一道未完成的题，不进入结算页。
 * - 若第一道未完成的题正是当前题（例如最后一题还没作答），给出明确提示而不是静默无反应。
 * - 全部题目完成后，才执行真正的结算 / 完成回调。
 */
export function resolveQuizFinishAction(options: {
  count: number
  currentIndex: number
  stateAt: (index: number) => QuizRuntimeState | undefined
  completeLabel: string
  onComplete: () => void
  onJump: (index: number) => void
  onNotify?: (message: string) => void
  /** 历史回看等只读模式允许直接完成，不拦截未做题。 */
  bypass?: boolean
}): {
  label: string
  hasUnfinished: boolean
  unfinishedCount: number
  firstOpenIndex: number
  onClick: () => void
} {
  if (options.bypass) {
    return {
      label: options.completeLabel,
      hasUnfinished: false,
      unfinishedCount: 0,
      firstOpenIndex: -1,
      onClick: options.onComplete,
    }
  }
  const { firstOpenIndex, unfinishedCount } = inspectUnfinishedQuiz(options.count, options.stateAt)
  if (firstOpenIndex >= 0) {
    return {
      label: `去未完成（剩 ${unfinishedCount} 题）`,
      hasUnfinished: true,
      unfinishedCount,
      firstOpenIndex,
      onClick: () => {
        if (firstOpenIndex === options.currentIndex) {
          options.onNotify?.(`当前第 ${firstOpenIndex + 1} 题还没作答，完成后再结算`)
          return
        }
        options.onJump(firstOpenIndex)
        options.onNotify?.(`还有 ${unfinishedCount} 题未做，已跳到第 ${firstOpenIndex + 1} 题`)
      },
    }
  }
  return {
    label: options.completeLabel,
    hasUnfinished: false,
    unfinishedCount: 0,
    firstOpenIndex: -1,
    onClick: options.onComplete,
  }
}
