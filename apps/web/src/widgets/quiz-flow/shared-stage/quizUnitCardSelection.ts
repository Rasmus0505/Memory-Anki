import type { FreestyleCard, FreestyleReviewUnitCard } from '@/shared/api/contracts'

export function reviewUnitCardOccurrenceRank(card: FreestyleReviewUnitCard): number {
  if (card.occurrence_kind === 'retry') {
    return 1 + Math.max(0, Number(card.retry_attempt ?? 0))
  }
  return 0
}

/**
 * Deduplicate review-unit cards by `unit_id`, keeping the latest occurrence
 * (retry beats source; higher `retry_attempt` wins; later position breaks ties)
 * while preserving the first-appearance order of each unit.
 */
export function selectLatestReviewUnitCards(
  cards: readonly FreestyleCard[],
): FreestyleReviewUnitCard[] {
  const orderedUnitIds: string[] = []
  const bestByUnit = new Map<string, FreestyleReviewUnitCard>()

  for (const card of cards) {
    if (card.type !== 'mindmap_branch' || !card.unit_id) continue
    const existing = bestByUnit.get(card.unit_id)
    if (!existing) {
      orderedUnitIds.push(card.unit_id)
      bestByUnit.set(card.unit_id, card)
      continue
    }
    if (reviewUnitCardOccurrenceRank(card) >= reviewUnitCardOccurrenceRank(existing)) {
      bestByUnit.set(card.unit_id, card)
    }
  }

  return orderedUnitIds
    .map((unitId) => bestByUnit.get(unitId))
    .filter((card): card is FreestyleReviewUnitCard => Boolean(card))
}
