import type { RemediationQuestion } from './remediationModel'

/**
 * 补漏练习初始排序：按级别（R1 -> R2 -> ...）、错题根顺序、临时题号绝对值排。
 * 只用于「进入练习时」和「给新到达的一批后台题排序」；正在做题的队列永远不重排。
 */
export function sortBatchQuestionIds(
  questions: Readonly<Record<string, RemediationQuestion>>,
  rootOrder: ReadonlyMap<number, number>,
): number[] {
  return Object.values(questions)
    .filter((item) => rootOrder.has(item.rootId))
    .sort((a, b) => (a.level - b.level)
      || ((rootOrder.get(a.rootId) ?? 0) - (rootOrder.get(b.rootId) ?? 0))
      || (Math.abs(a.question.id) - Math.abs(b.question.id)))
    .map((item) => item.question.id)
}

/**
 * 冻结顺序 + 尾部追加：
 * - 已经在队列里的题，相对顺序永远不变（哪怕删掉后撤销，也能回到原位）；
 * - 后台新生成 / 新导入的题按自身顺序追加到队尾，不插到前面或中间打乱正在做的题。
 */
export function appendNewQuestionIds(
  pinnedOrder: readonly number[],
  incomingOrdered: readonly number[],
): { order: number[]; appended: number[] } {
  if (!pinnedOrder.length) {
    const seen = new Set<number>()
    const unique: number[] = []
    for (const id of incomingOrdered) {
      if (seen.has(id)) continue
      seen.add(id)
      unique.push(id)
    }
    return { order: unique, appended: unique }
  }
  const seen = new Set(pinnedOrder)
  const appended: number[] = []
  for (const id of incomingOrdered) {
    if (seen.has(id)) continue
    seen.add(id)
    appended.push(id)
  }
  if (!appended.length) return { order: [...pinnedOrder], appended: [] }
  return { order: [...pinnedOrder, ...appended], appended }
}

/**
 * 按题号钉住当前位置：
 * - 当前题仍在列表里时始终停在它上面（哪怕前面有题被移除或筛选变化）；
 * - 当前题已不在列表里时，按 fallbackCursor 夹紧到有效下标。
 */
export function resolvePinnedCursor(
  list: readonly number[],
  activeQuestionId: number | null,
  fallbackCursor: number,
): number {
  if (!list.length) return 0
  if (activeQuestionId != null) {
    const index = list.indexOf(activeQuestionId)
    if (index >= 0) return index
  }
  return Math.max(0, Math.min(fallbackCursor, list.length - 1))
}
