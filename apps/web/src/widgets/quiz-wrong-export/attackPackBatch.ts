import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { AttackPackConfig } from './attackPackConfig'

export type AttackSourceDisposition = 'waived' | 'passed'

export interface AttackPackBatch {
  sourceQuestions?: PalaceQuizQuestion[]
  questionIds: number[]
  exportedIds: number[]
  activeSourceIds: number[]
  /** Per-source manual closure so stubborn/missing items never deadlock the batch. */
  sourceDispositions?: Record<number, AttackSourceDisposition>
  /** Sticky once related AI questions have been imported, even if later cleared. */
  hasImportedQuestions?: boolean
}
type DerivedQuestion = PalaceQuizQuestion & { remediationMeta: { derivedFromQuestionId: number | null } }

/** Every branch must end in a correct answer, unless manually closed (`waived`/`passed`). */
export function isAttackSourceComplete(
  sourceId: number,
  items: readonly DerivedQuestion[],
  states: Readonly<Record<number, QuizRuntimeState>>,
  dispositions?: Readonly<Record<number, AttackSourceDisposition>>,
): boolean {
  const disposition = dispositions?.[sourceId]
  if (disposition === 'waived' || disposition === 'passed') return true
  const children = new Map<number, DerivedQuestion[]>()
  for (const item of items) {
    const parent = item.remediationMeta.derivedFromQuestionId
    if (parent != null) children.set(parent, [...(children.get(parent) ?? []), item])
  }
  const complete = (id: number, path: Set<number>): boolean => {
    if (path.has(id)) return false
    const nextPath = new Set(path).add(id)
    const descendants = children.get(id) ?? []
    const state = states[id]
    if (descendants.length) return descendants.every((child) => complete(child.id, nextPath)) && (id === sourceId || state?.resolved === true)
    return id !== sourceId && state?.resolved === true && state.correct === true
  }
  return (children.get(sourceId)?.length ?? 0) > 0 && complete(sourceId, new Set())
}

/** Push unfinished source IDs to the tail of the queue so the user can advance to other batches first. */
export function deferAttackBatchSources(batch: AttackPackBatch, sourceIds: readonly number[]): AttackPackBatch {
  const target = new Set(sourceIds)
  if (target.size === 0) return batch
  const remaining = batch.questionIds.filter((id) => !target.has(id))
  const deferred = batch.questionIds.filter((id) => target.has(id))
  const nextActive = batch.activeSourceIds.filter((id) => !target.has(id))
  return {
    ...batch,
    questionIds: [...remaining, ...deferred],
    exportedIds: batch.exportedIds.filter((id) => !target.has(id)),
    activeSourceIds: nextActive,
    hasImportedQuestions: nextActive.length > 0 ? batch.hasImportedQuestions : false,
  }
}

export function selectAttackBatchIds(batch: AttackPackBatch | undefined, questions: readonly PalaceQuizQuestion[], config: Pick<AttackPackConfig, 'sourceCountMode' | 'sourceCount' | 'sourcePercent'>): number[] {
  const ids = batch?.questionIds ?? [...new Set(questions.map((q) => q.id))]
  const exported = new Set(batch?.exportedIds ?? [])
  const remaining = ids.filter((id) => !exported.has(id))
  const size = config.sourceCountMode === 'count' ? config.sourceCount
    : config.sourceCountMode === 'percent' ? Math.ceil(ids.length * config.sourcePercent / 100) : remaining.length
  return remaining.slice(0, Math.max(1, size))
}
