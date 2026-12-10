import { useEffect, useRef } from 'react'
import { EngineStrip, GoalChip } from '@/modules/learning-engine/public'
import { toast } from '@/shared/feedback/toast'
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

const REACHED_KEY = 'memory_anki.engine.goal_reached_day.v1'

/** 顶栏达标环 + 当天第一次达标时的一声提示（中烟花之外不再打扰）。 */
export function QuizFlowGoal({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const goal = vm.snapshot.engineGoal
  const day = vm.session?.today ?? ''
  const announced = useRef(false)
  useEffect(() => {
    if (!goal?.reached || !day || announced.current || goal.answers === 0) return
    announced.current = true
    try {
      if (window.localStorage.getItem(REACHED_KEY) === day) return
      window.localStorage.setItem(REACHED_KEY, day)
    } catch {
      // 无痕模式：只在本次会话里提示一次
    }
    const accuracy = goal.answers ? `${goal.correct}/${goal.answers}` : ''
    toast.success('今日达标', {
      description: `今天该照顾的 ${goal.total} 个知识点都照顾到了${accuracy ? `，答对 ${accuracy}` : ''}。接下来是额外练习，随时可以收工。`,
      duration: 6000,
    })
  }, [day, goal])
  return <GoalChip goal={goal} />
}
