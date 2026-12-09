import type { RemediationQuestion } from './remediationModel'

export function sortBatchQuestionIds(
  questions: Readonly<Record<string, RemediationQuestion>>,
  rootOrder: ReadonlyMap<number, number>,
): number[] {
  return Object.values(questions).filter((item) => rootOrder.has(item.rootId))
    .sort((a, b) => (a.level - b.level) || ((rootOrder.get(a.rootId) ?? 0) - (rootOrder.get(b.rootId) ?? 0))
      || (Math.abs(a.question.id) - Math.abs(b.question.id)))
    .map((item) => item.question.id)
}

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
