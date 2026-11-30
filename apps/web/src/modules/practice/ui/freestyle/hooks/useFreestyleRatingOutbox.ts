import { useCallback, useEffect, useRef } from 'react'
import type {
  FreestyleUnitEncounterState,
  UnitRating,
} from '@/modules/practice/public'
import type { FreestyleCard, FreestyleRoundStatePayload } from '@/shared/api/contracts'
import {
  rateFreestyleRoundUnitsBatchApi,
} from '@/modules/practice/ui/freestyle/api'
import { isMindMapBranchCard } from '@/modules/practice/ui/freestyle/model/freestyle-cards'
import { operationId } from '@/modules/practice/ui/freestyle/model/freestyleUnitReviewSession'
import {
  freestyleRatingSaves,
  prepareRatingTarget,
  syncRatingIntents,
} from '@/modules/practice/ui/freestyle/model/ratingSaveRuntime'
import type { RatedUnitResult, RatingTarget } from '@/modules/practice/ui/freestyle/model/ratingSaveStore'
import type { RatingLedgerHandlers } from '@/modules/practice/ui/freestyle/model/ratingSaveLedger'
import {
  useRatingSaveFailedCount,
  useRatingSaveLedger,
} from '@/modules/practice/ui/freestyle/hooks/useFreestyleRatingSaves'
import { isPermanentUnitAbsence } from '@/modules/practice/ui/freestyle/model/freestyleStaleRecovery'
import { SUPERSEDED_RATING_TOAST_COPY } from '@/modules/practice/ui/freestyle/model/freestyleRatingCopy'
import { recordSessionRecorderUiAction } from '@/shared/debug/session-recorder'

export const RATING_NOT_SAVED_COPY = '这一次没有保存成功'

export interface SyncRatingsOptions {
  onProgress?: (done: number, total: number) => void
}

export interface BackgroundRatingResult {
  /** Sent to the outbox (保存中 until acknowledged). */
  queued: number
  /** Already acknowledged at this grade: nothing to send. */
  unchanged: number
  /** Not a rateable review-unit card (quiz, removed from this round, gone). */
  skipped: number
}

/**
 * Page-level owner of the rating outbox:
 * - applies every acknowledgement to the round ledger (single owner, card mounted or not);
 * - rates cards from 随心列表 without moving the feed;
 * - exposes the 未保存 count for the HUD.
 */
export function useFreestyleRatingOutbox(input: {
  roundId: string
  cards: FreestyleCard[]
  encounters: Record<string, FreestyleUnitEncounterState>
  excludedIds: ReadonlySet<string>
  planVersion: number
  viewingCardId: string | null
  ensureUnitEncounter: (cardId: string, unitRevision: number, allowRenew: boolean) => FreestyleUnitEncounterState
  adoptRound: (round: FreestyleRoundStatePayload) => void
  encounterChange: (cardId: string, encounter: FreestyleUnitEncounterState) => void
  branchComplete: RatingLedgerHandlers['branchComplete']
  ratingSettled: NonNullable<RatingLedgerHandlers['ratingSettled']>
  cardSaveFailed: (message: string, cardId: string) => void
  staleDrop: (cardId: string, options?: { force?: boolean }) => void
}) {
  const latest = useRef(input)
  latest.current = input
  // Encounters written by this ledger before the next render reaches it.
  const writtenRef = useRef(new Map<string, FreestyleUnitEncounterState>())
  const seenEncountersRef = useRef(input.encounters)
  if (seenEncountersRef.current !== input.encounters) {
    seenEncountersRef.current = input.encounters
    writtenRef.current.clear()
  }

  useRatingSaveLedger({
    roundId: input.roundId,
    previousEncounter: (cardId) => writtenRef.current.get(cardId) ?? latest.current.encounters[cardId],
    adoptRound: (round) => latest.current.adoptRound(round),
    encounterChange: (cardId, encounter) => {
      writtenRef.current.set(cardId, encounter)
      latest.current.encounterChange(cardId, encounter)
    },
    branchComplete: (cardId, options) => latest.current.branchComplete(cardId, options),
    ratingSettled: (cardId, passed, rating, meta) => latest.current.ratingSettled(cardId, passed, rating, meta),
    saveFailed: (event) => {
      if (event.type === 'undoFailed') {
        latest.current.cardSaveFailed('取消评分没有成功，请再点一次。', event.cardId)
        return
      }
      recordSessionRecorderUiAction('error', '应用错误')
      // 终态：不是掉网，是这次尝试已经被后面的练习取代；重试永远不会成功。
      latest.current.cardSaveFailed(
        event.failure === 'superseded' ? SUPERSEDED_RATING_TOAST_COPY : RATING_NOT_SAVED_COPY,
        event.cardId,
      )
    },
    staleDrop: (cardId, error) => {
      latest.current.staleDrop(cardId, isPermanentUnitAbsence(error) ? { force: true } : undefined)
    },
  })

  const failedCount = useRatingSaveFailedCount(input.roundId)

  // 未保存 grades are shared through the server: load them when the round opens and
  // again when this window regains focus, so a failure on another device shows here.
  useEffect(() => {
    const roundId = input.roundId
    if (!roundId) return
    const prepareFor = (cardId: string) => {
      const card = latest.current.cards.find((item) => item.id === cardId)
      if (!card || !isMindMapBranchCard(card) || !card.unit_id || card.unit_revision == null) return null
      return () => {
        const encounter = latest.current.ensureUnitEncounter(card.id, card.unit_revision!, true)
        return prepareRatingTarget(card, encounter, roundId)
      }
    }
    const refresh = () => {
      void syncRatingIntents(roundId, prepareFor)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [input.roundId])

  /**
   * Rate cards in the background, each through the same per-card path a tap on
   * the card uses. The feed does not move. A card without an open glance gets
   * one first (the card's own unit-session start), then the rating.
   */
  const rateCards = useCallback((
    cardIds: readonly string[],
    rating: UnitRating,
    options: { toggle?: boolean } = {},
  ): BackgroundRatingResult => {
    const current = latest.current
    const store = freestyleRatingSaves()
    const result: BackgroundRatingResult = { queued: 0, unchanged: 0, skipped: 0 }
    const roundId = current.roundId
    for (const cardId of new Set(cardIds)) {
      const card = current.cards.find((item) => item.id === cardId)
      if (
        !roundId
        || !card
        || !isMindMapBranchCard(card)
        || !card.unit_id
        || card.unit_revision == null
        || current.excludedIds.has(cardId)
      ) {
        result.skipped += 1
        continue
      }
      const entry = store.getEntry(roundId, cardId)
      const acknowledged = entry?.status === 'saved' && entry.ackedRating === rating
      if (acknowledged) {
        // A single row tap on the lit grade clears it, like the card's own bar.
        if (options.toggle && store.requestUndo({ roundId, cardId, clearAll: true })) {
          result.queued += 1
        } else {
          result.unchanged += 1
        }
        continue
      }
      const encounter = current.ensureUnitEncounter(card.id, card.unit_revision, true)
      const target: RatingTarget | null = encounter.status === 'open' && encounter.sessionId
        ? {
            encounterId: encounter.encounterId,
            unitId: card.unit_id,
            sessionId: encounter.sessionId,
            unitRevision: encounter.unitRevision,
          }
        : null
      store.submit({
        roundId,
        cardId,
        occurrenceId: card.occurrence_kind === 'retry' ? card.id : '',
        rating,
        planVersion: current.planVersion,
        target,
        prepare: target ? null : () => prepareRatingTarget(card, encounter, roundId),
        // Only the card under the viewport keeps its glance open; it closes on leave.
        closeAfterAck: cardId !== current.viewingCardId,
        suppressAutoAdvance: true,
      })
      result.queued += 1
    }
    return result
  }, [])

  const syncQueueRef = useRef<Promise<void>>(Promise.resolve())

  const syncRatings = useCallback((
    items: readonly { cardId: string; rating: 1 | 2 | 3 | 4 }[],
    options?: SyncRatingsOptions,
  ): Promise<void> => {
    const initial = latest.current
    const roundId = initial.roundId
    const selected = [...new Map(items.map((item) => [item.cardId, item])).values()]
    if (!roundId || selected.some(({ cardId }) => {
      if (initial.excludedIds.has(cardId)) return true
      const card = initial.cards.find((candidate) => candidate.id === cardId)
      return !card || !isMindMapBranchCard(card) || !card.unit_id || card.unit_revision == null
    })) {
      return Promise.reject(new Error('本轮复习单元已变化，请重新预览。'))
    }
    if (selected.length === 0) return Promise.resolve()

    const runBatch = async () => {
      const store = freestyleRatingSaves()
      const current = latest.current
      if (current.roundId !== roundId) {
        throw new Error('本轮复习单元已变化，请重新预览。')
      }

      const failures: string[] = []
      const pending: Array<{
        cardId: string
        occurrenceId: string
        rating: 1 | 2 | 3 | 4
        operationId: string
        target: RatingTarget
        closeAfter: boolean
      }> = []
      let alreadyDone = 0

      for (const item of selected) {
        const card = current.cards.find((candidate) => candidate.id === item.cardId)
        if (
          !card
          || !isMindMapBranchCard(card)
          || !card.unit_id
          || card.unit_revision == null
          || current.excludedIds.has(item.cardId)
        ) {
          failures.push('本轮复习单元已变化')
          continue
        }

        const existing = store.getEntry(roundId, item.cardId)
        const alreadySaved = (existing?.status === 'saved' && existing.ackedRating === item.rating)
          || (!existing && current.encounters[item.cardId]?.selectedRating === item.rating)
        if (alreadySaved) {
          alreadyDone += 1
          continue
        }

        const encounter = current.ensureUnitEncounter(card.id, card.unit_revision, true)
        pending.push({
          cardId: item.cardId,
          occurrenceId: card.occurrence_kind === 'retry' ? card.id : '',
          rating: item.rating,
          operationId: operationId(),
          target: {
            encounterId: encounter.encounterId,
            unitId: card.unit_id,
            sessionId: encounter.status === 'open' && encounter.sessionId ? encounter.sessionId : '',
            unitRevision: encounter.unitRevision,
          },
          closeAfter: item.cardId !== current.viewingCardId,
        })
      }

      options?.onProgress?.(alreadyDone, selected.length)

      if (pending.length > 0) {
        const response = await rateFreestyleRoundUnitsBatchApi(roundId, {
          expected_version: current.planVersion,
          items: pending.map((entry) => ({
            operation_id: entry.operationId,
            card_id: entry.cardId,
            occurrence_id: entry.occurrenceId,
            encounter_id: entry.target.encounterId,
            rating: entry.rating,
            study_session_id: entry.target.sessionId,
            unit_id: entry.target.unitId,
            unit_revision: entry.target.unitRevision,
            close_after: entry.closeAfter,
          })),
        })

        if (latest.current.roundId !== roundId) {
          throw new Error('本轮复习单元已变化，请重新预览。')
        }

        const resultByCard = new Map(
          (response.results ?? []).map((result) => [result.card_id, result]),
        )
        const acked: Array<{
          cardId: string
          occurrenceId: string
          rating: UnitRating
          operationId: string
          target: RatingTarget
          item: RatedUnitResult | null
          replayed: boolean
        }> = []

        for (const entry of pending) {
          const result = resultByCard.get(entry.cardId)
          if (!result) {
            failures.push('服务端未返回该单元的同步结果')
            continue
          }
          if (result.status === 'failed') {
            failures.push(result.error || '评分未保存')
            continue
          }
          acked.push({
            cardId: entry.cardId,
            occurrenceId: entry.occurrenceId,
            rating: entry.rating,
            operationId: entry.operationId,
            target: entry.target,
            item: (result.item as RatedUnitResult | null) ?? null,
            replayed: result.status === 'replayed',
          })
        }

        store.adoptBatchAcks(roundId, acked, response.round ?? null)
      }

      options?.onProgress?.(selected.length, selected.length)

      if (failures.length > 0) {
        const succeeded = selected.length - failures.length
        const message = failures.length === 1 && selected.length === 1
          ? failures[0]
          : `已同步 ${succeeded}/${selected.length} 个单元，${failures.length} 个未保存（${failures[0]}）；可重试，已保存的不会重复评分。`
        throw new Error(message)
      }
    }

    const next = syncQueueRef.current.then(runBatch, runBatch)
    syncQueueRef.current = next.catch(() => undefined)
    return next
  }, [])

  const retryUnsaved = useCallback(() => freestyleRatingSaves().retryFailed(latest.current.roundId), [])
  const undoUnitRating = useCallback((cardId: string) => {
    const roundId = latest.current.roundId
    if (!roundId || !cardId) return false
    return freestyleRatingSaves().requestUndo({ roundId, cardId, clearAll: true })
  }, [])

  return { rateCards, syncRatings, failedCount, retryUnsaved, undoUnitRating }
}
