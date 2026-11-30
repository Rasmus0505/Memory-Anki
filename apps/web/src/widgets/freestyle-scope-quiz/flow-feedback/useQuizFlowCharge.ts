import { useEffect, useRef, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import {
  advanceChargeState,
  readStoredChargeState,
  writeStoredChargeState,
  type PwaQuizBurstEvent,
  type PwaQuizChargeState,
} from '../pwa-feed/pwaQuizChargeModel'
import { playPwaChargeBurst, playPwaChargeStep } from '../pwa-feed/pwaQuizJellyAudio'

export type QuizChargeBurstPhase = 'idle' | 'tremor' | 'burst'

export interface QuizChargeSeedList {
  items: readonly { id: number }[]
  states: Readonly<Record<number, QuizRuntimeState | undefined>>
  /** 换轮次/换列表时变化，触发重新登记已答题。 */
  resetKey: string | number
}

const TREMOR_MS = 130
const BURST_MS = 1520

/**
 * 4–6 题一段的进度条：每道题第一次作答充一格（答错也充，但记成红格），
 * 满格时先抖 130ms 再爆开。电脑端与手机端共用，保证同一节奏。
 */
export function useQuizFlowCharge({
  enabled = true,
  activeId,
  activeState,
  seedLists,
}: {
  /** 同一窗口只允许一处充能（手机牌堆与电脑布局二选一），否则会双响。 */
  enabled?: boolean
  activeId: number | null
  activeState: QuizRuntimeState | null | undefined
  seedLists: readonly QuizChargeSeedList[]
}) {
  const [charge, setCharge] = useState<PwaQuizChargeState>(() => readStoredChargeState())
  const [burst, setBurst] = useState<PwaQuizBurstEvent | null>(null)
  const [burstPhase, setBurstPhase] = useState<QuizChargeBurstPhase>('idle')
  const tremorTimerRef = useRef<number | null>(null)
  const burstTimerRef = useRef<number | null>(null)
  const chargedIdsRef = useRef<Set<number>>(new Set())
  const chargeRef = useRef(charge)

  // 重新打开轮次时，已作答题先登记，避免重复充能。
  const seedSignature = seedLists.map((list) => `${list.resetKey}:${list.items.length}`).join('|')
  useEffect(() => {
    for (const list of seedLists) {
      for (const item of list.items) {
        if (list.states[item.id]?.resolved) chargedIdsRef.current.add(item.id)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedSignature])

  useEffect(() => () => {
    if (tremorTimerRef.current != null) window.clearTimeout(tremorTimerRef.current)
    if (burstTimerRef.current != null) window.clearTimeout(burstTimerRef.current)
  }, [])

  const resolved = Boolean(activeState?.resolved)
  const correct = activeState?.correct

  useEffect(() => {
    if (activeId == null || !resolved) return
    if (chargedIdsRef.current.has(activeId)) return
    chargedIdsRef.current.add(activeId)
    if (!enabled) return
    const outcome = advanceChargeState(chargeRef.current, correct !== false)
    chargeRef.current = outcome.next
    writeStoredChargeState(outcome.next)
    setCharge(outcome.next)
    if (outcome.burst) {
      if (tremorTimerRef.current != null) window.clearTimeout(tremorTimerRef.current)
      if (burstTimerRef.current != null) window.clearTimeout(burstTimerRef.current)
      setBurst(outcome.burst)
      setBurstPhase('tremor')
      playPwaChargeBurst({ perfect: outcome.burst.perfect, burstCount: outcome.burst.count })
      tremorTimerRef.current = window.setTimeout(() => setBurstPhase('burst'), TREMOR_MS)
      burstTimerRef.current = window.setTimeout(() => {
        setBurst(null)
        setBurstPhase('idle')
      }, BURST_MS)
    } else {
      playPwaChargeStep({
        stepIndex: outcome.next.current,
        target: outcome.next.target,
        correct: outcome.stepOutcome === 'ok',
      })
    }
  }, [activeId, correct, enabled, resolved])

  // 清空进度后重新作答的题可以再次充能。
  useEffect(() => {
    if (activeId == null || resolved) return
    chargedIdsRef.current.delete(activeId)
  }, [activeId, resolved])

  return { charge, burst, burstPhase }
}
