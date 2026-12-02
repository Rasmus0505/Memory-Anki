import { definePersonalPref } from '@/shared/preferences/personalPrefs'
import { isReviewCondensedQuestion, type QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import type { LiveQuizTelemetry, UnitLiveSnapshot } from '../remediation/unitStatusModel'

export type QuizReviewMode = 'probe' | 'full'

export const MAX_DRILLDOWN_EXTRA_QUESTIONS = 3
export const HESITANT_DURATION_MS = 15_000
export const STALE_FAST_STREAK = 2
export const CONDENSED_STALE_STREAK = 2

const MULTI_POINT_TYPES = new Set([
  'matching',
  'categorization',
  'ordering',
  'statement_set',
  'cloze_choice',
])

const MODE_STORAGE_KEY = 'memory-anki:freestyle-quiz-review-mode:v1'

export interface StoredProbeReviewState {
  mode?: QuizReviewMode
  expandedUnitIds?: string[]
  ratedUnits?: Record<string, 1 | 2 | 3 | 4>
}

export interface UnitProbePlan {
  unitId: string
  palaceId: number
  title: string
  totalCount: number
  mainBankCount: number
  freshCondensedCount: number
  staleCondensedCount: number
  probeBudget: number
  probeIds: number[]
  drilldownIds: number[]
  activeIds: number[]
  isDrilledDown: boolean
  skippedCount: number
  answeredCount: number
  wrongCount: number
  allActiveAnswered: boolean
  allActiveCorrect: boolean
  isOldQuestionsStale: boolean
}

export interface ProbeReviewPlan {
  mode: QuizReviewMode
  questions: PalaceQuizQuestion[]
  fullIndices: number[]
  fullToDisplayIndex: Map<number, number>
  savedQuestionCount: number
  unitPlans: Map<string, UnitProbePlan>
  staleUnitIds: string[]
  condensedFreshTotal: number
}

export interface ActiveUnitRatingPrompt {
  unit: UnitLiveSnapshot
  plan: UnitProbePlan
  allCorrect: boolean
  wrongCount: number
  answeredCount: number
  savedCount: number
  isDrilledDown: boolean
}

export function isMultiPointQuestionType(questionType: string | null | undefined): boolean {
  return MULTI_POINT_TYPES.has(String(questionType || '').trim())
}

export function isCondensedQuestionStale(question: PalaceQuizQuestion): boolean {
  if (!isReviewCondensedQuestion(question)) return false
  const signal = question.probe_signal
  if (signal) {
    return signal.consecutive_correct >= CONDENSED_STALE_STREAK
  }
  return question.incorrect_count === 0 && question.correct_count >= CONDENSED_STALE_STREAK
}

export function isMainQuestionDesensitized(question: PalaceQuizQuestion): boolean {
  if (isReviewCondensedQuestion(question)) return false
  const signal = question.probe_signal
  if (signal) {
    return signal.consecutive_fast_correct >= STALE_FAST_STREAK
  }
  return question.incorrect_count === 0 && question.correct_count >= STALE_FAST_STREAK
}

const reviewModeStore = definePersonalPref<QuizReviewMode | null>({
  subKey: 'quiz_review_mode',
  localKey: MODE_STORAGE_KEY,
  fallback: null,
  sanitize: (value) => (value === 'probe' || value === 'full' ? value : null),
  parseLocal: (raw) => raw,
})

export function readStoredDefaultReviewMode(): QuizReviewMode | null {
  return reviewModeStore.read()
}

export function writeStoredDefaultReviewMode(mode: QuizReviewMode): void {
  reviewModeStore.write(mode)
}

export function resolveInitialReviewMode(
  cards: readonly FreestyleCard[],
  persistedRoundMode?: QuizReviewMode | null,
): QuizReviewMode {
  if (persistedRoundMode === 'probe' || persistedRoundMode === 'full') {
    return persistedRoundMode
  }
  const branchCards = cards.filter(
    (card): card is Extract<FreestyleCard, { type: 'mindmap_branch' }> => card.type === 'mindmap_branch',
  )
  const hasScheduledReviewUnit = branchCards.some((card) => card.is_new === false)
  if (!hasScheduledReviewUnit) {
    return 'full'
  }
  return readStoredDefaultReviewMode() ?? 'probe'
}

function buildQuestionNodeCountMap(bindingData: QuizUnitBindingData | null): Map<number, number> {
  const counts = new Map<number, number>()
  if (!bindingData) return counts
  for (const edge of bindingData.bindings) {
    counts.set(edge.question_id, (counts.get(edge.question_id) ?? 0) + 1)
  }
  return counts
}

export function scoreProbeCandidate(
  question: PalaceQuizQuestion,
  nodeCountMap: ReadonlyMap<number, number>,
): number {
  const isCondensed = isReviewCondensedQuestion(question)
  if (isCondensed) {
    if (isCondensedQuestionStale(question)) return -120
    return isMultiPointQuestionType(question.question_type) ? 300 : 240
  }

  let score = 0
  const signal = question.probe_signal
  if (signal?.last_is_correct === false) {
    score += 100
  }
  if (question.incorrect_count > 0) {
    score += 60 + Math.min(30, question.incorrect_count * 10)
  }
  if (signal?.last_duration_ms != null && signal.last_duration_ms >= HESITANT_DURATION_MS) {
    score += 55
  }
  if (question.marked) {
    score += 45
  }
  if (question.attempt_count === 0) {
    score += 35
  }
  const boundNodeCount = nodeCountMap.get(question.id) ?? 0
  if (boundNodeCount > 0) {
    score += Math.min(30, boundNodeCount * 10)
  }
  if (isMainQuestionDesensitized(question)) {
    score -= 80
  }
  return score
}

export function computeUnitProbeBudget({
  unitQuestions,
  card,
  unit,
}: {
  unitQuestions: readonly PalaceQuizQuestion[]
  card?: Extract<FreestyleCard, { type: 'mindmap_branch' }>
  unit: UnitLiveSnapshot
}): number {
  if (unitQuestions.length === 0) return 0
  const freshCondensed = unitQuestions.filter(
    (q) => isReviewCondensedQuestion(q) && !isCondensedQuestionStale(q),
  )
  const freshMultiPoint = freshCondensed.filter((q) => isMultiPointQuestionType(q.question_type))
  if (freshMultiPoint.length > 0) {
    return Math.min(unitQuestions.length, freshMultiPoint.length >= 2 ? 2 : 1)
  }
  if (freshCondensed.length > 0) {
    return Math.min(unitQuestions.length, Math.min(2, freshCondensed.length))
  }

  const mainQuestions = unitQuestions.filter((q) => !isReviewCondensedQuestion(q))
  const wrongCount = mainQuestions.filter(
    (q) => q.incorrect_count > 0 || q.probe_signal?.last_is_correct === false,
  ).length
  const wrongRatio = mainQuestions.length > 0 ? wrongCount / mainQuestions.length : 0
  const isFragile =
    unit.effectiveRating === 1
    || unit.effectiveRating === 2
    || unit.syncedRating === 1
    || unit.syncedRating === 2
    || wrongCount >= 2
    || wrongRatio >= 0.35

  if (isFragile) {
    return Math.min(unitQuestions.length, 3)
  }

  const allNeverWrong = mainQuestions.every((q) => q.incorrect_count === 0)
  const attemptedCount = mainQuestions.filter((q) => q.attempt_count > 0).length
  const fastCount = mainQuestions.filter((q) => isMainQuestionDesensitized(q)).length
  const isStable =
    card?.is_new === false
    && allNeverWrong
    && mainQuestions.length > 0
    && (fastCount >= Math.ceil(mainQuestions.length * 0.5) || attemptedCount >= Math.ceil(mainQuestions.length * 0.5))

  if (isStable) {
    return Math.min(unitQuestions.length, mainQuestions.length <= 6 || fastCount === mainQuestions.length ? 1 : 2)
  }

  return Math.min(unitQuestions.length, 2)
}

export function isUnitOldQuestionsStale(unitQuestions: readonly PalaceQuizQuestion[]): boolean {
  const mainQuestions = unitQuestions.filter((q) => !isReviewCondensedQuestion(q))
  if (mainQuestions.length === 0) return false
  const hasFreshCondensed = unitQuestions.some(
    (q) => isReviewCondensedQuestion(q) && !isCondensedQuestionStale(q),
  )
  if (hasFreshCondensed) return false
  const desensitizedCount = mainQuestions.filter((q) => isMainQuestionDesensitized(q)).length
  const threshold = mainQuestions.length <= 3
    ? mainQuestions.length
    : Math.ceil(mainQuestions.length * 0.6)
  return desensitizedCount >= threshold
}

function buildQuestionUnitMap(
  allQuestions: readonly PalaceQuizQuestion[],
  telemetry: LiveQuizTelemetry,
): Map<string, PalaceQuizQuestion[]> {
  const byId = new Map<number, PalaceQuizQuestion>()
  for (const q of allQuestions) byId.set(q.id, q)

  const unitQuestionsMap = new Map<string, PalaceQuizQuestion[]>()
  const assignedIds = new Set<number>()

  for (const unit of telemetry.units) {
    const list: PalaceQuizQuestion[] = []
    for (const qid of unit.questionIds) {
      const q = byId.get(qid)
      if (q) {
        list.push(q)
        assignedIds.add(q.id)
      }
    }
    unitQuestionsMap.set(unit.unitId, list)
  }

  // Condensed questions carrying explicit `condensed_unit_id` are linked even before bindings refresh.
  for (const q of allQuestions) {
    if (assignedIds.has(q.id)) continue
    const explicitUnitId = q.source_meta?.condensed_unit_id
    if (explicitUnitId && unitQuestionsMap.has(explicitUnitId)) {
      unitQuestionsMap.get(explicitUnitId)!.push(q)
      assignedIds.add(q.id)
    }
  }

  return unitQuestionsMap
}

export function buildProbeReviewPlan({
  allQuestions,
  questionStates,
  telemetry,
  cards,
  bindingData,
  mode,
  manuallyExpandedUnitIds = [],
}: {
  allQuestions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  telemetry: LiveQuizTelemetry
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  mode: QuizReviewMode
  manuallyExpandedUnitIds?: readonly string[]
}): ProbeReviewPlan {
  const cardByUnitId = new Map<string, Extract<FreestyleCard, { type: 'mindmap_branch' }>>()
  for (const card of cards) {
    if (card.type === 'mindmap_branch' && card.unit_id) {
      cardByUnitId.set(card.unit_id, card)
    }
  }

  const nodeCountMap = buildQuestionNodeCountMap(bindingData)
  const unitQuestionsMap = buildQuestionUnitMap(allQuestions, telemetry)
  const manualExpandSet = new Set(manuallyExpandedUnitIds)
  const unitPlans = new Map<string, UnitProbePlan>()
  const staleUnitIds: string[] = []
  let condensedFreshTotal = 0

  for (const unit of telemetry.units) {
    const unitQuestions = unitQuestionsMap.get(unit.unitId) ?? []
    const mainBank = unitQuestions.filter((q) => !isReviewCondensedQuestion(q))
    const freshCondensed = unitQuestions.filter(
      (q) => isReviewCondensedQuestion(q) && !isCondensedQuestionStale(q),
    )
    const staleCondensed = unitQuestions.filter(
      (q) => isReviewCondensedQuestion(q) && isCondensedQuestionStale(q),
    )
    condensedFreshTotal += freshCondensed.length

    const ranked = [...unitQuestions].sort((a, b) => {
      const diff = scoreProbeCandidate(b, nodeCountMap) - scoreProbeCandidate(a, nodeCountMap)
      if (diff !== 0) return diff
      return a.id - b.id
    })

    const probeBudget = computeUnitProbeBudget({
      unitQuestions,
      card: cardByUnitId.get(unit.unitId),
      unit,
    })

    const probeIds = ranked.slice(0, probeBudget).map((q) => q.id)
    const probeIdSet = new Set(probeIds)

    // Drill-down candidates prefer main-bank questions to expose exact gaps on the source bank.
    const drilldownCandidates = [
      ...ranked.filter((q) => !probeIdSet.has(q.id) && !isReviewCondensedQuestion(q)),
      ...ranked.filter((q) => !probeIdSet.has(q.id) && isReviewCondensedQuestion(q)),
    ]
    const drilldownIds = drilldownCandidates
      .slice(0, MAX_DRILLDOWN_EXTRA_QUESTIONS)
      .map((q) => q.id)

    const anyProbeWrong = probeIds.some((qid) => {
      const st = questionStates[qid]
      return st?.resolved === true && st.correct === false
    })
    const anyDrilldownAnswered = drilldownIds.some((qid) => questionStates[qid]?.resolved === true)
    const isDrilledDown =
      drilldownIds.length > 0 && (anyProbeWrong || anyDrilldownAnswered || manualExpandSet.has(unit.unitId))

    // Also keep any question outside probeIds that was already answered in this round visible.
    const alreadyAnsweredExtra = unitQuestions
      .map((q) => q.id)
      .filter((qid) => !probeIdSet.has(qid) && !(isDrilledDown && drilldownIds.includes(qid)) && questionStates[qid]?.resolved === true)

    const activeIds = [
      ...probeIds,
      ...(isDrilledDown ? drilldownIds : []),
      ...alreadyAnsweredExtra,
    ]

    const answeredCount = activeIds.filter((qid) => questionStates[qid]?.resolved === true).length
    const wrongCount = activeIds.filter((qid) => {
      const st = questionStates[qid]
      return st?.resolved === true && st.correct === false
    }).length
    const allActiveAnswered = activeIds.length > 0 && answeredCount === activeIds.length
    const allActiveCorrect = allActiveAnswered && wrongCount === 0
    const skippedCount = Math.max(0, unitQuestions.length - activeIds.length)
    const oldStale = isUnitOldQuestionsStale(unitQuestions)
    if (oldStale) staleUnitIds.push(unit.unitId)

    unitPlans.set(unit.unitId, {
      unitId: unit.unitId,
      palaceId: unit.palaceId,
      title: unit.title,
      totalCount: unitQuestions.length,
      mainBankCount: mainBank.length,
      freshCondensedCount: freshCondensed.length,
      staleCondensedCount: staleCondensed.length,
      probeBudget,
      probeIds,
      drilldownIds,
      activeIds,
      isDrilledDown,
      skippedCount,
      answeredCount,
      wrongCount,
      allActiveAnswered,
      allActiveCorrect,
      isOldQuestionsStale: oldStale,
    })
  }

  // Full mode: keep main-bank questions clean (hide condensed review pool unless a palace ONLY has condensed questions).
  if (mode === 'full' || telemetry.units.length === 0) {
    const palacesWithMainBank = new Set<number>()
    for (const q of allQuestions) {
      if (!isReviewCondensedQuestion(q) && q.palace_id != null) {
        palacesWithMainBank.add(q.palace_id)
      }
    }
    const questions: PalaceQuizQuestion[] = []
    const fullIndices: number[] = []
    const fullToDisplayIndex = new Map<number, number>()
    for (let fullIdx = 0; fullIdx < allQuestions.length; fullIdx += 1) {
      const q = allQuestions[fullIdx]
      if (isReviewCondensedQuestion(q) && q.palace_id != null && palacesWithMainBank.has(q.palace_id)) {
        continue
      }
      fullToDisplayIndex.set(fullIdx, questions.length)
      questions.push(q)
      fullIndices.push(fullIdx)
    }
    return {
      mode: 'full',
      questions,
      fullIndices,
      fullToDisplayIndex,
      savedQuestionCount: 0,
      unitPlans,
      staleUnitIds,
      condensedFreshTotal,
    }
  }

  // Probe mode: emit questions grouped by unit order (unit's probes followed immediately by its drill-down).
  const fullIndexById = new Map<number, number>()
  for (let i = 0; i < allQuestions.length; i += 1) {
    fullIndexById.set(allQuestions[i].id, i)
  }

  const questions: PalaceQuizQuestion[] = []
  const fullIndices: number[] = []
  const fullToDisplayIndex = new Map<number, number>()
  const emittedIds = new Set<number>()

  for (const unit of telemetry.units) {
    const plan = unitPlans.get(unit.unitId)
    if (!plan) continue
    for (const qid of plan.activeIds) {
      if (emittedIds.has(qid)) continue
      const fullIdx = fullIndexById.get(qid)
      if (fullIdx == null) continue
      emittedIds.add(qid)
      fullToDisplayIndex.set(fullIdx, questions.length)
      questions.push(allQuestions[fullIdx])
      fullIndices.push(fullIdx)
    }
  }

  // Preserve any unmapped questions (not bound to any scheduled unit) so nothing silently vanishes.
  const mappedUnitQuestionIds = new Set<number>()
  for (const list of unitQuestionsMap.values()) {
    for (const q of list) mappedUnitQuestionIds.add(q.id)
  }
  for (let fullIdx = 0; fullIdx < allQuestions.length; fullIdx += 1) {
    const q = allQuestions[fullIdx]
    if (mappedUnitQuestionIds.has(q.id) || emittedIds.has(q.id)) continue
    emittedIds.add(q.id)
    fullToDisplayIndex.set(fullIdx, questions.length)
    questions.push(q)
    fullIndices.push(fullIdx)
  }

  let savedQuestionCount = 0
  for (const plan of unitPlans.values()) {
    savedQuestionCount += plan.skippedCount
  }

  return {
    mode: 'probe',
    questions,
    fullIndices,
    fullToDisplayIndex,
    savedQuestionCount,
    unitPlans,
    staleUnitIds,
    condensedFreshTotal,
  }
}

export function resolveUnitRatingPrompt({
  currentQuestion,
  questionStates,
  telemetry,
  probePlan,
  manuallyRatedUnitIds,
}: {
  currentQuestion: PalaceQuizQuestion | null
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  telemetry: LiveQuizTelemetry
  probePlan: ProbeReviewPlan
  manuallyRatedUnitIds?: ReadonlySet<string>
}): ActiveUnitRatingPrompt | null {
  if (probePlan.mode !== 'probe' || !currentQuestion) return null
  if (!questionStates[currentQuestion.id]?.resolved) return null

  const explicitUnitId = currentQuestion.source_meta?.condensed_unit_id
  const unit =
    telemetry.unitByQuestionId.get(currentQuestion.id)
    ?? (explicitUnitId ? telemetry.unitById.get(explicitUnitId) : undefined)
  if (!unit || !unit.cardId) return null
  if (unit.syncState === 'synced' || manuallyRatedUnitIds?.has(unit.unitId)) return null

  const plan = probePlan.unitPlans.get(unit.unitId)
  if (!plan || !plan.allActiveAnswered) return null

  return {
    unit,
    plan,
    allCorrect: plan.allActiveCorrect,
    wrongCount: plan.wrongCount,
    answeredCount: plan.answeredCount,
    savedCount: plan.skippedCount,
    isDrilledDown: plan.isDrilledDown,
  }
}

export function findNextUnansweredProbeIndex({
  questions,
  questionStates,
  afterUnitId,
  telemetry,
}: {
  questions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  afterUnitId: string
  telemetry: LiveQuizTelemetry
}): number | null {
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i]
    if (questionStates[q.id]?.resolved) continue
    const unitId = telemetry.unitByQuestionId.get(q.id)?.unitId ?? q.source_meta?.condensed_unit_id
    if (unitId === afterUnitId) continue
    return i
  }
  return null
}
