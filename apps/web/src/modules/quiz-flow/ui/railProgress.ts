import type { QuizFlowPalace, QuizFlowUnit } from '../model/types'

/**
 * 章节地图的完成口径（单元 / 宫殿 / 章节 / 学科共用）：
 * - 有题的一层，全部题目作答完即「做完」；
 * - 宫殿被跳过、单元被标掌握（写入排期）也算「做完」，但展示上与真正做完区分；
 * - 做完之后仍有错题的，显示 ✓ 同时保留「错N」，直到重做改对才消失。
 * 顶部计数与每行计数都走这里，避免两处口径不一致。
 */
export interface Tally {
  /** 题目总数，0 表示无题 */
  total: number
  answered: number
  wrong: number
  /** 错题里补漏还没补完的（补完 = 改对 / 掌握 / 放过） */
  openWrong: number
  /** 有题的单元数 */
  units: number
  unitsDone: number
  /** 有题且全部做完 */
  done: boolean
}

export const EMPTY_TALLY: Tally = { total: 0, answered: 0, wrong: 0, openWrong: 0, units: 0, unitsDone: 0, done: false }

export function unitTally(unit: QuizFlowUnit, rated: boolean, openWrong: number = unit.wrong): Tally {
  const total = unit.question_ids.length
  if (!total) return EMPTY_TALLY
  const answered = Math.min(unit.answered, total)
  const done = rated || answered >= total
  return { total, answered, wrong: unit.wrong, openWrong, units: 1, unitsDone: done ? 1 : 0, done }
}

export function palaceTally(
  palace: QuizFlowPalace,
  isRated: (unit: QuizFlowUnit) => boolean,
  openWrong: number = palace.wrong,
): Tally {
  const total = palace.question_ids.length
  if (!total) return EMPTY_TALLY
  const answered = Math.min(palace.answered, total)
  const liveUnits = palace.units.filter((unit) => unit.question_ids.length > 0)
  const unitsDoneCount = liveUnits.filter((unit) => isRated(unit) || unit.answered >= unit.question_ids.length).length
  const done = palace.skipped || answered >= total || (liveUnits.length > 0 && unitsDoneCount === liveUnits.length)
  if (!liveUnits.length) {
    return { total, answered, wrong: palace.wrong, openWrong, units: 1, unitsDone: done ? 1 : 0, done }
  }
  return {
    total,
    answered,
    wrong: palace.wrong,
    openWrong,
    units: liveUnits.length,
    unitsDone: done ? liveUnits.length : unitsDoneCount,
    done,
  }
}

export function aggregateTallies(list: readonly Tally[]): Tally {
  const live = list.filter((tally) => tally.total > 0)
  if (!live.length) return EMPTY_TALLY
  return {
    total: live.reduce((sum, t) => sum + t.total, 0),
    answered: live.reduce((sum, t) => sum + t.answered, 0),
    wrong: live.reduce((sum, t) => sum + t.wrong, 0),
    openWrong: live.reduce((sum, t) => sum + t.openWrong, 0),
    units: live.reduce((sum, t) => sum + t.units, 0),
    unitsDone: live.reduce((sum, t) => sum + t.unitsDone, 0),
    done: live.every((t) => t.done),
  }
}
