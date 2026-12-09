import { useMemo } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { useQuizFlowCharge } from '@/widgets/quiz-flow/shared-stage/flow-feedback/useQuizFlowCharge'
import { PwaQuizChargeBar } from '@/widgets/quiz-flow/shared-stage/pwa-feed/PwaQuizChargeBar'

/** 4–6 格一段的粘土进度条（沿用已定稿的刷题流反馈引擎）。 */
export function QuizFlowCharge({
  activeId,
  activeState,
  questionIds,
  states,
  roundId,
  size = 'roomy',
}: {
  size?: 'compact' | 'roomy'
  activeId: number | null
  activeState: QuizRuntimeState | undefined
  questionIds: readonly number[]
  states: Readonly<Record<string, QuizRuntimeState>>
  roundId: string
}) {
  const items = useMemo(() => questionIds.map((id) => ({ id })), [questionIds])
  const charge = useQuizFlowCharge({
    activeId,
    activeState,
    seedLists: [{ items, states: states as Readonly<Record<number, QuizRuntimeState>>, resetKey: `quiz-flow:${roundId}` }],
  })
  return (
    <div className="px-1">
      <PwaQuizChargeBar charge={charge.charge} burst={charge.burst} burstPhase={charge.burstPhase} size={size} />
    </div>
  )
}
