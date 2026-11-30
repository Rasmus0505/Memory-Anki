import type { FreestyleCard, FreestyleReviewUnitCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizUnitBindingData } from '../quizUnitBindingData'

interface QuizMapGroup {
  unitId: string
  palaceId: number
  card: FreestyleReviewUnitCard | null
  questions: PalaceQuizQuestion[]
}

/** Review units retain their real identities. Remaining playable questions get
 * a navigation group only, never a fabricated review card or FSRS unit. */
export function buildQuizMapGroups(
  questions: readonly PalaceQuizQuestion[],
  cards: readonly FreestyleCard[],
  bindingData: QuizUnitBindingData | null,
): QuizMapGroup[] {
  const groups: QuizMapGroup[] = []
  const seenUnits = new Set<string>()
  const assigned = new Set<number>()
  const nodesByQuestion = new Map<number, Map<number, Set<string>>>()
  for (const edge of bindingData?.bindings ?? []) {
    const palaceId = edge.palace_id ?? edge.target_palace_id
    if (palaceId == null) continue
    const palaces = nodesByQuestion.get(edge.question_id) ?? new Map<number, Set<string>>()
    const nodes = palaces.get(palaceId) ?? new Set<string>()
    nodes.add(edge.node_uid)
    palaces.set(palaceId, nodes)
    nodesByQuestion.set(edge.question_id, palaces)
  }
  for (const card of cards) {
    if (card.type !== 'mindmap_branch' || !card.unit_id || seenUnits.has(card.unit_id)) continue
    seenUnits.add(card.unit_id)
    const members = new Set(bindingData?.members[card.unit_id] ?? card.node_uids)
    const root = bindingData?.roots[card.palace_id]
    const pool = questions.filter((question) => {
      if (!bindingData) return false
      if (question.palace_id !== card.palace_id) return false
      const nodes = nodesByQuestion.get(question.id)?.get(card.palace_id) ?? new Set<string>()
      return (root != null && nodes.size === 1 && nodes.has(root))
        || [...nodes].some((uid) => members.has(uid))
    })
    pool.forEach((question) => assigned.add(question.id))
    groups.push({ unitId: card.unit_id, palaceId: card.palace_id, card, questions: pool })
  }
  const remaining = new Map<number, QuizMapGroup>()
  for (const question of questions) {
    if (assigned.has(question.id) || !question.palace_id) continue
    let group = remaining.get(question.palace_id)
    if (!group) {
      group = { unitId: `quiz-palace:${question.palace_id}`, palaceId: question.palace_id, card: null, questions: [] }
      remaining.set(question.palace_id, group)
      groups.push(group)
    }
    group.questions.push(question)
    assigned.add(question.id)
  }
  return groups
}
