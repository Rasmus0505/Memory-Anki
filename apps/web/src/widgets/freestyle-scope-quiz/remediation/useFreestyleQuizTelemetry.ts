import { useEffect, useMemo, useRef, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type {
  FreestyleCard,
  FreestyleOverlayScopePalaces,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
import { dispatchGlobalFeedback } from '@/shared/feedback/globalFeedbackModel'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import {
  buildLiveTelemetry,
  diffTelemetryForCausalEvents,
  emptyLiveTelemetry,
  type CausalEvent,
  type LiveQuizTelemetry,
  type RemediationItemSummary,
  type RoundEncounterSnapshot,
  type RoundPlanCardSnapshot,
  type UnitRemediationDisposition,
  type UnitScheduleSaveSnapshot,
} from './unitStatusModel'

export function useFreestyleQuizTelemetry({
  enabled,
  roundId,
  questions,
  states,
  cards,
  bindingData,
  remediationItems,
  remediationStates,
  strict,
  scopePalaces,
  activeQuestionId,
  activeUnitIdOverride = null,
  unitDispositions,
  roundEncounters,
  roundPlanCardsById,
  ratingSaveEntries,
}: {
  enabled: boolean
  roundId: string
  questions: readonly PalaceQuizQuestion[]
  states: Readonly<Record<number, QuizRuntimeState>>
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  remediationItems: readonly RemediationItemSummary[]
  remediationStates: Readonly<Record<number, QuizRuntimeState>>
  strict: boolean
  scopePalaces: FreestyleOverlayScopePalaces | null
  activeQuestionId: number | null
  activeUnitIdOverride?: string | null
  unitDispositions?: Readonly<Record<string, UnitRemediationDisposition>>
  roundEncounters?: Readonly<Record<string, RoundEncounterSnapshot>>
  roundPlanCardsById?: Readonly<Record<string, RoundPlanCardSnapshot>>
  ratingSaveEntries?: Readonly<Record<string, UnitScheduleSaveSnapshot>>
}) {
  const telemetry = useMemo<LiveQuizTelemetry>(() => {
    if (!enabled) {
      return emptyLiveTelemetry()
    }
    return buildLiveTelemetry({
      questions,
      states,
      cards,
      bindingData,
      remediationItems,
      remediationStates,
      strict,
      scopePalaces,
      unitDispositions,
      roundEncounters,
      roundPlanCardsById,
      ratingSaveEntries,
    })
  }, [
    bindingData,
    cards,
    enabled,
    questions,
    ratingSaveEntries,
    remediationItems,
    remediationStates,
    roundEncounters,
    roundPlanCardsById,
    scopePalaces,
    states,
    strict,
    unitDispositions,
  ])

  const prevTelemetryRef = useRef<LiveQuizTelemetry | null>(null)
  const seededRoundRef = useRef<string>('')
  const [recentEvents, setRecentEvents] = useState<CausalEvent[]>([])
  const [receiptByUnit, setReceiptByUnit] = useState<Record<string, CausalEvent>>({})
  const [flashedUnitIds, setFlashedUnitIds] = useState<Set<string>>(() => new Set())
  const [palaceClearedNotice, setPalaceClearedNotice] = useState<CausalEvent | null>(null)
  const [settlementPalaceId, setSettlementPalaceId] = useState<number | null>(null)

  useEffect(() => {
    prevTelemetryRef.current = null
    seededRoundRef.current = ''
    setRecentEvents([])
    setReceiptByUnit({})
    setFlashedUnitIds(new Set())
    setPalaceClearedNotice(null)
    setSettlementPalaceId(null)
  }, [roundId])

  useEffect(() => {
    if (!enabled || telemetry.units.length === 0) return
    if (seededRoundRef.current !== roundId || prevTelemetryRef.current == null) {
      seededRoundRef.current = roundId
      prevTelemetryRef.current = telemetry
      return
    }
    const prev = prevTelemetryRef.current
    prevTelemetryRef.current = telemetry
    const events = diffTelemetryForCausalEvents(prev, telemetry)
    if (events.length === 0) return

    setRecentEvents((cur) => [...events.slice().reverse(), ...cur].slice(0, 15))

    const nextUnitMap: Record<string, CausalEvent> = {}
    const flashIds = new Set<string>()
    let cleared: CausalEvent | null = null

    for (const ev of events) {
      if (ev.kind === 'palace_cleared') {
        cleared = ev
      } else if (ev.unitId) {
        nextUnitMap[ev.unitId] = ev
        flashIds.add(ev.unitId)
      }
    }

    if (Object.keys(nextUnitMap).length > 0) {
      setReceiptByUnit((cur) => ({ ...cur, ...nextUnitMap }))
    }
    if (flashIds.size > 0) {
      setFlashedUnitIds(flashIds)
    }
    if (cleared) {
      setPalaceClearedNotice(cleared)
      setSettlementPalaceId(cleared.palaceId)
    }

    const hasFlipOrFinal = events.some((e) => e.kind === 'remediation_flipped_remembered' || e.kind === 'unit_final_remembered')
    if (cleared) {
      dispatchGlobalFeedback('branch_clear', { label: '宫殿终评完成', audioScope: 'local' })
    } else if (hasFlipOrFinal) {
      dispatchGlobalFeedback('grade_good', { label: '终评记得', audioScope: 'local' })
    }
  }, [enabled, roundId, telemetry])

  useEffect(() => {
    if (flashedUnitIds.size === 0) return
    const timer = window.setTimeout(() => setFlashedUnitIds(new Set()), 700)
    return () => window.clearTimeout(timer)
  }, [flashedUnitIds])

  useEffect(() => {
    if (!palaceClearedNotice) return
    const timer = window.setTimeout(() => setPalaceClearedNotice(null), 2400)
    return () => window.clearTimeout(timer)
  }, [palaceClearedNotice])

  const activeUnit = activeUnitIdOverride
    ? telemetry.unitById.get(activeUnitIdOverride) ?? null
    : activeQuestionId != null
      ? telemetry.unitByQuestionId.get(activeQuestionId) ?? null
      : null
  const activeReceipt = activeUnit ? receiptByUnit[activeUnit.unitId] ?? null : null
  const settlementPalace = settlementPalaceId != null
    ? telemetry.palaces.find((palace) => palace.palaceId === settlementPalaceId) ?? null
    : null

  return {
    telemetry,
    activeUnit,
    activeReceipt,
    recentEvents,
    flashedUnitIds,
    palaceClearedNotice,
    dismissPalaceClearedNotice: () => setPalaceClearedNotice(null),
    /** 宫殿全部通过时打开的学习经脉结算页所对应的宫殿；关闭即置空。 */
    settlementPalace,
    dismissSettlement: () => setSettlementPalaceId(null),
  }
}
