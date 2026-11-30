import type { QuizFlowSnapshot, QuizFlowStore } from '@/modules/quiz-flow/public'

export function RemediationStage({
  wrongQuestionIds,
  onBackToMain,
}: {
  store: QuizFlowStore
  snapshot: QuizFlowSnapshot
  wrongQuestionIds: number[]
  onBackToMain: () => void
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[22px] border border-qf-border text-qf-muted">
      <p>本轮错题 {wrongQuestionIds.length} 道</p>
      <button type="button" onClick={onBackToMain} className="text-sm text-qf-sky">回到真题</button>
    </div>
  )
}
