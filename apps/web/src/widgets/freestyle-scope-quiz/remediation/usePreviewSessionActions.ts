import { useCallback, useMemo } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import {
  computeUnitPreviewCoverage,
  EMPTY_PREVIEW_SESSION,
  hasPreviewSessionData,
  matchCoveredNodes,
  type StoredPreviewSession,
  type UnitPreviewCoverage,
} from './previewModel'
import {
  parseExternalAiRemediationJson,
  type KnownRemediationUnit,
  type RemediationParseResult,
  type RemediationQuestionItem,
} from './remediationJsonParser'
import type { StoredRemediationPayload } from './remediationSessionHelpers'

export function usePreviewSessionActions({
  storedPreview,
  cards,
  bindingData,
  mainQuestions,
  allRemediationItems,
  fallbackPalaceId,
  updateStored,
  onEnterPreviewTrack,
}: {
  storedPreview: StoredPreviewSession | undefined
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  mainQuestions: readonly PalaceQuizQuestion[]
  allRemediationItems: readonly RemediationQuestionItem[]
  fallbackPalaceId: number | null
  updateStored: (updater: (prev: StoredRemediationPayload) => StoredRemediationPayload) => void
  onEnterPreviewTrack: () => void
}) {
  const previewSession = useMemo<StoredPreviewSession>(
    () => storedPreview ?? EMPTY_PREVIEW_SESSION,
    [storedPreview],
  )

  const updatePreviewSession = useCallback(
    (updater: (prev: StoredPreviewSession) => StoredPreviewSession) => {
      updateStored((prev) => {
        const current = prev.previewSession ?? EMPTY_PREVIEW_SESSION
        const nextPreview = updater(current)
        return {
          ...prev,
          previewSession: hasPreviewSessionData(nextPreview) ? nextPreview : undefined,
        }
      })
    },
    [updateStored],
  )

  const setPreviewSelectedUnits = useCallback((unitIds: string[]) => {
    const deduped = [...new Set(unitIds.filter(Boolean))]
    updatePreviewSession((prev) => ({ ...prev, selectedUnitIds: deduped }))
  }, [updatePreviewSession])

  const togglePreviewUnit = useCallback((unitId: string) => {
    updatePreviewSession((prev) => {
      const exists = prev.selectedUnitIds.includes(unitId)
      return {
        ...prev,
        selectedUnitIds: exists
          ? prev.selectedUnitIds.filter((id) => id !== unitId)
          : [...prev.selectedUnitIds, unitId],
      }
    })
  }, [updatePreviewSession])

  const togglePreviewPalace = useCallback((palaceUnitIds: readonly string[]) => {
    if (palaceUnitIds.length === 0) return
    updatePreviewSession((prev) => {
      const allSelected = palaceUnitIds.every((id) => prev.selectedUnitIds.includes(id))
      if (allSelected) {
        const drop = new Set(palaceUnitIds)
        return { ...prev, selectedUnitIds: prev.selectedUnitIds.filter((id) => !drop.has(id)) }
      }
      return { ...prev, selectedUnitIds: [...new Set([...prev.selectedUnitIds, ...palaceUnitIds])] }
    })
  }, [updatePreviewSession])

  const recordPreviewUnitNodes = useCallback((patch: Record<string, string[]>) => {
    if (Object.keys(patch).length === 0) return
    updatePreviewSession((prev) => ({
      ...prev,
      unitNodes: { ...prev.unitNodes, ...patch },
    }))
  }, [updatePreviewSession])

  const setPreviewReturnAnchor = useCallback((questionId: number | null) => {
    updatePreviewSession((prev) => ({
      ...prev,
      returnAnchorQuestionId: questionId,
    }))
  }, [updatePreviewSession])

  const parsePreviewDraftText = useCallback((
    rawText: string,
    fallbackUnitId?: string | null,
    liveBindingData?: QuizUnitBindingData | null,
    options?: {
      fallbackPalaceId?: number | null
      allowedUnitIds?: readonly string[]
      knownUnits?: readonly KnownRemediationUnit[]
    },
  ): RemediationParseResult => {
    const effectiveUnitId = fallbackUnitId ?? previewSession.selectedUnitIds[0] ?? null
    const effectiveAllowedUnitIds = options?.allowedUnitIds && options.allowedUnitIds.length > 0
      ? options.allowedUnitIds
      : previewSession.selectedUnitIds.length > 0
        ? previewSession.selectedUnitIds
        : effectiveUnitId
          ? [effectiveUnitId]
          : undefined
    const unitMatchedPalaceId = effectiveUnitId
      ? options?.knownUnits?.find((u) => u.unitId === effectiveUnitId)?.palaceId
        ?? cards.find(
          (c): c is Extract<FreestyleCard, { type: 'mindmap_branch' }> =>
            c.type === 'mindmap_branch' && c.unit_id === effectiveUnitId,
        )?.palace_id
        ?? null
      : null
    return parseExternalAiRemediationJson(rawText, {
      roundNumber: 1,
      promptStrategy: 'anchor_breakdown',
      cards,
      knownUnits: options?.knownUnits,
      allowedUnitIds: effectiveAllowedUnitIds,
      bindingData: liveBindingData ?? bindingData,
      mainQuestions: [...mainQuestions, ...allRemediationItems, ...previewSession.items],
      fallbackPalaceId: options?.fallbackPalaceId ?? unitMatchedPalaceId ?? fallbackPalaceId,
      fallbackUnitId: effectiveUnitId,
      isPreview: true,
    })
  }, [allRemediationItems, bindingData, cards, fallbackPalaceId, mainQuestions, previewSession.items, previewSession.selectedUnitIds])

  const importPreviewItems = useCallback((
    items: RemediationQuestionItem[],
    unitNodesPatch?: Record<string, string[]>,
  ) => {
    if (items.length === 0) return
    updatePreviewSession((prev) => {
      const nextUnitNodes = unitNodesPatch ? { ...prev.unitNodes, ...unitNodesPatch } : prev.unitNodes
      const nextCovered: Record<string, string[]> = { ...prev.coveredByUnit }
      for (const item of items) {
        const uid = item.remediationMeta.unitId
        const known = nextUnitNodes[uid] ?? []
        const rawCov = item.remediationMeta.coveredNodes ?? []
        const matched = matchCoveredNodes(known, rawCov)
        if (matched.length > 0) {
          nextCovered[uid] = [...new Set([...(nextCovered[uid] ?? []), ...matched])]
        }
      }
      return {
        ...prev,
        items: [...prev.items, ...items],
        activeIndex: prev.items.length,
        unitNodes: nextUnitNodes,
        coveredByUnit: nextCovered,
      }
    })
    onEnterPreviewTrack()
  }, [onEnterPreviewTrack, updatePreviewSession])

  const updatePreviewState = useCallback((
    questionId: number,
    updater: (current: QuizRuntimeState) => QuizRuntimeState,
  ) => {
    updatePreviewSession((prev) => ({
      ...prev,
      states: { ...prev.states, [questionId]: updater(prev.states[questionId] ?? {}) },
    }))
  }, [updatePreviewSession])

  const setPreviewActiveIndex = useCallback((index: number) => {
    updatePreviewSession((prev) => ({
      ...prev,
      activeIndex: Math.max(0, Math.min(Math.max(0, prev.items.length - 1), index)),
    }))
  }, [updatePreviewSession])

  const clearPreviewSession = useCallback(() => {
    updateStored((prev) => ({
      ...prev,
      previewSession: undefined,
    }))
    toast.success('已清空本轮预习基础题。')
  }, [updateStored])

  const previewCoverageByUnit = useMemo<ReadonlyMap<string, UnitPreviewCoverage>>(() => {
    const map = new Map<string, UnitPreviewCoverage>()
    const unitIds = new Set<string>([
      ...Object.keys(previewSession.unitNodes),
      ...Object.keys(previewSession.coveredByUnit),
      ...previewSession.selectedUnitIds,
      ...previewSession.items.map((item) => item.remediationMeta.unitId),
    ])
    for (const card of cards) {
      if (card.type === 'mindmap_branch' && card.unit_id) unitIds.add(card.unit_id)
    }
    for (const uid of unitIds) {
      map.set(uid, computeUnitPreviewCoverage(uid, previewSession))
    }
    return map
  }, [cards, previewSession])

  return {
    previewSession,
    previewCoverageByUnit,
    setPreviewSelectedUnits,
    togglePreviewUnit,
    togglePreviewPalace,
    recordPreviewUnitNodes,
    setPreviewReturnAnchor,
    parsePreviewDraftText,
    importPreviewItems,
    updatePreviewState,
    setPreviewActiveIndex,
    clearPreviewSession,
  }
}
