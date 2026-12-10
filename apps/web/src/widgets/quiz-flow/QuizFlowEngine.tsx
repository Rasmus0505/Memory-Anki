import { EngineStrip } from '@/modules/learning-engine/public'
import { useRouteResidency } from '@/shared/routing/RouteResidency'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

/** 当前题的引擎一行：作答前“为什么出这道”+「不会」，答完“答后瞬间”+「蒙的」。 */
export function QuizFlowEngineStrip({ vm, className }: { vm: QuizFlowWorkspaceModel; className?: string }) {
  const { current, currentState, snapshot, answering } = vm
  const { isActive } = useRouteResidency()
  if (!current || vm.interludeItem || vm.stage !== 'main') return null
  const engine = snapshot.session?.engine
  return (
    <EngineStrip
      key={current.id}
      className={className}
      tag={engine?.tags[String(current.id)] ?? null}
      moment={snapshot.moments.get(current.id) ?? null}
      resolved={currentState?.resolved === true}
      correct={currentState?.correct}
      honest={currentState?.honest ?? null}
      onUnknown={() => answering.markUnknown(current)}
      onGuess={(guess) => void answering.markGuess(current, guess)}
      keyboard={isActive && vm.panel === null && answering.editingId == null}
    />
  )
}

export { QuizFlowGoal } from './QuizFlowGoal'
