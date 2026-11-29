import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'

export type QuizUnitRating = 1 | 2 | 3
export interface QuizUnitSyncOptions {
  onProgress?: (done: number, total: number) => void
}
export type QuizUnitSyncHandler = (
  items: readonly { cardId: string; rating: QuizUnitRating }[],
  options?: QuizUnitSyncOptions,
) => Promise<void>
export interface QuizUnitResult {
  unitId: string
  cardId: string
  title: string
  answered: number
  total: number
  wrong: number
  rating: QuizUnitRating
  selected: boolean
}

export function summarizeQuizUnitRatings({ questions, states, cards, bindings, rootUids, strict = false, remediatedPassedUnitIds }: {
  questions: readonly PalaceQuizQuestion[]
  states: Readonly<Record<number, QuizRuntimeState>>
  cards: readonly FreestyleCard[]
  bindings: readonly QuizNodeBindingEdge[]
  rootUids: Readonly<Record<number, string>>
  strict?: boolean
  remediatedPassedUnitIds?: ReadonlySet<string>
}): QuizUnitResult[] {
  const result: QuizUnitResult[] = []
  const seen = new Set<string>()
  for (const card of cards) {
    if (card.type !== 'mindmap_branch' || !card.unit_id || seen.has(card.unit_id)) continue
    seen.add(card.unit_id)
    const members = new Set(card.node_uids)
    const pool = questions.filter((question) => {
      if (question.palace_id !== card.palace_id) return false
      const nodes = new Set(bindings.filter((edge) => edge.question_id === question.id
        && (edge.palace_id ?? edge.target_palace_id) === card.palace_id).map((edge) => edge.node_uid))
      const root = rootUids[card.palace_id]
      return (Boolean(root) && nodes.size === 1 && nodes.has(root))
        || [...nodes].some((uid) => members.has(uid))
    })
    const answered = pool.filter((question) => states[question.id]?.resolved === true
      && typeof states[question.id]?.correct === 'boolean')
    if (!answered.length) continue
    const wrong = answered.filter((question) => states[question.id]?.correct === false).length
    const total = pool.length
    const accuracy = (answered.length - wrong) / answered.length
    const light = wrong === 1 && total >= 3 && accuracy >= 0.6
    const remediated = Boolean(remediatedPassedUnitIds?.has(card.unit_id))
    result.push({
      unitId: card.unit_id,
      cardId: card.id,
      title: card.context_path.find((node) => node.uid === card.anchor_uid)?.text
        || card.context_path.at(-1)?.text || card.palace_title || '复习单元',
      answered: answered.length,
      total,
      wrong,
      rating: remediated || wrong === 0 ? 3 : light && !strict ? 2 : 1,
      selected: remediated || wrong > 0 || answered.length === total,
    })
  }
  return result
}
