import { bankQuestionIdOf, type QuizAiAskTarget } from '@/widgets/quiz-ai-ask'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

/** 真题 stage: the question 「AI 问」 talks about — the inserted 补漏 question when one is showing. */
export function mainStageAiTarget(vm: QuizFlowWorkspaceModel): QuizAiAskTarget | null {
  const interlude = vm.interludeItem
  if (interlude) {
    return {
      question: interlude.question,
      state: vm.remediation.doc.states[interlude.question.id],
      palaceId: interlude.palaceId,
      palaceTitle: vm.remediation.palaceTitle(interlude.palaceId),
      bankQuestionId: null,
    }
  }
  const question = vm.current
  if (!question) return null
  const palaceId = question.palace_id ?? null
  return {
    question,
    state: vm.currentState,
    palaceId,
    palaceTitle: palaceId != null ? vm.palaceTitle.get(palaceId) ?? '' : '',
    bankQuestionId: bankQuestionIdOf(question),
  }
}
