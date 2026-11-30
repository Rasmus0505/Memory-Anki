import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { RemediationRound } from '../remediation/useRemediationSession'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import type { LiveQuizTelemetry } from '../remediation/unitStatusModel'

export interface WrongStone {
  /** Original main-track wrong question id (1 stone per wrong question). */
  id: number
  /** Visual polygon shape variant (0..3) deterministically derived from id. */
  variant: 0 | 1 | 2 | 3
  /** Current R-tier hardness: 1 = fresh R1 clay, 2 = hardened R2 rock, 3+ = deep R3+ basalt. */
  tier: number
  /** Whether this stone has been shattered by answering its R-level question correctly. */
  shattered: boolean
  /** True when the user is currently viewing/answering an R-level AI question targeting this stone. */
  isTarget: boolean
  /** Optional unit id for fallback matching when derivedFromQuestionId is absent. */
  unitId: string | null
}

export interface StoneTransition {
  kind: 'birth' | 'harden' | 'shatter'
  stoneId: number
  tier: number
  variant: 0 | 1 | 2 | 3
}

export interface StoneDiffResult {
  transitions: StoneTransition[]
  allCleared: boolean
}

function inlineAiRootId(question: PalaceQuizQuestion): number | null {
  const meta = question.source_meta
  if (String(meta?.source_kind || '').trim() !== 'external_ai_remediation') return null
  const derived = meta?.derived_from_question_id
  return typeof derived === 'number' && derived > 0 && derived !== question.id ? derived : null
}

function getShapeVariant(id: number): 0 | 1 | 2 | 3 {
  return (Math.abs(id * 2654435761) % 4) as 0 | 1 | 2 | 3
}

export function resolveTargetStoneId(
  item: RemediationQuestionItem | null,
  stones: readonly WrongStone[],
): number | null {
  if (!item || stones.length === 0) return null
  const rootId = item.remediationMeta.rootSourceId
  if (rootId != null && stones.some((s) => s.id === rootId)) {
    return rootId
  }
  const derivedId = item.remediationMeta.derivedFromQuestionId
  if (derivedId != null && stones.some((s) => s.id === derivedId)) {
    return derivedId
  }
  const unitId = item.remediationMeta.unitId
  if (unitId) {
    const unshatteredMatch = stones.find((s) => !s.shattered && s.unitId === unitId)
    if (unshatteredMatch) return unshatteredMatch.id
    const anyUnitMatch = stones.find((s) => s.unitId === unitId)
    if (anyUnitMatch) return anyUnitMatch.id
  }
  return null
}

/**
 * Derive the live list of wrong-question stones from main-track states and all R-level rounds.
 * - Each wrong main question spawns 1 rough stone (tier 1).
 * - Missing its R-level remediation question hardens the stone (tier += 1).
 * - Answering its latest R-level remediation question correctly shatters the stone.
 */
export function buildWrongStones({
  mainQuestions,
  mainStates,
  remediationRounds,
  activeRemediationItem,
  telemetry,
}: {
  mainQuestions: readonly PalaceQuizQuestion[]
  mainStates: Readonly<Record<number, QuizRuntimeState>>
  remediationRounds: readonly RemediationRound[]
  activeRemediationItem: RemediationQuestionItem | null
  telemetry?: LiveQuizTelemetry
}): WrongStone[] {
  const stones: WrongStone[] = []
  const stoneById = new Map<number, WrongStone>()

  const inlineAiQuestions: PalaceQuizQuestion[] = []
  for (const question of mainQuestions) {
    const st = mainStates[question.id]
    if (inlineAiRootId(question) != null) {
      inlineAiQuestions.push(question)
      continue
    }
    if (!st?.resolved || st.correct !== false) continue
    const unit = telemetry?.unitByQuestionId.get(question.id)
    const stone: WrongStone = {
      id: question.id,
      variant: getShapeVariant(question.id),
      tier: 1,
      shattered: unit?.disposition === 'skipped_done',
      isTarget: false,
      unitId: unit?.unitId ?? null,
    }
    stones.push(stone)
    stoneById.set(question.id, stone)
  }

  if (stones.length === 0) return []

  // 随机插入主线的 R 级补漏题：答对敲碎它追溯到的原错题，答错让那块石头再硬一级。
  const mainById = new Map(mainQuestions.map((q) => [q.id, q]))
  for (const question of inlineAiQuestions) {
    const st = mainStates[question.id]
    if (!st?.resolved || typeof st.correct !== 'boolean') continue
    let rootId = inlineAiRootId(question)
    const seen = new Set<number>()
    while (rootId != null && !stoneById.has(rootId) && !seen.has(rootId)) {
      seen.add(rootId)
      const parent = mainById.get(rootId)
      rootId = parent ? inlineAiRootId(parent) : null
    }
    const stone = rootId != null ? stoneById.get(rootId) : undefined
    if (!stone) continue
    if (st.correct) {
      stone.shattered = true
    } else {
      stone.shattered = false
      stone.tier = Math.max(stone.tier + 1, (question.source_meta?.remediation_round ?? 1) + 1)
    }
  }

  const sortedRounds = [...remediationRounds].sort((a, b) => a.roundNumber - b.roundNumber)

  for (const round of sortedRounds) {
    const roundOutcomeByStone = new Map<number, { hasWrong: boolean; allResolvedCorrect: boolean; count: number }>()
    for (const item of round.items) {
      const stoneId = resolveTargetStoneId(item, stones)
      if (stoneId == null) continue
      const st = round.states[item.id]
      const entry = roundOutcomeByStone.get(stoneId) ?? { hasWrong: false, allResolvedCorrect: true, count: 0 }
      entry.count += 1
      if (!st?.resolved || typeof st.correct !== 'boolean') {
        entry.allResolvedCorrect = false
      } else if (!st.correct) {
        entry.hasWrong = true
        entry.allResolvedCorrect = false
      }
      roundOutcomeByStone.set(stoneId, entry)
    }
    for (const [stoneId, outcome] of roundOutcomeByStone) {
      const stone = stoneById.get(stoneId)
      if (!stone || outcome.count === 0) continue
      if (outcome.hasWrong) {
        stone.shattered = false
        stone.tier = Math.max(stone.tier + 1, round.roundNumber + 1)
      } else if (outcome.allResolvedCorrect) {
        stone.shattered = true
      }
    }
  }

  const activeTargetId = resolveTargetStoneId(activeRemediationItem, stones)
  if (activeTargetId != null) {
    const target = stoneById.get(activeTargetId)
    if (target) {
      target.isTarget = true
    }
  }

  return stones
}

/**
 * Diff two snapshots of WrongStones to detect births, hardenings, shatters, and full clear.
 */
export function diffWrongStones(
  prev: readonly WrongStone[],
  next: readonly WrongStone[],
): StoneDiffResult {
  const prevById = new Map(prev.map((s) => [s.id, s]))
  const transitions: StoneTransition[] = []

  for (const stone of next) {
    const before = prevById.get(stone.id)
    if (!before) {
      if (!stone.shattered) {
        transitions.push({
          kind: 'birth',
          stoneId: stone.id,
          tier: stone.tier,
          variant: stone.variant,
        })
      }
      continue
    }

    if (!before.shattered && stone.shattered) {
      transitions.push({
        kind: 'shatter',
        stoneId: stone.id,
        tier: before.tier,
        variant: stone.variant,
      })
    } else if (!stone.shattered && stone.tier > before.tier) {
      transitions.push({
        kind: 'harden',
        stoneId: stone.id,
        tier: stone.tier,
        variant: stone.variant,
      })
    }
  }

  const prevActiveCount = prev.filter((s) => !s.shattered).length
  const nextActiveCount = next.filter((s) => !s.shattered).length
  const allCleared =
    prevActiveCount > 0 &&
    nextActiveCount === 0 &&
    transitions.some((t) => t.kind === 'shatter')

  return { transitions, allCleared }
}
