import { getPalaceEditorApi } from '@/modules/content/public'
import { listPalaceQuizNodeBindingsApi, listPalaceUnitPassStatesApi } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'

export interface QuizUnitBindingData {
  bindings: QuizNodeBindingEdge[]
  roots: Record<number, string>
  members: Record<string, string[]>
}

export function extractQuizPalaceIds(questions: readonly PalaceQuizQuestion[]): number[] {
  return [...new Set(
    questions
      .map((question) => question.palace_id)
      .filter((id): id is number => id != null),
  )].sort((a, b) => a - b)
}

export async function loadQuizUnitBindingData(palaceIds: readonly number[]): Promise<QuizUnitBindingData> {
  if (palaceIds.length === 0) {
    return { bindings: [], roots: {}, members: {} }
  }
  const items = await Promise.all(palaceIds.map(async (id) => {
    const [bindings, editor, units] = await Promise.all([
      listPalaceQuizNodeBindingsApi(id),
      getPalaceEditorApi(id),
      listPalaceUnitPassStatesApi(id),
    ])
    const doc = typeof editor.editor_doc === 'string' ? JSON.parse(editor.editor_doc) : editor.editor_doc
    const data = doc?.root?.data
    return {
      id,
      bindings: bindings.items,
      units: units.items,
      root: String(data?.uid || data?.memoryAnkiId || ''),
    }
  }))
  return {
    bindings: items.flatMap((item) => item.bindings),
    roots: Object.fromEntries(items.map((item) => [item.id, item.root])),
    members: Object.fromEntries(
      items.flatMap((item) => item.units.map((unit) => [unit.unit_id, unit.node_uids])),
    ),
  }
}

export function enrichCardsWithUnitMembers(
  cards: readonly FreestyleCard[],
  members: Readonly<Record<string, string[]>>,
): FreestyleCard[] {
  return cards.map((card) => (
    card.type === 'mindmap_branch'
      ? { ...card, node_uids: members[card.unit_id] ?? card.node_uids }
      : card
  ))
}
