import type { QuizFlowProgress, QuizFlowSession, QuizFlowUnit } from './types'

/** 分批键：`p:<宫殿>` 或 `u:<单元>`；空 = 全部题目。 */
export type BatchKey = string

export function batchQuestionIds(session: QuizFlowSession, keys: readonly BatchKey[]): Set<number> | null {
  if (!keys.length) return null
  const wanted = new Set(keys)
  const ids = new Set<number>()
  let matched = false
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      for (const palace of chapter.palaces) {
        if (wanted.has(`p:${palace.palace_id}`)) {
          matched = true
          palace.question_ids.forEach((id) => ids.add(id))
        }
        for (const unit of palace.units) {
          if (wanted.has(`u:${unit.unit_id}`)) {
            matched = true
            unit.question_ids.forEach((id) => ids.add(id))
          }
        }
      }
    }
  }
  // 勾选的宫殿/单元已经不在地图里（被移出本轮、清单变了）：这个勾选已失效，当作没勾，
  // 不能因此让整个题目列表变空。
  return matched ? ids : null
}

/**
 * 做题范围：右侧章节地图勾选的宫殿/单元。预习、真题、补漏三段都只看这个范围；
 * 什么都没勾 = 全部。
 */
export interface StudyScope {
  all: boolean
  questionIds: ReadonlySet<number> | null
  unitIds: ReadonlySet<string>
  palaceIds: ReadonlySet<number>
  /** 「整座宫殿」（没有单元）被勾选的宫殿 */
  wholePalaceIds: ReadonlySet<number>
  label: string
}

export function studyScope(session: QuizFlowSession, keys: readonly BatchKey[]): StudyScope {
  const wanted = new Set(keys)
  const unitIds = new Set<string>()
  const palaceIds = new Set<number>()
  const wholePalaceIds = new Set<number>()
  const titles: string[] = []
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      for (const palace of chapter.palaces) {
        if (wanted.has(`p:${palace.palace_id}`)) {
          palaceIds.add(palace.palace_id)
          wholePalaceIds.add(palace.palace_id)
          titles.push(palace.title)
        }
        const picked = palace.units.filter((unit) => wanted.has(`u:${unit.unit_id}`))
        if (!picked.length) continue
        palaceIds.add(palace.palace_id)
        picked.forEach((unit) => unitIds.add(unit.unit_id))
        titles.push(picked.length === palace.units.length || palace.units.length <= 1 ? palace.title : `${palace.title}（${picked.length} 个单元）`)
      }
    }
  }
  const all = !wanted.size || (!unitIds.size && !palaceIds.size)
  const label = all ? '全部题目'
    : titles.length <= 2 ? titles.join('、')
      : `${titles.slice(0, 2).join('、')} 等 ${palaceIds.size} 座宫殿`
  return {
    all,
    questionIds: all ? null : batchQuestionIds(session, keys),
    unitIds,
    palaceIds,
    wholePalaceIds,
    label,
  }
}

/** 一道题（或一条补漏链的根）在不在范围里：按题号、单元、整宫三种归属判断。 */
export function inStudyScope(scope: StudyScope, item: { id?: number; unitId?: string | null; palaceId?: number | null }) {
  if (scope.all) return true
  if (item.id != null && scope.questionIds?.has(item.id)) return true
  if (item.unitId && scope.unitIds.has(item.unitId)) return true
  if (item.palaceId != null && scope.wholePalaceIds.has(item.palaceId)) return true
  if (item.unitId?.startsWith('palace:') && item.palaceId != null && scope.palaceIds.has(item.palaceId)) return true
  return false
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
 * 这一屏按什么顺序做题：本轮题序 → 分批过滤 → 去掉已结算的范围 → （错题优先时）有错题的单元的题提前
 * → 「留后补」的单元放到最后。只是浏览顺序，不改服务器上的题序。
 */
export function visibleQuestionIds(
  session: QuizFlowSession,
  progress: QuizFlowProgress,
  options: { batchKeys: readonly BatchKey[]; wrongFirst: boolean; deferredUnitIds: readonly string[]; settledKeys?: readonly BatchKey[] },
): number[] {
  const batch = batchQuestionIds(session, options.batchKeys)
  let ids = batch ? progress.question_ids.filter((id) => batch.has(id)) : [...progress.question_ids]
  // 提前结算掉的范围：这一轮不再出它的题。
  const settled = options.settledKeys?.length ? batchQuestionIds(session, options.settledKeys) : null
  if (settled) ids = ids.filter((id) => !settled.has(id))
  if (options.wrongFirst) {
    const hoisted = wrongUnitQuestionIds(session.map.units, progress)
    // 已做的题钉在原来的位置不动，只在「还没做」的空位里重排：否则答错一题，同单元剩下的题全冲到最前，
    // 已做的被挤到后面，题号条整个换位、当前题的序号乱跳。
    const resolved = (id: number) => Boolean(progress.states[id]?.resolved)
    const openIds = ids.filter((id) => !resolved(id))
    const reordered = [...openIds.filter((id) => hoisted.has(id)), ...openIds.filter((id) => !hoisted.has(id))]
    let cursor = 0
    ids = ids.map((id) => (resolved(id) ? id : reordered[cursor++]))
  }
  if (options.deferredUnitIds.length) {
    const deferred = new Set<number>()
    const wanted = new Set(options.deferredUnitIds)
    for (const unit of session.map.units) if (wanted.has(unit.unit_id)) unit.question_ids.forEach((id) => deferred.add(id))
    ids = [...ids.filter((id) => !deferred.has(id)), ...ids.filter((id) => deferred.has(id))]
  }
  return ids
}

/** 第一道还没做的题在当前题序里的位置（中途跳过的题靠它找回来）。 */
export function firstOpenIndex(progress: QuizFlowProgress, visible: readonly number[]): number | null {
  const at = visible.findIndex((id) => !progress.states[id]?.resolved)
  return at >= 0 ? at : null
}

/**
 * 「接着做」的位置：做得最靠后的那道题之后的第一道空题。
 * 后面已经没有空题时，回到最早漏掉的那道；全做完返回 null。
 */
export function resumeIndex(progress: QuizFlowProgress, visible: readonly number[]): number | null {
  let frontier = -1
  for (let index = visible.length - 1; index >= 0; index -= 1) {
    if (progress.states[visible[index]]?.resolved) {
      frontier = index
      break
    }
  }
  const after = visible.findIndex((id, index) => index > frontier && !progress.states[id]?.resolved)
  return after >= 0 ? after : firstOpenIndex(progress, visible)
}

export function questionOutcome(progress: QuizFlowProgress, id: number): 'ok' | 'bad' | 'open' {
  const state = progress.states[id]
  if (!state?.resolved) return 'open'
  return state.correct === false ? 'bad' : 'ok'
}
