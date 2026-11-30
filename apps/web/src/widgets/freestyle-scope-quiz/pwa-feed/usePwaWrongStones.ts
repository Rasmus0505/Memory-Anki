import { useEffect, useMemo, useRef, useState } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { RemediationRound } from '../remediation/useRemediationSession'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import type { LiveQuizTelemetry } from '../remediation/unitStatusModel'
import {
  playAllStonesCleared,
  playStoneBirth,
  playStoneHarden,
  playStoneProtrude,
  playStoneShatter,
} from './pwaQuizJellyAudio'
import {
  buildWrongStones,
  diffWrongStones,
  type WrongStone,
} from './pwaWrongStoneModel'
import type { ActiveStoneVisual, StoneVisualPhase } from './PwaWrongStoneRail'
import { STONE_SHATTER_MS, stoneCrackDurationMs } from '../flow-feedback/stoneTiming'

export interface HeroShatterEvent {
  key: number
  stoneId: number
  tier: number
  variant: 0 | 1 | 2 | 3
  allCleared: boolean
}

export interface WrongStoneFeedback {
  stones: ActiveStoneVisual[]
  /** 最近一次粉碎，供答题区中央放大重演；动画结束后回到 null。 */
  heroShatter: HeroShatterEvent | null
}

export function usePwaWrongStones({
  enabled,
  mainQuestions,
  mainStates,
  remediationRounds,
  activeRemediationItem,
  telemetry,
}: {
  enabled: boolean
  mainQuestions: readonly PalaceQuizQuestion[]
  mainStates: Readonly<Record<number, QuizRuntimeState>>
  remediationRounds: readonly RemediationRound[]
  activeRemediationItem: RemediationQuestionItem | null
  telemetry?: LiveQuizTelemetry
}): WrongStoneFeedback {
  const liveStones = useMemo(() => {
    if (!enabled) return []
    return buildWrongStones({
      mainQuestions,
      mainStates,
      remediationRounds,
      activeRemediationItem,
      telemetry,
    })
  }, [activeRemediationItem, enabled, mainQuestions, mainStates, remediationRounds, telemetry])

  const [phaseById, setPhaseById] = useState<Record<number, StoneVisualPhase>>({})
  const [ghostStones, setGhostStones] = useState<Record<number, WrongStone>>({})
  const [heroShatter, setHeroShatter] = useState<HeroShatterEvent | null>(null)

  const prevStonesRef = useRef<WrongStone[] | null>(null)
  const prevTargetIdRef = useRef<number | null>(null)
  const timersRef = useRef<Set<number>>(new Set())

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id)
      fn()
    }, ms)
    timersRef.current.add(id)
  }

  useEffect(() => () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id)
    }
    timersRef.current.clear()
  }, [])

  // Detect transitions (birth / harden / shatter / allCleared) without replaying on initial mount
  useEffect(() => {
    if (!enabled) {
      for (const id of timersRef.current) {
        window.clearTimeout(id)
      }
      timersRef.current.clear()
      prevStonesRef.current = null
      setPhaseById({})
      setGhostStones({})
      setHeroShatter(null)
      return
    }
    if (prevStonesRef.current === null) {
      prevStonesRef.current = liveStones
      return
    }

    const prev = prevStonesRef.current
    prevStonesRef.current = liveStones

    const { transitions, allCleared } = diffWrongStones(prev, liveStones)
    if (transitions.length === 0) return

    for (const tr of transitions) {
      if (tr.kind === 'birth') {
        playStoneBirth()
        setPhaseById((cur) => ({ ...cur, [tr.stoneId]: 'birthing' }))
        schedule(() => {
          setPhaseById((cur) => {
            if (cur[tr.stoneId] !== 'birthing') return cur
            const next = { ...cur }
            delete next[tr.stoneId]
            return next
          })
        }, 480)
      } else if (tr.kind === 'harden') {
        playStoneHarden(tr.tier)
        setPhaseById((cur) => ({ ...cur, [tr.stoneId]: 'hardening' }))
        schedule(() => {
          setPhaseById((cur) => {
            if (cur[tr.stoneId] !== 'hardening') return cur
            const next = { ...cur }
            delete next[tr.stoneId]
            return next
          })
        }, 460)
      } else if (tr.kind === 'shatter') {
        const crackMs = stoneCrackDurationMs(tr.tier)
        const shatterMs = STONE_SHATTER_MS
        const heroKey = Date.now() + tr.stoneId
        setHeroShatter({
          key: heroKey,
          stoneId: tr.stoneId,
          tier: tr.tier,
          variant: tr.variant,
          allCleared,
        })
        schedule(() => {
          setHeroShatter((cur) => (cur?.key === heroKey ? null : cur))
        }, crackMs + shatterMs + 520)
        const prevStone = prev.find((s) => s.id === tr.stoneId)
        const ghost: WrongStone = {
          id: tr.stoneId,
          variant: tr.variant,
          tier: tr.tier,
          shattered: false,
          isTarget: true,
          unitId: prevStone?.unitId ?? null,
        }
        playStoneShatter(tr.tier)
        setGhostStones((cur) => ({ ...cur, [tr.stoneId]: ghost }))
        setPhaseById((cur) => ({ ...cur, [tr.stoneId]: 'cracking' }))

        schedule(() => {
          setPhaseById((cur) => ({ ...cur, [tr.stoneId]: 'shattering' }))
          schedule(() => {
            setGhostStones((cur) => {
              const next = { ...cur }
              delete next[tr.stoneId]
              return next
            })
            setPhaseById((cur) => {
              const next = { ...cur }
              delete next[tr.stoneId]
              return next
            })
          }, shatterMs)
        }, crackMs)
      }
    }

    if (allCleared) {
      playAllStonesCleared()
    }
  }, [enabled, liveStones])

  // Subtle matte stone slide sound when switching to a new R-level target stone
  const activeTargetId = useMemo(
    () => liveStones.find((s) => s.isTarget && !s.shattered)?.id ?? null,
    [liveStones],
  )

  useEffect(() => {
    if (activeTargetId != null && activeTargetId !== prevTargetIdRef.current) {
      playStoneProtrude()
    }
    prevTargetIdRef.current = activeTargetId
  }, [activeTargetId])

  const stones = useMemo<ActiveStoneVisual[]>(() => {
    const result: ActiveStoneVisual[] = []
    const seen = new Set<number>()

    for (const stone of liveStones) {
      const ghost = ghostStones[stone.id]
      if (ghost) {
        seen.add(stone.id)
        result.push({
          ...ghost,
          phase: phaseById[stone.id] ?? 'shattering',
        })
        continue
      }
      if (stone.shattered) continue
      seen.add(stone.id)
      result.push({
        ...stone,
        phase: phaseById[stone.id] ?? 'resting',
      })
    }

    // Any remaining ghost stones whose source question disappeared
    for (const ghost of Object.values(ghostStones)) {
      if (seen.has(ghost.id)) continue
      result.push({
        ...ghost,
        phase: phaseById[ghost.id] ?? 'shattering',
      })
    }

    return result
  }, [ghostStones, liveStones, phaseById])

  return useMemo(() => ({ stones, heroShatter }), [heroShatter, stones])
}
