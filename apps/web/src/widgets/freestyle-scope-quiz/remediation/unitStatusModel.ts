import type { QuizRuntimeState } from '@/modules/quiz/public'
import type {
  FreestyleCard,
  FreestyleOverlayScopePalaces,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import { reviewUnitCardOccurrenceRank } from '../quizUnitCardSelection'
import type { QuizUnitRating } from '../quizUnitRatings'
import { buildQuizMapGroups } from './quizMapGroups'

export type UnitLivePhase =
  | 'no_questions'
  | 'untested'
  | 'in_progress'
  | 'weak_pending'
  | 'remediating'
  | 'final_passed'

export type UnitSyncState = 'synced' | 'saving' | 'failed' | 'unsynced'

export interface UnitAckedSchedule {
  intervalDays: number | null
  dueDate: string | null
  scheduleChanged: boolean | null
  intradayKind: 'retry' | 'step' | null
  retryAfterMinutes: number | null
}

export interface UnitScheduleSaveSnapshot {
  status: 'saving' | 'saved' | 'failed'
  rating: number | null
  ackedRating: number | null
  ackedOperationId?: string | null
  ackedSchedule?: UnitAckedSchedule | null
  detail?: string | null
}

export interface RoundEncounterSnapshot {
  selectedRating?: number | null
  status?: string
}

export interface RoundPlanCardSnapshot {
  status?: string
  lastRating?: number | null
}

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
  hasQuestions: boolean
  mainAnswered: number
  mainTotal: number
  mainWrong: number
  remediationRound: number
  remediationAnswered: number
  remediationTotal: number
  remediationWrong: number
  phase: UnitLivePhase
  effectiveRating: QuizUnitRating | null
  finalizedBy: 'direct' | 'remediated' | 'skipped' | 'flip' | null
  finalizedRound: number | null
  disposition?: UnitRemediationDisposition | null
  syncState: UnitSyncState
  syncedRating: 1 | 2 | 3 | 4 | null
  syncedSource: 'flip' | 'quiz' | null
  ackedSchedule: UnitAckedSchedule | null
  canUndoSync: boolean
  syncError: string | null
  needsSync: boolean
  questionIds: number[]
  wrongQuestionIds: number[]
}

export interface PalaceLiveSnapshot {
  palaceId: number
  title: string
  subjectId?: number | null
  subjectName?: string | null
  subjectColor?: string | null
  chapterId?: number | null
  chapterName?: string | null
  units: UnitLiveSnapshot[]
  /** Passed units count (quiz passed / flipped / manual passed). */
  finalizedCount: number
  totalUnitCount: number
  rememberedCount: number
  remediatedCount: number
  weakCount: number
  noQuestionCount: number
  syncedPassedCount: number
  syncedCount: number
  unsyncedReadyCount: number
  /** True only when every unit in this palace has passed (no weak/untested/no-question left). */
  cleared: boolean
  /** True when every unit has passed AND is written to FSRS schedule. */
  scheduleCleared: boolean
}

export interface RoundTelemetrySummary {
  totalUnits: number
  totalPalaces: number
  clearedPalaces: number
  scheduleClearedPalaces: number
  syncedPassedUnits: number
  syncedWeakUnits: number
  syncedTotalUnits: number
  unsyncedReadyUnits: number
  savingUnits: number
  failedSyncUnits: number
  weakUnits: number
  noQuestionUnits: number
  inProgressOrUntestedUnits: number
}

export interface LiveQuizTelemetry {
  units: UnitLiveSnapshot[]
  palaces: PalaceLiveSnapshot[]
  unitById: ReadonlyMap<string, UnitLiveSnapshot>
  unitByQuestionId: ReadonlyMap<number, UnitLiveSnapshot>
  weakUnits: UnitLiveSnapshot[]
  weakQuestionIds: number[]
  roundSummary: RoundTelemetrySummary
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

export const EMPTY_ROUND_SUMMARY: RoundTelemetrySummary = {
  totalUnits: 0,
  totalPalaces: 0,
  clearedPalaces: 0,
  scheduleClearedPalaces: 0,
  syncedPassedUnits: 0,
  syncedWeakUnits: 0,
  syncedTotalUnits: 0,
  unsyncedReadyUnits: 0,
  savingUnits: 0,
  failedSyncUnits: 0,
  weakUnits: 0,
  noQuestionUnits: 0,
  inProgressOrUntestedUnits: 0,
}

export function emptyLiveTelemetry(): LiveQuizTelemetry {
  return {
    units: [],
    palaces: [],
    unitById: new Map(),
    unitByQuestionId: new Map(),
    weakUnits: [],
    weakQuestionIds: [],
    roundSummary: EMPTY_ROUND_SUMMARY,
  }
}

function asValidRating(value: unknown): 1 | 2 | 3 | 4 | null {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : null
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

export function formatAckedScheduleLabel(schedule: UnitAckedSchedule | null | undefined): string {
  if (!schedule) return ''
  if (schedule.scheduleChanged === false) return '不改期'
  if (schedule.intradayKind === 'step') {
    return schedule.retryAfterMinutes ? `${schedule.retryAfterMinutes}分复查` : '今日复查'
  }
  if (schedule.intradayKind === 'retry') {
    return schedule.retryAfterMinutes ? `${schedule.retryAfterMinutes}分重练` : '今日重练'
  }
  if (schedule.intervalDays != null && Number.isFinite(schedule.intervalDays)) {
    if (schedule.intervalDays < 1) return '今天'
    const days = Math.round(schedule.intervalDays)
    if (days <= 1) return '明天'
    return `${days}天后`
  }
  return ''
}

/** Quiz-only navigation groups have no schedule to wait for. */
export function isQuizMapUnitPassed(unit: UnitLiveSnapshot, trackSchedule: boolean): boolean {
  return trackSchedule && Boolean(unit.cardId)
    ? unit.syncState === 'synced' && (unit.syncedRating === 3 || unit.syncedRating === 4)
    : unit.phase === 'final_passed'
}

export function quizMapPassedCount(palace: PalaceLiveSnapshot, trackSchedule: boolean): number {
  return palace.units.filter((unit) => isQuizMapUnitPassed(unit, trackSchedule)).length
}

export function ratingShortLabel(rating: 1 | 2 | 3 | 4 | null): string {
  if (rating === 1) return '忘记'
  if (rating === 2) return '困难'
  if (rating === 3) return '记得'
  if (rating === 4) return '轻松'
  return ''
}

/**
 * Pick the best question index to jump to when the learner clicks a unit row:
 * 1) first unanswered question in that unit;
 * 2) first currently-wrong question in that unit;
 * 3) first question in that unit.
 */
export function resolveJumpQuestionIndex(
  unit: Pick<UnitLiveSnapshot, 'questionIds'>,
  questions: readonly PalaceQuizQuestion[],
  states: Readonly<Record<number, QuizRuntimeState>>,
): number | null {
  if (unit.questionIds.length === 0 || questions.length === 0) return null
  const indexById = new Map<number, number>()
  questions.forEach((question, idx) => indexById.set(question.id, idx))

  const ordered = unit.questionIds
    .map((id) => ({ id, idx: indexById.get(id) }))
    .filter((entry): entry is { id: number; idx: number } => entry.idx != null)
  if (ordered.length === 0) return null

  const unanswered = ordered.find(({ id }) => !states[id]?.resolved)
  if (unanswered) return unanswered.idx

  const wrong = ordered.find(({ id }) => states[id]?.resolved === true && states[id]?.correct === false)
  if (wrong) return wrong.idx

  return ordered[0].idx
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
  roundEncounters,
  roundPlanCardsById,
  ratingSaveEntries,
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
  roundEncounters?: Readonly<Record<string, RoundEncounterSnapshot>>
  roundPlanCardsById?: Readonly<Record<string, RoundPlanCardSnapshot>>
  ratingSaveEntries?: Readonly<Record<string, UnitScheduleSaveSnapshot>>
}): LiveQuizTelemetry {
  const palaceTitleMap = new Map<number, string>()
  for (const row of scopePalaces?.palaces ?? []) {
    if (row.title) palaceTitleMap.set(row.palace_id, row.title)
  }

  const palaceHierarchyMap = new Map<
    number,
    {
      subjectId: number | null
      subjectName: string | null
      subjectColor: string | null
      chapterId: number | null
      chapterName: string | null
    }
  >()
  for (const card of cards) {
    const ctx = card.palace_context
    if (!ctx) continue
    const pid = ctx.id || ('palace_id' in card ? card.palace_id : 0)
    if (!pid || palaceHierarchyMap.has(pid)) continue
    const chapter = ctx.primary_chapter ?? ctx.parent_chapter ?? null
    const subject = ctx.subject ?? chapter?.subject ?? ctx.parent_chapter?.subject ?? null
    palaceHierarchyMap.set(pid, {
      subjectId: subject?.id ?? chapter?.subject_id ?? null,
      subjectName: subject?.name ?? null,
      subjectColor: subject?.color ?? null,
      chapterId: chapter?.id ?? null,
      chapterName: chapter?.name ?? null,
    })
  }

  for (const row of scopePalaces?.palaces ?? []) {
    if (row.subject_id == null && !row.subject_name && row.chapter_id == null && !row.chapter_name) continue
    palaceHierarchyMap.set(row.palace_id, {
      subjectId: row.subject_id ?? null, subjectName: row.subject_name ?? null,
      subjectColor: row.subject_color ?? null, chapterId: row.chapter_id ?? null,
      chapterName: row.chapter_name ?? null,
    })
  }

  const remByUnit = new Map<string, RemediationItemSummary[]>()
  for (const item of remediationItems) {
    const list = remByUnit.get(item.unitId) ?? []
    list.push(item)
    remByUnit.set(item.unitId, list)
  }

  const unitCardsById = new Map<string, Extract<FreestyleCard, { type: 'mindmap_branch' }>[]>()
  for (const card of cards) {
    if (card.type !== 'mindmap_branch' || !card.unit_id) continue
    const list = unitCardsById.get(card.unit_id) ?? []
    list.push(card)
    unitCardsById.set(card.unit_id, list)
  }
  for (const list of unitCardsById.values()) {
    if (list.length > 1) {
      list.sort((a, b) => reviewUnitCardOccurrenceRank(b) - reviewUnitCardOccurrenceRank(a))
    }
  }

  const units: UnitLiveSnapshot[] = []
  const unitById = new Map<string, UnitLiveSnapshot>()
  const unitByQuestionId = new Map<number, UnitLiveSnapshot>()
  for (const group of buildQuizMapGroups(questions, cards, bindingData)) {
    const { card, unitId, palaceId, questions: pool } = group
    const cardId = card?.id ?? ''
    const hasQuestions = pool.length > 0
    const mainAnsweredList = pool.filter(
      (q) => states[q.id]?.resolved === true && typeof states[q.id]?.correct === 'boolean',
    )
    const mainWrongList = mainAnsweredList.filter((q) => states[q.id]?.correct === false)
    const mainAnswered = mainAnsweredList.length
    const mainTotal = pool.length
    const mainWrong = mainWrongList.length

    const unitRemItems = remByUnit.get(unitId) ?? []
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
    const disposition = unitDispositions?.[unitId] ?? null

    // Schedule truth from rating outbox + round encounters + round plan.
    // Check the latest occurrence card first; if a newly spawned retry card has
    // not been rated yet, inherit the prior occurrence's synced rating so the
    // UI still reflects that this unit was already written to FSRS in this round.
    const saveEntry = ratingSaveEntries?.[cardId]
    const planEntry = roundPlanCardsById?.[cardId]
    const encounterEntry = roundEncounters?.[cardId]
    let ackedRating = saveEntry != null
      ? asValidRating(saveEntry.ackedRating)
      : asValidRating(encounterEntry?.selectedRating ?? planEntry?.lastRating)
    if (saveEntry == null && ackedRating == null) {
      for (const priorCard of unitCardsById.get(unitId) ?? []) {
        if (priorCard.id === cardId) continue
        const priorSave = ratingSaveEntries?.[priorCard.id]
        const priorRating = priorSave != null
          ? asValidRating(priorSave.ackedRating)
          : asValidRating(roundEncounters?.[priorCard.id]?.selectedRating ?? roundPlanCardsById?.[priorCard.id]?.lastRating)
        if (priorRating != null) {
          ackedRating = priorRating
          break
        }
      }
    }

    let syncState: UnitSyncState = 'unsynced'
    if (saveEntry?.status === 'saving') {
      syncState = 'saving'
    } else if (saveEntry?.status === 'failed') {
      syncState = 'failed'
    } else if (ackedRating != null) {
      syncState = 'synced'
    }

    const syncedRating = syncState === 'synced' ? ackedRating : null
    const syncedByFlip =
      syncedRating != null
      && mainAnswered === 0
      && remAnswered === 0
      && disposition !== 'skipped_done'
    const syncedSource: 'flip' | 'quiz' | null =
      syncedRating == null ? null : syncedByFlip ? 'flip' : 'quiz'

    let phase: UnitLivePhase = hasQuestions ? 'untested' : 'no_questions'
    let effectiveRating: QuizUnitRating | null = baseRating
    let finalizedBy: 'direct' | 'remediated' | 'skipped' | 'flip' | null = null
    let finalizedRound: number | null = null

    if (disposition === 'skipped_done') {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = 'skipped'
    } else if (remediatedAllPassed) {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = 'remediated'
      finalizedRound = latestRound
    } else if (syncedRating === 3 || syncedRating === 4) {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = syncedByFlip ? 'flip' : mainAnswered === mainTotal && mainTotal > 0 && mainWrong === 0 ? 'direct' : 'skipped'
    } else if (remTotal > 0 && (mainWrong > 0 || remWrong > 0)) {
      phase = remAnswered === remTotal && remWrong > 0 ? 'weak_pending' : 'remediating'
      effectiveRating = baseRating ?? 1
    } else if (mainWrong > 0) {
      phase = 'weak_pending'
    } else if (syncedRating === 1 || syncedRating === 2) {
      phase = 'weak_pending'
      effectiveRating = syncedRating
    } else if (mainAnswered === mainTotal && mainTotal > 0) {
      phase = 'final_passed'
      effectiveRating = 3
      finalizedBy = 'direct'
    } else if (mainAnswered > 0) {
      phase = 'in_progress'
      effectiveRating = null
    }

    const needsSync =
      Boolean(cardId)
      && effectiveRating != null
      && !(syncState === 'synced' && syncedRating != null && (syncedRating === effectiveRating || (effectiveRating === 3 && syncedRating === 4)))
      && syncState !== 'saving'

    const palaceTitle = palaceTitleMap.get(palaceId) || card?.palace_title || `宫殿 ${palaceId}`
    const snapshot: UnitLiveSnapshot = {
      unitId,
      cardId,
      palaceId,
      palaceTitle,
      title: card ? resolveUnitTitle(card) : cards.some((item) => item.type === 'mindmap_branch' && item.palace_id === palaceId) ? '本宫其他题目' : palaceTitle,
      hasQuestions,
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
      syncState,
      syncedRating,
      syncedSource,
      ackedSchedule: saveEntry?.ackedSchedule ?? null,
      canUndoSync: Boolean(syncState === 'synced' && saveEntry?.ackedOperationId),
      syncError: saveEntry?.status === 'failed' ? (saveEntry.detail || '未保存') : null,
      needsSync,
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
    const rememberedCount = palaceUnits.filter((u) => u.phase === 'final_passed').length
    const remediatedCount = palaceUnits.filter((u) => u.finalizedBy === 'remediated').length
    const weakCount = palaceUnits.filter((u) => u.phase === 'weak_pending' || u.phase === 'remediating').length
    const noQuestionCount = palaceUnits.filter((u) => u.phase === 'no_questions').length
    const syncedPassedCount = palaceUnits.filter(
      (u) => u.syncState === 'synced' && (u.syncedRating === 3 || u.syncedRating === 4),
    ).length
    const syncedCount = palaceUnits.filter((u) => u.syncState === 'synced' && u.syncedRating != null).length
    const unsyncedReadyCount = palaceUnits.filter((u) => u.needsSync).length
    const cleared = palaceUnits.length > 0 && rememberedCount === palaceUnits.length
    const scheduleCleared = palaceUnits.length > 0 && syncedPassedCount === palaceUnits.length && cleared

    const hierarchy = palaceHierarchyMap.get(palaceId)
    palaces.push({
      palaceId,
      title: palaceUnits[0]?.palaceTitle || `宫殿 ${palaceId}`,
      subjectId: hierarchy?.subjectId ?? null,
      subjectName: hierarchy?.subjectName ?? null,
      subjectColor: hierarchy?.subjectColor ?? null,
      chapterId: hierarchy?.chapterId ?? null,
      chapterName: hierarchy?.chapterName ?? null,
      units: palaceUnits,
      finalizedCount: rememberedCount,
      totalUnitCount: palaceUnits.length,
      rememberedCount,
      remediatedCount,
      weakCount,
      noQuestionCount,
      syncedPassedCount,
      syncedCount,
      unsyncedReadyCount,
      cleared,
      scheduleCleared,
    })
  }

  const weakUnits = units.filter((u) => u.phase === 'weak_pending' || u.phase === 'remediating')
  const weakQuestionIds = [...new Set(weakUnits.flatMap((u) => u.wrongQuestionIds))]

  const roundSummary: RoundTelemetrySummary = {
    totalUnits: units.length,
    totalPalaces: palaces.length,
    clearedPalaces: palaces.filter((p) => p.cleared).length,
    scheduleClearedPalaces: palaces.filter((p) => p.scheduleCleared).length,
    syncedPassedUnits: units.filter((u) => u.syncState === 'synced' && (u.syncedRating === 3 || u.syncedRating === 4)).length,
    syncedWeakUnits: units.filter((u) => u.syncState === 'synced' && (u.syncedRating === 1 || u.syncedRating === 2)).length,
    syncedTotalUnits: units.filter((u) => u.syncState === 'synced' && u.syncedRating != null).length,
    unsyncedReadyUnits: units.filter((u) => u.needsSync).length,
    savingUnits: units.filter((u) => u.syncState === 'saving').length,
    failedSyncUnits: units.filter((u) => u.syncState === 'failed').length,
    weakUnits: weakUnits.length,
    noQuestionUnits: units.filter((u) => u.phase === 'no_questions').length,
    inProgressOrUntestedUnits: units.filter((u) => u.phase === 'untested' || u.phase === 'in_progress').length,
  }

  return {
    units,
    palaces,
    unitById,
    unitByQuestionId,
    weakUnits,
    weakQuestionIds,
    roundSummary,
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
      } else if (nextUnit.finalizedBy === 'direct') {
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
        tone: 'final',
        summary: `「${nextPalace.title}」全部 ${nextPalace.totalUnitCount} 单元已通过`,
      })
    }
  }

  return events
}
