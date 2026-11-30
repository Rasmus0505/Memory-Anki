import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { AttackPackBatch } from '@/widgets/quiz-wrong-export/attackPackBatch'
import { readAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import {
  parseDiagnosisEntryRecord,
  type RemediationDiagnosisEntry,
} from '@/widgets/quiz-wrong-export/diagnosisMemory'
import {
  formatQuizCorrectAnswer,
  formatQuizSelectedAnswer,
} from '@/widgets/quiz-wrong-export/quizAnswerCopyText'
import type {
  PriorRoundWrongRecord,
  RemediationPromptStrategy,
} from '@/widgets/quiz-wrong-export/remediationPrompts'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import {
  hasPreviewSessionData,
  normalizeStoredPreviewSession,
  type StoredPreviewSession,
} from './previewModel'
import type { RemediationQuestionItem } from './remediationJsonParser'
import type { UnitRemediationDisposition } from './unitStatusModel'
import type { StoredProbeReviewState } from '../review-probe/probeReviewModel'

export interface RemediationRound {
  roundNumber: number
  items: RemediationQuestionItem[]
  states: Record<number, QuizRuntimeState>
  createdAt: number
}

export interface StoredRemediationPayload {
  attackBatch?: AttackPackBatch
  rounds: RemediationRound[]
  activeRoundNumber: number
  activeIndex: number
  activeTrack?: 'preview' | 'main' | 'remediation'
  unitDispositions?: Record<string, UnitRemediationDisposition>
  diagnosisEntries?: RemediationDiagnosisEntry[]
  previewSession?: StoredPreviewSession
  probeReview?: StoredProbeReviewState
}

export const SESSION_STORAGE_PREFIX = 'memory_anki.freestyle_remediation.v1:'
const LEGACY_STRATEGY_STORAGE_KEY = 'memory_anki.freestyle_remediation_strategy.v1'

export function normalizeStoredPayload(
  parsed: Partial<StoredRemediationPayload> | null | undefined,
): StoredRemediationPayload {
  const rounds = Array.isArray(parsed?.rounds) ? parsed.rounds : []
  const activeRoundNumber = Number(parsed?.activeRoundNumber) || (rounds.at(-1)?.roundNumber ?? 1)
  const activeIndex = Math.max(0, Number(parsed?.activeIndex) || 0)
  const rawDiagnoses = Array.isArray(parsed?.diagnosisEntries)
    ? parsed.diagnosisEntries
        .map((entry, idx) => parseDiagnosisEntryRecord(entry, activeRoundNumber, idx))
        .filter((entry): entry is RemediationDiagnosisEntry => Boolean(entry))
    : []
  const preview = parsed?.previewSession ? normalizeStoredPreviewSession(parsed.previewSession) : undefined
  const activeTrack =
    parsed?.activeTrack === 'preview' || parsed?.activeTrack === 'remediation' || parsed?.activeTrack === 'main'
      ? parsed.activeTrack
      : undefined
  const rawProbe = parsed?.probeReview
  const probeReview: StoredProbeReviewState | undefined = rawProbe && typeof rawProbe === 'object'
    ? {
        ...(rawProbe.mode === 'probe' || rawProbe.mode === 'full' ? { mode: rawProbe.mode } : {}),
        ...(Array.isArray(rawProbe.expandedUnitIds)
          ? { expandedUnitIds: [...new Set(rawProbe.expandedUnitIds.map(String).filter(Boolean))] }
          : {}),
        ...(rawProbe.ratedUnits && typeof rawProbe.ratedUnits === 'object'
          ? { ratedUnits: rawProbe.ratedUnits }
          : {}),
      }
    : undefined
  return {
    rounds,
    activeRoundNumber,
    activeIndex,
    ...(activeTrack ? { activeTrack } : {}),
    unitDispositions: parsed?.unitDispositions,
    attackBatch: parsed?.attackBatch,
    ...(rawDiagnoses.length > 0 ? { diagnosisEntries: rawDiagnoses } : {}),
    ...(preview && hasPreviewSessionData(preview) ? { previewSession: preview } : {}),
    ...(probeReview && Object.keys(probeReview).length > 0 ? { probeReview } : {}),
  }
}

export function hasStoredRemediationData(payload: StoredRemediationPayload): boolean {
  if (payload.rounds.length > 0) return true
  if (payload.attackBatch != null) return true
  if (payload.unitDispositions && Object.keys(payload.unitDispositions).length > 0) return true
  if (payload.diagnosisEntries && payload.diagnosisEntries.length > 0) return true
  if (hasPreviewSessionData(payload.previewSession)) return true
  if (payload.probeReview && Object.keys(payload.probeReview).length > 0) return true
  return false
}

export function readStoredSession(roundId: string): StoredRemediationPayload {
  if (!roundId || typeof window === 'undefined') {
    return { rounds: [], activeRoundNumber: 1, activeIndex: 0 }
  }
  try {
    const raw = window.localStorage.getItem(`${SESSION_STORAGE_PREFIX}${roundId}`)
    if (!raw) return { rounds: [], activeRoundNumber: 1, activeIndex: 0 }
    const parsed = JSON.parse(raw) as Partial<StoredRemediationPayload>
    return normalizeStoredPayload(parsed)
  } catch {
    return { rounds: [], activeRoundNumber: 1, activeIndex: 0 }
  }
}

export function writeStoredSession(roundId: string, payload: StoredRemediationPayload) {
  if (!roundId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${SESSION_STORAGE_PREFIX}${roundId}`, JSON.stringify(payload))
  } catch {
    // Ignore quota errors
  }
}

export function readStoredStrategy(): RemediationPromptStrategy {
  if (typeof window === 'undefined') return 'adaptive_tiered'
  const cfg = readAttackPackConfig()
  if (window.localStorage.getItem('memory_anki.attack_pack_config.v1')) {
    return cfg.strategy
  }
  const val = window.localStorage.getItem(LEGACY_STRATEGY_STORAGE_KEY)
  if (
    val === 'adaptive_tiered'
    || val === 'sibling_trap'
    || val === 'exam_transfer'
    || val === 'anchor_breakdown'
    || val === 'raw_only'
  ) {
    return val
  }
  return cfg.strategy
}

export function collectPriorRoundWrongs({
  rounds,
  attackBatchSources,
  mainQuestions,
  mainQuestionStates,
  bindingData,
  cards,
  unitTitleById,
}: {
  rounds: readonly RemediationRound[]
  attackBatchSources?: readonly PalaceQuizQuestion[]
  mainQuestions: readonly PalaceQuizQuestion[]
  mainQuestionStates: Readonly<Record<number, QuizRuntimeState>>
  bindingData: QuizUnitBindingData | null
  cards: readonly FreestyleCard[]
  unitTitleById: ReadonlyMap<string, string>
}): PriorRoundWrongRecord[] {
  const records: PriorRoundWrongRecord[] = []
  const itemById = new Map<number, RemediationQuestionItem>()
  for (const r of rounds) {
    for (const item of r.items) itemById.set(item.id, item)
  }

  const resolveRootId = (item: RemediationQuestionItem): number | null => {
    if (item.remediationMeta.rootSourceId != null) return item.remediationMeta.rootSourceId
    let cursor: number | null = item.remediationMeta.derivedFromQuestionId
    const seen = new Set<number>()
    while (cursor != null && cursor < 0 && !seen.has(cursor)) {
      seen.add(cursor)
      const parent = itemById.get(cursor)
      if (!parent) break
      cursor = parent.remediationMeta.rootSourceId ?? parent.remediationMeta.derivedFromQuestionId
    }
    return cursor
  }

  const activeRoots = new Set<number>()
  for (const r of rounds) {
    for (const item of r.items) {
      const rootId = resolveRootId(item)
      if (rootId != null && rootId > 0) activeRoots.add(rootId)
    }
  }

  if (activeRoots.size > 0) {
    const sourcePool = [...(attackBatchSources ?? []), ...mainQuestions]
    const seenMain = new Set<number>()
    for (const q of sourcePool) {
      if (q.id <= 0 || seenMain.has(q.id) || !activeRoots.has(q.id)) continue
      const st = mainQuestionStates[q.id]
      if (!st?.resolved || st.correct !== false) continue
      seenMain.add(q.id)
      const edge = bindingData?.bindings.find((b) => b.question_id === q.id)
      const card = cards.find(
        (c): c is Extract<FreestyleCard, { type: 'mindmap_branch' }> =>
          c.type === 'mindmap_branch'
          && Boolean(c.unit_id)
          && Boolean(edge?.node_uid)
          && (bindingData?.members[c.unit_id] ?? c.node_uids).includes(edge!.node_uid),
      )
      records.push({
        roundNumber: 0,
        unitTitle: (card?.unit_id ? unitTitleById.get(card.unit_id) : undefined) ?? '主线原题',
        targetNodeId: edge?.node_uid ?? '',
        derivedFromQuestionId: q.id,
        rootSourceId: q.id,
        stem: q.stem,
        selectedAnswer: formatQuizSelectedAnswer(q, st) || '答错',
        correctAnswer: formatQuizCorrectAnswer(q),
      })
    }
  }

  for (const r of rounds) {
    for (const item of r.items) {
      const st = r.states[item.id]
      if (st?.resolved && st.correct === false) {
        const rootId = resolveRootId(item)
        records.push({
          roundNumber: r.roundNumber,
          unitTitle: unitTitleById.get(item.remediationMeta.unitId) ?? item.remediationMeta.unitId,
          targetNodeId: item.remediationMeta.targetNodeId,
          derivedFromQuestionId: item.remediationMeta.derivedFromQuestionId,
          rootSourceId: rootId,
          stem: item.stem,
          selectedAnswer: formatQuizSelectedAnswer(item, st) || '未选',
          correctAnswer: formatQuizCorrectAnswer(item),
          trapNote: item.remediationMeta.trapNote,
        })
      }
    }
  }
  return records
}
