import type { QuizFlowProgress, QuizFlowSession, QuizFlowUnit } from './types'

/** 分批键：`p:<宫殿>` 或 `u:<单元>`；空 = 全部题目。 */
export type BatchKey = string

export function batchQuestionIds(session: QuizFlowSession, keys: readonly BatchKey[]): Set<number> | null {
  if (!keys.length) return null
  const wanted = new Set(keys)
  const ids = new Set<number>()
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      for (const palace of chapter.palaces) {
        if (wanted.has(`p:${palace.palace_id}`)) palace.question_ids.forEach((id) => ids.add(id))
        for (const unit of palace.units) {
          if (wanted.has(`u:${unit.unit_id}`)) unit.question_ids.forEach((id) => ids.add(id))
        }
      }
    }
  }
  return ids
}

function wrongUnitQuestionIds(units: readonly QuizFlowUnit[], progress: QuizFlowProgress) {
  const result = new Set<number>()
  for (const unit of units) {
    const hasWrong = unit.question_ids.some((id) => progress.states[id]?.resolved && progress.states[id]?.correct === false)
    if (hasWrong) unit.question_ids.forEach((id) => result.add(id))
  }
  return result
}

/**
 * 这一屏按什么顺序做题：本轮题序 → 分批过滤 → （错题优先时）有错题的单元的题提前
 * → 「留后补」的单元放到最后。只是浏览顺序，不改服务器上的题序。
 */
export function visibleQuestionIds(
  session: QuizFlowSession,
  progress: QuizFlowProgress,
  options: { batchKeys: readonly BatchKey[]; wrongFirst: boolean; deferredUnitIds: readonly string[] },
): number[] {
  const batch = batchQuestionIds(session, options.batchKeys)
  let ids = batch ? progress.question_ids.filter((id) => batch.has(id)) : [...progress.question_ids]
  if (options.wrongFirst) {
    const hoisted = wrongUnitQuestionIds(session.map.units, progress)
    const open = (id: number) => hoisted.has(id) && !progress.states[id]?.resolved
    ids = [...ids.filter(open), ...ids.filter((id) => !open(id))]
  }
  if (options.deferredUnitIds.length) {
    const deferred = new Set<number>()
    const wanted = new Set(options.deferredUnitIds)
    for (const unit of session.map.units) if (wanted.has(unit.unit_id)) unit.question_ids.forEach((id) => deferred.add(id))
    ids = [...ids.filter((id) => !deferred.has(id)), ...ids.filter((id) => deferred.has(id))]
  }
  return ids
}

export function questionOutcome(progress: QuizFlowProgress, id: number): 'ok' | 'bad' | 'open' {
  const state = progress.states[id]
  if (!state?.resolved) return 'open'
  return state.correct === false ? 'bad' : 'ok'
}
