import type { QuizRuntimeState } from '@/modules/quiz/public'
import type {
  FreestyleCard,
  FreestyleOverlayScopePalaces,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import type { QuizUnitRating } from '../quizUnitRatings'

export type UnitLivePhase =
  | 'untested'
  | 'in_progress'
  | 'weak_pending'
  | 'remediating'
  | 'final_passed'

export interface RemediationItemSummary {
  id: number
  unitId: string
  palaceId: number
  roundNumber: number
}

export type UnitRemediationDisposition = 'skipped_done' | 'deferred_later'

export interface UnitLiveSnapshot {
  unitId: string
  cardId: string
  palaceId: number
  palaceTitle: string
  title: string
  mainAnswered: number
  mainTotal: number
  mainWrong: number
  remediationRound: number
  remediationAnswered: number
  remediationTotal: number
  remediationWrong: number
  phase: UnitLivePhase
  effectiveRating: QuizUnitRating | null
  finalizedBy: 'direct' | 'remediated' | 'skipped' | null
  finalizedRound: number | null
  disposition?: UnitRemediationDisposition | null
  questionIds: number[]
  wrongQuestionIds: number[]
}

export interface PalaceLiveSnapshot {
  palaceId: number
  title: string
  units: UnitLiveSnapshot[]
  finalizedCount: number
  totalUnitCount: number
  rememberedCount: number
  remediatedCount: number
  weakCount: number
  cleared: boolean
}

export interface LiveQuizTelemetry {
  units: UnitLiveSnapshot[]
  palaces: PalaceLiveSnapshot[]
  unitById: ReadonlyMap<string, UnitLiveSnapshot>
  unitByQuestionId: ReadonlyMap<number, UnitLiveSnapshot>
  weakUnits: UnitLiveSnapshot[]
  weakQuestionIds: number[]
}

export interface CausalEvent {
  id: string
  timestamp: number
  unitId: string
  unitTitle: string
  palaceId: number
  palaceTitle: string
  kind:
    | 'mid_progress'
    | 'unit_final_remembered'
    | 'unit_marked_weak'
    | 'remediation_step'
    | 'remediation_flipped_remembered'
    | 'remediation_still_wrong'
    | 'palace_cleared'
  tone: 'neutral' | 'final' | 'weak' | 'remediate' | 'flip'
  summary: string
  detail?: string
}

function resolveUnitTitle(card: Extract<FreestyleCard, { type: 'mindmap_branch' }>): string {
  return (
    card.context_path.find((node) => node.uid === card.anchor_uid)?.text
    || card.context_path.at(-1)?.text
    || card.palace_title
    || '复习单元'
  )
}

export function computeUnitBaseRating(answered: number, total: number, wrong: number, strict: boolean): QuizUnitRating | null {
  if (answered === 0) return null
  if (wrong === 0) return answered === total ? 3 : null
  const accuracy = (answered - wrong) / answered
  const light = wrong === 1 && total >= 3 && accuracy >= 0.6
  return light && !strict ? 2 : 1
}

export function buildLiveTelemetry({
  questions,
  states,
  cards,
  bindingData,
  remediationItems = [],
  remediationStates = {},
  strict = false,
  scopePalaces = null,
  unitDispositions = {},
}: {
  questions: readonly PalaceQuizQuestion[]
  states: Readonly<Record<number, QuizRuntimeState>>
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  remediationItems?: readonly RemediationItemSummary[]
  remediationStates?: Readonly<Record<number, QuizRuntimeState>>
  strict?: boolean
  scopePalaces?: FreestyleOverlayScopePalaces | null
  unitDispositions?: Readonly<Record<string, UnitRemediationDisposition>>
}): LiveQuizTelemetry {
  if (!bindingData) {
    return {
      units: [],
      palaces: [],
      unitById: new Map(),
      unitByQuestionId: new Map(),
      weakUnits: [],
      weakQuestionIds: [],
    }
  }

  const palaceTitleMap = new Map<number, string>()
  for (const row of scopePalaces?.palaces ?? []) {
    if (row.title) palaceTitleMap.set(row.palace_id, row.title)
  }

  const bindingsByQuestion = new Map<number, Set<string>>()
  for (const edge of bindingData.bindings) {
    const qid = edge.question_id
    const set = bindingsByQuestion.get(qid) ?? new Set<string>()
    set.add(edge.node_uid)
    bindingsByQuestion.set(qid, set)
  }

  const remByUnit = new Map<string, RemediationItemSummary[]>()
  for (const item of remediationItems) {
    const list = remByUnit.get(item.unitId) ?? []
    list.push(item)
    remByUnit.set(item.unitId, list)
  }

  const units: UnitLiveSnapshot[] = []
  const unitById = new Map<string, UnitLiveSnapshot>()
  const unitByQuestionId = new Map<number, UnitLiveSnapshot>()
  const seenUnits = new Set<string>()

  for (const card of cards) {
    if (card.type !== 'mindmap_branch' || !card.unit_id || seenUnits.has(card.unit_id)) continue
    seenUnits.add(card.unit_id)

    const members = new Set(bindingData.members[card.unit_id] ?? card.node_uids)
    const root = bindingData.roots[card.palace_id]
    const pool = questions.filter((question) => {
      if (question.palace_id !== card.palace_id) return false
      const nodes = bindingsByQuestion.get(question.id) ?? new Set<string>()
      return (Boolean(root) && nodes.size === 1 && nodes.has(root))
        || [...nodes].some((uid) => members.has(uid))
    })

    if (pool.length === 0) continue

    const mainAnsweredList = pool.filter(
      (q) => states[q.id]?.resolved === true && typeof states[q.id]?.correct === 'boolean',
    )
    const mainWrongList = mainAnsweredList.filter((q) => states[q.id]?.correct === false)
    const mainAnswered = mainAnsweredList.length
    const mainTotal = pool.length
    const mainWrong = mainWrongList.length

    const unitRemItems = remByUnit.get(card.unit_id) ?? []
    const latestRound = unitRemItems.reduce((max, item) => Math.max(max, item.roundNumber), 0)
    const latestRemItems = latestRound > 0
      ? unitRemItems.filter((item) => item.roundNumber === latestRound)
      : []
    const remAnsweredList = latestRemItems.filter(
      (item) => remediationStates[item.id]?.resolved === true && typeof remediationStates[item.id]?.correct === 'boolean',
    )
    const remWrongList = remAnsweredList.filter((item) => remediationStates[item.id]?.correct === false)
    const remTotal = latestRemItems.length
    const remAnswered = remAnsweredList.length
    const remWrong = remWrongList.length

    const baseRating = computeUnitBaseRating(mainAnswered, mainTotal, mainWrong, strict)
    const remediatedAllPassed = remTotal > 0 && remAnswered === remTotal && remWrong === 0

    let phase: UnitLivePhase = 'untested'
    let effectiveRating: QuizUnitRating | null = baseRating
    let finalizedBy: 'direct' | 'remediated' | 'skipped' | null = null
    let finalizedRound: number | null = null
    const disposition = unitDispositions?.[card.unit_id] ?? null

    if (disposition === 'skipped_done') {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = 'skipped'
    } else if (remediatedAllPassed) {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = 'remediated'
      finalizedRound = latestRound
    } else if (remTotal > 0 && (mainWrong > 0 || remWrong > 0)) {
      phase = remAnswered === remTotal && remWrong > 0 ? 'weak_pending' : 'remediating'
      effectiveRating = baseRating ?? 1
    } else if (mainWrong > 0) {
      phase = 'weak_pending'
    } else if (mainAnswered === mainTotal && mainTotal > 0) {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = 'direct'
    } else if (mainAnswered > 0) {
      phase = 'in_progress'
      effectiveRating = null
    }

    const palaceTitle = palaceTitleMap.get(card.palace_id) || card.palace_title || `宫殿 ${card.palace_id}`
    const snapshot: UnitLiveSnapshot = {
      unitId: card.unit_id,
      cardId: card.id,
      palaceId: card.palace_id,
      palaceTitle,
      title: resolveUnitTitle(card),
      mainAnswered,
      mainTotal,
      mainWrong,
      remediationRound: latestRound,
      remediationAnswered: remAnswered,
      remediationTotal: remTotal,
      remediationWrong: remWrong,
      phase,
      effectiveRating,
      finalizedBy,
      finalizedRound,
      disposition,
      questionIds: pool.map((q) => q.id),
      wrongQuestionIds: mainWrongList.map((q) => q.id),
    }

    units.push(snapshot)
    unitById.set(snapshot.unitId, snapshot)
    for (const q of pool) {
      if (!unitByQuestionId.has(q.id)) {
        unitByQuestionId.set(q.id, snapshot)
      }
    }
  }

  const byPalace = new Map<number, UnitLiveSnapshot[]>()
  for (const unit of units) {
    const list = byPalace.get(unit.palaceId) ?? []
    list.push(unit)
    byPalace.set(unit.palaceId, list)
  }

  const palaces: PalaceLiveSnapshot[] = []
  for (const [palaceId, palaceUnits] of byPalace.entries()) {
    const finalizedCount = palaceUnits.filter((u) => u.phase === 'final_passed' || u.phase === 'weak_pending').length
    const rememberedCount = palaceUnits.filter((u) => u.phase === 'final_passed').length
    const remediatedCount = palaceUnits.filter((u) => u.finalizedBy === 'remediated').length
    const weakCount = palaceUnits.filter((u) => u.phase === 'weak_pending' || u.phase === 'remediating').length
    palaces.push({
      palaceId,
      title: palaceUnits[0]?.palaceTitle || `宫殿 ${palaceId}`,
      units: palaceUnits,
      finalizedCount,
      totalUnitCount: palaceUnits.length,
      rememberedCount,
      remediatedCount,
      weakCount,
      cleared: palaceUnits.length > 0 && finalizedCount === palaceUnits.length && palaceUnits.every((u) => u.phase === 'final_passed' || u.phase === 'weak_pending'),
    })
  }

  const weakUnits = units.filter((u) => u.phase === 'weak_pending' || u.phase === 'remediating')
  const weakQuestionIds = [...new Set(weakUnits.flatMap((u) => u.wrongQuestionIds))]

  return {
    units,
    palaces,
    unitById,
    unitByQuestionId,
    weakUnits,
    weakQuestionIds,
  }
}

export function diffTelemetryForCausalEvents(
  prev: LiveQuizTelemetry,
  next: LiveQuizTelemetry,
  now = Date.now(),
): CausalEvent[] {
  const events: CausalEvent[] = []
  let seq = 0
  const mkId = (unitId: string, kind: CausalEvent['kind']) => `${now}-${seq += 1}-${unitId}-${kind}`

  for (const nextUnit of next.units) {
    const prevUnit = prev.unitById.get(nextUnit.unitId)
    if (!prevUnit) continue

    const remProgressChanged =
      nextUnit.remediationAnswered > prevUnit.remediationAnswered
      || nextUnit.remediationWrong > prevUnit.remediationWrong

    if (nextUnit.phase === 'final_passed' && prevUnit.phase !== 'final_passed') {
      if (nextUnit.finalizedBy === 'remediated') {
        events.push({
          id: mkId(nextUnit.unitId, 'remediation_flipped_remembered'),
          timestamp: now,
          unitId: nextUnit.unitId,
          unitTitle: nextUnit.title,
          palaceId: nextUnit.palaceId,
          palaceTitle: nextUnit.palaceTitle,
          kind: 'remediation_flipped_remembered',
          tone: 'flip',
          summary: `${nextUnit.title} · R${nextUnit.remediationRound} 通关 → 终评「记得」`,
        })
      } else {
        events.push({
          id: mkId(nextUnit.unitId, 'unit_final_remembered'),
          timestamp: now,
          unitId: nextUnit.unitId,
          unitTitle: nextUnit.title,
          palaceId: nextUnit.palaceId,
          palaceTitle: nextUnit.palaceTitle,
          kind: 'unit_final_remembered',
          tone: 'final',
          summary: `${nextUnit.title} · ${nextUnit.mainTotal}/${nextUnit.mainTotal} → 终评「记得」`,
        })
      }
      continue
    }

    if (remProgressChanged) {
      if (nextUnit.remediationWrong > prevUnit.remediationWrong) {
        events.push({
          id: mkId(nextUnit.unitId, 'remediation_still_wrong'),
          timestamp: now,
          unitId: nextUnit.unitId,
          unitTitle: nextUnit.title,
          palaceId: nextUnit.palaceId,
          palaceTitle: nextUnit.palaceTitle,
          kind: 'remediation_still_wrong',
          tone: 'weak',
          summary: `${nextUnit.title} · R${nextUnit.remediationRound} 仍有错题 → 可起 R${nextUnit.remediationRound + 1}`,
        })
      } else {
        const left = Math.max(0, nextUnit.remediationTotal - nextUnit.remediationAnswered)
        events.push({
          id: mkId(nextUnit.unitId, 'remediation_step'),
          timestamp: now,
          unitId: nextUnit.unitId,
          unitTitle: nextUnit.title,
          palaceId: nextUnit.palaceId,
          palaceTitle: nextUnit.palaceTitle,
          kind: 'remediation_step',
          tone: 'remediate',
          summary: `${nextUnit.title} · R${nextUnit.remediationRound} ${nextUnit.remediationAnswered}/${nextUnit.remediationTotal}（差 ${left} 题翻盘）`,
        })
      }
      continue
    }

    if (nextUnit.mainWrong > prevUnit.mainWrong) {
      const label = nextUnit.effectiveRating === 2 ? '暂评「困难」' : '暂评「忘记」'
      events.push({
        id: mkId(nextUnit.unitId, 'unit_marked_weak'),
        timestamp: now,
        unitId: nextUnit.unitId,
        unitTitle: nextUnit.title,
        palaceId: nextUnit.palaceId,
        palaceTitle: nextUnit.palaceTitle,
        kind: 'unit_marked_weak',
        tone: 'weak',
        summary: `${nextUnit.title} · ${label} · 已入待攻坚`,
      })
      continue
    }

    if (nextUnit.mainAnswered > prevUnit.mainAnswered && nextUnit.phase === 'in_progress') {
      const left = Math.max(1, nextUnit.mainTotal - nextUnit.mainAnswered)
      events.push({
        id: mkId(nextUnit.unitId, 'mid_progress'),
        timestamp: now,
        unitId: nextUnit.unitId,
        unitTitle: nextUnit.title,
        palaceId: nextUnit.palaceId,
        palaceTitle: nextUnit.palaceTitle,
        kind: 'mid_progress',
        tone: 'neutral',
        summary: `${nextUnit.title} · ${nextUnit.mainAnswered}/${nextUnit.mainTotal} · 差 ${left} 题定评`,
      })
    }
  }

  for (const nextPalace of next.palaces) {
    const prevPalace = prev.palaces.find((p) => p.palaceId === nextPalace.palaceId)
    if (nextPalace.cleared && prevPalace && !prevPalace.cleared) {
      events.push({
        id: mkId(String(nextPalace.palaceId), 'palace_cleared'),
        timestamp: now,
        unitId: '',
        unitTitle: '',
        palaceId: nextPalace.palaceId,
        palaceTitle: nextPalace.title,
        kind: 'palace_cleared',
        tone: nextPalace.weakCount === 0 ? 'final' : 'remediate',
        summary: `「${nextPalace.title}」全部 ${nextPalace.totalUnitCount} 单元已终评（${nextPalace.rememberedCount} 记得${nextPalace.weakCount > 0 ? ` · ${nextPalace.weakCount} 待攻坚` : ''}）`,
      })
    }
  }

  return events
}
