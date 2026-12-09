/** AI 补漏题的单元/宫殿归属解析：按单元提示、派生原题、绑定数据依次推断。 */
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { RemediationQuestionItem } from './remediationJsonParser'
import type { QuizUnitBindingData } from '../quizUnitBindingData'

export interface KnownRemediationUnit {
  unitId: string
  palaceId: number
  title: string
  palaceTitle?: string
}

export function resolveCardTitle(card: Extract<FreestyleCard, { type: 'mindmap_branch' }>): string {
  return (
    card.context_path.find((node) => node.uid === card.anchor_uid)?.text
    || card.context_path.at(-1)?.text
    || card.palace_title
    || ''
  )
}

export function normalizeUnitLookup(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

function parseVirtualPalaceUnitId(unitId: string | null | undefined): number | null {
  if (!unitId) return null
  const match = unitId.match(/^(?:quiz-palace|palace):(\d+)$/)
  if (!match) return null
  const parsed = Number(match[1])
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

interface CandidateUnitEntry {
  unitId: string
  palaceId: number
  title: string
  palaceTitle: string
  card?: Extract<FreestyleCard, { type: 'mindmap_branch' }>
}

function findUnitByHint(
  pool: readonly CandidateUnitEntry[],
  rawUnitHint: string,
  requiredPalaceId: number | null,
): CandidateUnitEntry | undefined {
  const key = normalizeUnitLookup(rawUnitHint)
  if (!key) return undefined
  const scoped = requiredPalaceId ? pool.filter((u) => u.palaceId === requiredPalaceId) : pool
  const exact = scoped.find((u) => (
    u.unitId === rawUnitHint
    || normalizeUnitLookup(u.title) === key
    || (Boolean(u.palaceTitle) && normalizeUnitLookup(u.palaceTitle) === key)
  ))
  if (exact) return exact
  if (key.length < 2) return undefined
  return scoped.find((u) => {
    const title = normalizeUnitLookup(u.title)
    const palaceTitle = normalizeUnitLookup(u.palaceTitle)
    return (
      (title.length >= 2 && (title.includes(key) || key.includes(title)))
      || (palaceTitle.length >= 2 && (palaceTitle.includes(key) || key.includes(palaceTitle)))
    )
  })
}

export function resolveUnitAndPalace({
  rawPalaceId,
  rawUnitHint,
  targetNodeId,
  derivedFromQuestionId,
  cards,
  knownUnits,
  allowedUnitIds,
  bindingData,
  mainQuestions,
  fallbackPalaceId,
  fallbackUnitId,
}: {
  rawPalaceId: number | null
  rawUnitHint?: string
  targetNodeId: string
  derivedFromQuestionId: number | null
  cards: readonly FreestyleCard[]
  knownUnits?: readonly KnownRemediationUnit[]
  allowedUnitIds?: readonly string[]
  bindingData: QuizUnitBindingData | null
  mainQuestions: readonly PalaceQuizQuestion[]
  fallbackPalaceId: number | null
  fallbackUnitId?: string | null
}): { palaceId: number; unitId: string; cardId: string; resolvedNodeId: string; rootSourceId: number | null } {
  const branchCards = cards.filter(
    (c): c is Extract<FreestyleCard, { type: 'mindmap_branch' }> => c.type === 'mindmap_branch' && Boolean(c.unit_id),
  )

  const unitMap = new Map<string, CandidateUnitEntry>()
  for (const card of branchCards) {
    if (!unitMap.has(card.unit_id)) {
      unitMap.set(card.unit_id, {
        unitId: card.unit_id,
        palaceId: card.palace_id,
        title: resolveCardTitle(card),
        palaceTitle: card.palace_title || '',
        card,
      })
    }
  }
  for (const unit of knownUnits ?? []) {
    const existing = unitMap.get(unit.unitId)
    if (existing) {
      if (!existing.title && unit.title) existing.title = unit.title
      if (!existing.palaceTitle && unit.palaceTitle) existing.palaceTitle = unit.palaceTitle
    } else if (unit.unitId && unit.palaceId > 0) {
      unitMap.set(unit.unitId, {
        unitId: unit.unitId,
        palaceId: unit.palaceId,
        title: unit.title || '',
        palaceTitle: unit.palaceTitle || '',
      })
    }
  }
  const allUnits = [...unitMap.values()]
  const allowedSet = allowedUnitIds && allowedUnitIds.length > 0 ? new Set(allowedUnitIds) : null
  const preferredUnits = allowedSet ? allUnits.filter((u) => allowedSet.has(u.unitId)) : []

  const origin = mainQuestions.find((q) => q.id === derivedFromQuestionId) as RemediationQuestionItem | undefined
  if (origin?.remediationMeta) {
    const meta = origin.remediationMeta
    return {
      palaceId: meta.palaceId,
      unitId: meta.unitId,
      cardId: meta.cardId,
      resolvedNodeId: meta.targetNodeId,
      rootSourceId: meta.rootSourceId ?? meta.derivedFromQuestionId ?? origin.id,
    }
  }
  let nodeId = targetNodeId
  let palaceId = rawPalaceId ?? 0

  if ((!nodeId || !palaceId) && derivedFromQuestionId != null) {
    const edge = bindingData?.bindings.find((b) => b.question_id === derivedFromQuestionId)
    if (edge) {
      if (!nodeId) nodeId = edge.node_uid
      if (!palaceId) palaceId = edge.target_palace_id ?? edge.palace_id ?? 0
    }
    if (!palaceId) {
      const originQ = mainQuestions.find((q) => q.id === derivedFromQuestionId)
      if (originQ?.palace_id) palaceId = originQ.palace_id
    }
  }

  let matchedUnit: CandidateUnitEntry | undefined
  if (rawUnitHint) {
    if (preferredUnits.length > 0) {
      matchedUnit = findUnitByHint(preferredUnits, rawUnitHint, palaceId || null)
    }
    if (!matchedUnit) {
      matchedUnit = findUnitByHint(allUnits, rawUnitHint, palaceId || null)
    }
  }

  if (!matchedUnit && nodeId) {
    const searchCards = preferredUnits.length > 0
      ? preferredUnits.map((u) => u.card).filter((c): c is NonNullable<typeof c> => Boolean(c))
      : branchCards
    const findByNode = (list: readonly Extract<FreestyleCard, { type: 'mindmap_branch' }>[]) =>
      list.find((c) => {
        if (palaceId && c.palace_id !== palaceId) return false
        const members = bindingData?.members[c.unit_id] ?? c.node_uids
        return members.includes(nodeId)
      })
    const matchedCard = findByNode(searchCards) ?? (searchCards !== branchCards ? findByNode(branchCards) : undefined)
    if (matchedCard) matchedUnit = unitMap.get(matchedCard.unit_id)
  }

  if (!matchedUnit && fallbackUnitId) {
    matchedUnit = unitMap.get(fallbackUnitId)
    if (!matchedUnit) {
      const virtualPalaceId = parseVirtualPalaceUnitId(fallbackUnitId)
      if (virtualPalaceId != null && (!palaceId || palaceId === virtualPalaceId)) {
        const resolvedPalaceId = palaceId || virtualPalaceId
        return {
          palaceId: resolvedPalaceId,
          unitId: fallbackUnitId,
          cardId: '',
          resolvedNodeId: nodeId || bindingData?.roots[resolvedPalaceId] || '',
          rootSourceId: derivedFromQuestionId,
        }
      }
    }
  }

  if (!palaceId && matchedUnit) {
    palaceId = matchedUnit.palaceId
  }

  if (!palaceId) {
    palaceId = preferredUnits[0]?.palaceId ?? fallbackPalaceId ?? allUnits[0]?.palaceId ?? 0
  }

  if (!matchedUnit && palaceId) {
    matchedUnit = preferredUnits.find((u) => u.palaceId === palaceId)
      ?? allUnits.find((u) => u.palaceId === palaceId)
  }
  if (!matchedUnit) {
    matchedUnit = preferredUnits[0] ?? allUnits[0]
  }

  if (!palaceId && matchedUnit) palaceId = matchedUnit.palaceId
  if (!nodeId && matchedUnit?.card) nodeId = matchedUnit.card.anchor_uid || bindingData?.roots[palaceId] || ''
  if (!nodeId && palaceId) nodeId = bindingData?.roots[palaceId] || ''

  return {
    palaceId,
    unitId: matchedUnit?.unitId ?? fallbackUnitId ?? `palace:${palaceId || 'unknown'}`,
    cardId: matchedUnit?.card?.id ?? '',
    resolvedNodeId: nodeId,
    rootSourceId: derivedFromQuestionId,
  }
}
