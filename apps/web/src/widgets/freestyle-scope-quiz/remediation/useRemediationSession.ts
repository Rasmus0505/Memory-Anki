import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getFreestyleRemediationSessionApi,
  saveFreestyleRemediationSessionApi,
} from '@/modules/practice/ui/freestyle/api'
import {
  createPalaceQuizQuestionApi,
  mutatePalaceQuizNodeBindingsApi,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import type {
  PriorRoundWrongRecord,
  RemediationPromptStrategy,
} from '@/widgets/quiz-wrong-export/remediationPrompts'
import {
  deferAttackBatchSources,
  isAttackSourceComplete,
  selectAttackBatchIds,
  type AttackPackBatch,
  type AttackSourceDisposition,
} from '@/widgets/quiz-wrong-export/attackPackBatch'
import {
  readAttackPackConfig,
  saveAttackPackConfig,
  type AttackPackConfig,
} from '@/widgets/quiz-wrong-export/attackPackConfig'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import {
  parseExternalAiRemediationJson,
  toCollectableDraft,
  type RemediationParseResult,
  type RemediationQuestionItem,
} from './remediationJsonParser'
import type { RemediationItemSummary, UnitRemediationDisposition } from './unitStatusModel'

export interface RemediationRound {
  roundNumber: number
  items: RemediationQuestionItem[]
  states: Record<number, QuizRuntimeState>
  createdAt: number
}

interface StoredRemediationPayload {
  attackBatch?: AttackPackBatch
  rounds: RemediationRound[]
  activeRoundNumber: number
  activeIndex: number
  unitDispositions?: Record<string, UnitRemediationDisposition>
}

const SESSION_STORAGE_PREFIX = 'memory_anki.freestyle_remediation.v1:'
const LEGACY_STRATEGY_STORAGE_KEY = 'memory_anki.freestyle_remediation_strategy.v1'
const REMOTE_SAVE_DEBOUNCE_MS = 350

function normalizeStoredPayload(parsed: Partial<StoredRemediationPayload> | null | undefined): StoredRemediationPayload {
  const rounds = Array.isArray(parsed?.rounds) ? parsed.rounds : []
  const activeRoundNumber = Number(parsed?.activeRoundNumber) || (rounds.at(-1)?.roundNumber ?? 1)
  const activeIndex = Math.max(0, Number(parsed?.activeIndex) || 0)
  return {
    rounds,
    activeRoundNumber,
    activeIndex,
    unitDispositions: parsed?.unitDispositions,
    attackBatch: parsed?.attackBatch,
  }
}

function hasStoredRemediationData(payload: StoredRemediationPayload): boolean {
  if (payload.rounds.length > 0) return true
  if (payload.attackBatch != null) return true
  if (payload.unitDispositions && Object.keys(payload.unitDispositions).length > 0) return true
  return false
}

function readStoredSession(roundId: string): StoredRemediationPayload {
  if (!roundId || typeof window === 'undefined') {
    return { rounds: [], activeRoundNumber: 1, activeIndex: 0 }
  }
  try {
    const raw = window.localStorage.getItem(`${SESSION_STORAGE_PREFIX}${roundId}`)
    if (!raw) return { rounds: [], activeRoundNumber: 1, activeIndex: 0 }
    const parsed = JSON.parse(raw) as Partial<StoredRemediationPayload>
    return normalizeStoredPayload(parsed)
  } catch {
    return { rounds: [], activeRoundNumber: 1, activeIndex: 0 }
  }
}

function writeStoredSession(roundId: string, payload: StoredRemediationPayload) {
  if (!roundId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${SESSION_STORAGE_PREFIX}${roundId}`, JSON.stringify(payload))
  } catch {
    // Ignore quota errors
  }
}

function readStoredStrategy(): RemediationPromptStrategy {
  if (typeof window === 'undefined') return 'adaptive_tiered'
  const cfg = readAttackPackConfig()
  if (window.localStorage.getItem('memory_anki.attack_pack_config.v1')) {
    return cfg.strategy
  }
  const val = window.localStorage.getItem(LEGACY_STRATEGY_STORAGE_KEY)
  if (
    val === 'adaptive_tiered'
    || val === 'sibling_trap'
    || val === 'exam_transfer'
    || val === 'anchor_breakdown'
    || val === 'raw_only'
  ) {
    return val
  }
  return cfg.strategy
}

export function useRemediationSession({
  roundId,
  cards,
  bindingData,
  mainQuestions,
  fallbackPalaceId,
}: {
  roundId: string
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  mainQuestions: readonly PalaceQuizQuestion[]
  fallbackPalaceId: number | null
}) {
  const [stored, setStored] = useState<StoredRemediationPayload>(() => readStoredSession(roundId))
  const [activeTrack, setActiveTrack] = useState<'main' | 'remediation'>('main')
  const [promptStrategy, setPromptStrategyState] = useState<RemediationPromptStrategy>(readStoredStrategy)
  const [collectingId, setCollectingId] = useState<number | null>(null)

  const roundIdRef = useRef(roundId)
  const storedRef = useRef(stored)
  storedRef.current = stored
  const serverVersionRef = useRef(0)
  const dirtyRef = useRef(false)
  const writeGenerationRef = useRef(0)
  const saveTimerRef = useRef<number | null>(null)
  const pendingSaveRef = useRef<{ roundId: string; payload: StoredRemediationPayload; generation: number } | null>(null)

  const pushToServer = useCallback((targetRoundId: string, payload: StoredRemediationPayload, generation: number) => {
    if (!targetRoundId || typeof window === 'undefined' || typeof saveFreestyleRemediationSessionApi !== 'function') return
    void Promise.resolve(saveFreestyleRemediationSessionApi(targetRoundId, payload as unknown as Record<string, unknown>))
      .then((res) => {
        if (roundIdRef.current !== targetRoundId) return
        if (typeof res?.version === 'number' && res.version > serverVersionRef.current) {
          serverVersionRef.current = res.version
        }
        if (writeGenerationRef.current === generation) {
          dirtyRef.current = false
        }
      })
      .catch(() => {
        // Keep localStorage intact; offline mutation queue will replay if network was down.
      })
  }, [])

  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current != null && typeof window !== 'undefined') {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const pending = pendingSaveRef.current
    if (!pending) return
    pendingSaveRef.current = null
    pushToServer(pending.roundId, pending.payload, pending.generation)
  }, [pushToServer])

  const scheduleRemoteSave = useCallback((targetRoundId: string, payload: StoredRemediationPayload) => {
    if (!targetRoundId || typeof window === 'undefined') return
    dirtyRef.current = true
    writeGenerationRef.current += 1
    const generation = writeGenerationRef.current
    pendingSaveRef.current = { roundId: targetRoundId, payload, generation }
    if (saveTimerRef.current != null) {
      window.clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      const pending = pendingSaveRef.current
      if (!pending) return
      pendingSaveRef.current = null
      pushToServer(pending.roundId, pending.payload, pending.generation)
    }, REMOTE_SAVE_DEBOUNCE_MS)
  }, [pushToServer])

  useEffect(() => {
    roundIdRef.current = roundId
    serverVersionRef.current = 0
    dirtyRef.current = false
    const localInitial = readStoredSession(roundId)
    storedRef.current = localInitial
    setStored(localInitial)
    setActiveTrack('main')

    if (!roundId || typeof window === 'undefined') return undefined

    let cancelled = false
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null

    const syncFromServer = () => {
      if (cancelled || !roundId || dirtyRef.current || typeof getFreestyleRemediationSessionApi !== 'function') return
      void Promise.resolve(getFreestyleRemediationSessionApi(roundId, controller ? { signal: controller.signal } : undefined))
        .then((res) => {
          if (cancelled || roundIdRef.current !== roundId || dirtyRef.current) return
          if (!res) return
          if (res.exists) {
            const remotePayload = normalizeStoredPayload(res.payload as Partial<StoredRemediationPayload>)
            const incomingVersion = Number(res.version) || 0
            if (incomingVersion > serverVersionRef.current) {
              serverVersionRef.current = incomingVersion
              writeStoredSession(roundId, remotePayload)
              storedRef.current = remotePayload
              setStored(remotePayload)
            }
          } else if (hasStoredRemediationData(storedRef.current)) {
            // Migrate existing local-only remediation session (e.g. desktop R1) up to the server.
            writeGenerationRef.current += 1
            pushToServer(roundId, storedRef.current, writeGenerationRef.current)
          }
        })
        .catch(() => {
          // Offline or backend unavailable: stay on localStorage seamlessly.
        })
    }

    syncFromServer()

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave()
      } else if (document.visibilityState === 'visible') {
        syncFromServer()
      }
    }
    const handlePageHide = () => {
      flushPendingSave()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', handlePageHide)

    return () => {
      cancelled = true
      controller?.abort()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
      flushPendingSave()
    }
  }, [flushPendingSave, pushToServer, roundId])

  const updateStored = useCallback((updater: (prev: StoredRemediationPayload) => StoredRemediationPayload) => {
    setStored((prev) => {
      const next = updater(prev)
      storedRef.current = next
      writeStoredSession(roundId, next)
      scheduleRemoteSave(roundId, next)
      return next
    })
  }, [roundId, scheduleRemoteSave])

  const setPromptStrategy = useCallback((strategy: RemediationPromptStrategy) => {
    setPromptStrategyState(strategy)
    saveAttackPackConfig({ ...readAttackPackConfig(), strategy })
  }, [])

  const latestRoundNumber = useMemo(
    () => stored.rounds.reduce((max, r) => Math.max(max, r.roundNumber), 0),
    [stored.rounds],
  )

  const currentRound = useMemo(
    () => stored.rounds.find((r) => r.roundNumber === stored.activeRoundNumber) ?? stored.rounds.at(-1) ?? null,
    [stored.activeRoundNumber, stored.rounds],
  )

  const allItems = useMemo(
    () => stored.rounds.flatMap((r) => r.items),
    [stored.rounds],
  )

  const allItemSummaries = useMemo<RemediationItemSummary[]>(
    () => allItems.map((item) => ({
      id: item.id,
      unitId: item.remediationMeta.unitId,
      palaceId: item.remediationMeta.palaceId,
      roundNumber: item.remediationMeta.round,
    })),
    [allItems],
  )

  const allStates = useMemo<Record<number, QuizRuntimeState>>(() => {
    const merged: Record<number, QuizRuntimeState> = {}
    for (const r of stored.rounds) {
      Object.assign(merged, r.states)
    }
    return merged
  }, [stored.rounds])

  const remediatedPassedUnitIds = useMemo(() => {
    const passed = new Set<string>()
    const latestByUnit = new Map<string, RemediationRound['items']>()
    const roundNumByUnit = new Map<string, number>()

    for (const r of stored.rounds) {
      for (const item of r.items) {
        const uid = item.remediationMeta.unitId
        const prevRound = roundNumByUnit.get(uid) ?? 0
        if (r.roundNumber > prevRound) {
          roundNumByUnit.set(uid, r.roundNumber)
          latestByUnit.set(uid, [item])
        } else if (r.roundNumber === prevRound) {
          latestByUnit.get(uid)?.push(item)
        }
      }
    }

    for (const [uid, items] of latestByUnit.entries()) {
      if (items.length === 0) continue
      const allPass = items.every((item) => {
        const st = allStates[item.id]
        return st?.resolved === true && st?.correct === true
      })
      if (allPass) passed.add(uid)
    }
    return passed
  }, [allStates, stored.rounds])

  const unitTitleById = useMemo(() => {
    const map = new Map<string, string>()
    for (const card of cards) {
      if (card.type !== 'mindmap_branch' || !card.unit_id) continue
      const title = card.context_path.find((node) => node.uid === card.anchor_uid)?.text
        || card.context_path.at(-1)?.text
        || card.palace_title
      if (title) map.set(card.unit_id, title)
    }
    return map
  }, [cards])

  const priorRoundWrongs = useMemo<PriorRoundWrongRecord[]>(() => {
    const records: PriorRoundWrongRecord[] = []
    for (const r of stored.rounds) {
      for (const item of r.items) {
        const st = r.states[item.id]
        if (st?.resolved && st.correct === false) {
          const correctKey = item.answer_payload.correct_option_ids?.join(',')
            || item.answer_payload.correct_option_id
            || (item.answer_payload.correct_answer != null ? String(item.answer_payload.correct_answer) : '')
          records.push({
            roundNumber: r.roundNumber,
            unitTitle: unitTitleById.get(item.remediationMeta.unitId) ?? item.remediationMeta.unitId,
            targetNodeId: item.remediationMeta.targetNodeId,
            derivedFromQuestionId: item.remediationMeta.derivedFromQuestionId,
            stem: item.stem,
            selectedAnswer: st.selectedOptionId || st.selectedOptionIds?.join(',') || '未选',
            correctAnswer: correctKey,
            trapNote: item.remediationMeta.trapNote,
          })
        }
      }
    }
    return records
  }, [stored.rounds, unitTitleById])

  const parseDraftText = useCallback((
    rawText: string,
    targetRoundNumber?: number,
    liveBindingData?: QuizUnitBindingData | null,
  ): RemediationParseResult => {
    const roundNumber = targetRoundNumber ?? (latestRoundNumber > 0 && currentRound?.items.length ? latestRoundNumber + 1 : Math.max(1, stored.activeRoundNumber))
    return parseExternalAiRemediationJson(rawText, {
      roundNumber,
      promptStrategy,
      cards,
      bindingData: liveBindingData ?? bindingData,
      mainQuestions: [...(stored.attackBatch?.sourceQuestions ?? []), ...mainQuestions, ...allItems],
      fallbackPalaceId,
    })
  }, [allItems, bindingData, cards, currentRound?.items.length, fallbackPalaceId, latestRoundNumber, mainQuestions, promptStrategy, stored.activeRoundNumber, stored.attackBatch])

  const importParsedItems = useCallback((items: RemediationQuestionItem[]) => {
    if (items.length === 0) return
    const targetRound = items[0].remediationMeta.round
    updateStored((prev) => {
      const existingIdx = prev.rounds.findIndex((r) => r.roundNumber === targetRound)
      const nextRounds = [...prev.rounds]
      if (existingIdx >= 0) {
        const existing = nextRounds[existingIdx]
        nextRounds[existingIdx] = {
          ...existing,
          items: [...existing.items, ...items],
        }
      } else {
        nextRounds.push({
          roundNumber: targetRound,
          items,
          states: {},
          createdAt: Date.now(),
        })
        nextRounds.sort((a, b) => a.roundNumber - b.roundNumber)
      }
      return {
        ...prev,
        rounds: nextRounds,
        attackBatch: prev.attackBatch ? {
          ...prev.attackBatch,
          hasImportedQuestions: prev.attackBatch.hasImportedQuestions || items.some((item) =>
            item.remediationMeta.derivedFromQuestionId != null
            && prev.attackBatch!.activeSourceIds.includes(item.remediationMeta.derivedFromQuestionId)),
        } : undefined,
        activeRoundNumber: targetRound,
        activeIndex: existingIdx >= 0 ? nextRounds[existingIdx].items.length - items.length : 0,
      }
    })
    setActiveTrack('remediation')
  }, [updateStored])

  const updateRemediationState = useCallback((
    questionId: number,
    updater: (current: QuizRuntimeState) => QuizRuntimeState,
  ) => {
    updateStored((prev) => {
      const rounds = prev.rounds.map((r) => {
        if (!r.items.some((item) => item.id === questionId)) return r
        const nextState = updater(r.states[questionId] ?? {})
        return {
          ...r,
          states: { ...r.states, [questionId]: nextState },
        }
      })
      return { ...prev, rounds }
    })
  }, [updateStored])

  const setActiveRoundNumber = useCallback((roundNumber: number) => {
    updateStored((prev) => ({
      ...prev,
      activeRoundNumber: roundNumber,
      activeIndex: 0,
    }))
  }, [updateStored])

  const setActiveIndex = useCallback((index: number) => {
    updateStored((prev) => ({
      ...prev,
      activeIndex: Math.max(0, index),
    }))
  }, [updateStored])

  const prepareNextRound = useCallback(() => {
    const nextRound = Math.max(1, latestRoundNumber + 1)
    updateStored((prev) => ({
      ...prev,
      activeRoundNumber: nextRound,
      activeIndex: 0,
    }))
    setActiveTrack('remediation')
    return nextRound
  }, [latestRoundNumber, updateStored])

  const collectItemToBank = useCallback(async (item: RemediationQuestionItem) => {
    const palaceId = item.remediationMeta.palaceId || fallbackPalaceId
    if (!palaceId || collectingId === item.id) return
    if (item.remediationMeta.savedQuestionId != null) {
      toast.info('这道 AI 题已经收录进题库。')
      return
    }
    setCollectingId(item.id)
    try {
      const saved = await createPalaceQuizQuestionApi(palaceId, toCollectableDraft(item))
      const savedId = saved.item.id
      if (item.remediationMeta.targetNodeId) {
        await mutatePalaceQuizNodeBindingsApi(palaceId, {
          add: [{
            question_id: savedId,
            node_uid: item.remediationMeta.targetNodeId,
            reason: `外部 AI 补漏 R${item.remediationMeta.round}`,
            palace_id: palaceId,
          }],
        }).catch(() => undefined)
      }
      updateStored((prev) => ({
        ...prev,
        rounds: prev.rounds.map((r) => ({
          ...r,
          items: r.items.map((entry) => (
            entry.id === item.id
              ? { ...entry, remediationMeta: { ...entry.remediationMeta, savedQuestionId: savedId } }
              : entry
          )),
        })),
      }))
      toast.success('已收录进题库（已打 AI 补漏标）')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '收录进题库失败。')
    } finally {
      setCollectingId(null)
    }
  }, [collectingId, fallbackPalaceId, updateStored])

  const clearTempRemediation = useCallback(() => {
    updateStored((prev) => ({
      ...prev,
      rounds: [],
      attackBatch: prev.attackBatch ? {
        ...prev.attackBatch,
        hasImportedQuestions: prev.attackBatch.hasImportedQuestions || prev.rounds.some((round) => round.items.some((item) =>
          item.remediationMeta.derivedFromQuestionId != null
          && prev.attackBatch!.activeSourceIds.includes(item.remediationMeta.derivedFromQuestionId))),
      } : undefined,
      activeRoundNumber: 1,
      activeIndex: 0,
      unitDispositions: prev.unitDispositions,
    }))
    setActiveTrack('main')
    toast.success('已清空本轮临时 AI 补漏题。')
  }, [updateStored])

  const unitDispositions = useMemo(
    () => stored.unitDispositions ?? {},
    [stored.unitDispositions],
  )

  const setUnitDisposition = useCallback(
    (
      unitId: string,
      disposition: UnitRemediationDisposition | null,
      unitQuestionIds?: readonly number[],
    ) => {
      updateStored((prev) => {
        const nextDispositions = { ...(prev.unitDispositions ?? {}) }
        if (disposition == null) {
          delete nextDispositions[unitId]
        } else {
          nextDispositions[unitId] = disposition
        }
        let nextBatch = prev.attackBatch
        const relatedIds = unitQuestionIds && unitQuestionIds.length > 0
          ? unitQuestionIds
          : [...new Set(
              prev.rounds
                .flatMap((r) => r.items)
                .filter((item) => item.remediationMeta.unitId === unitId && item.remediationMeta.derivedFromQuestionId != null)
                .map((item) => item.remediationMeta.derivedFromQuestionId as number),
            )]
        if (nextBatch && relatedIds.length > 0) {
          if (disposition === 'skipped_done') {
            const sourceDispositions: Record<number, AttackSourceDisposition> = { ...(nextBatch.sourceDispositions ?? {}) }
            for (const qid of relatedIds) sourceDispositions[qid] = 'passed'
            nextBatch = { ...nextBatch, sourceDispositions }
          } else if (disposition === 'deferred_later') {
            const activeSet = new Set(nextBatch.activeSourceIds)
            const toDefer = relatedIds.filter((qid) => activeSet.has(qid))
            if (toDefer.length > 0) nextBatch = deferAttackBatchSources(nextBatch, toDefer)
          } else if (disposition == null && nextBatch.sourceDispositions) {
            const sourceDispositions: Record<number, AttackSourceDisposition> = { ...nextBatch.sourceDispositions }
            for (const qid of relatedIds) {
              if (sourceDispositions[qid] === 'passed') delete sourceDispositions[qid]
            }
            nextBatch = { ...nextBatch, sourceDispositions }
          }
        }
        return { ...prev, unitDispositions: nextDispositions, attackBatch: nextBatch }
      })
    },
    [updateStored],
  )

  const passedOrSkippedUnitIds = useMemo(() => {
    const merged = new Set(remediatedPassedUnitIds)
    for (const [unitId, disposition] of Object.entries(unitDispositions)) {
      if (disposition === 'skipped_done') merged.add(unitId)
    }
    return merged
  }, [remediatedPassedUnitIds, unitDispositions])

  const nextCopyRoundNumber = useMemo(() => {
    if (!currentRound || currentRound.items.length === 0) return Math.max(1, stored.activeRoundNumber)
    return latestRoundNumber + 1
  }, [currentRound, latestRoundNumber, stored.activeRoundNumber])

  const sourceDispositions = stored.attackBatch?.sourceDispositions
  const pendingActiveSourceIds = useMemo(
    () => (stored.attackBatch?.activeSourceIds ?? []).filter(
      (id) => !isAttackSourceComplete(id, allItems, allStates, sourceDispositions),
    ),
    [allItems, allStates, sourceDispositions, stored.attackBatch?.activeSourceIds],
  )
  const batchLocked = pendingActiveSourceIds.length > 0
  const activeBatchSummary = useMemo(() => {
    const batch = stored.attackBatch
    if (!batch) {
      return {
        activeTotal: 0,
        pendingCount: 0,
        missingImportCount: 0,
        remainingUnexportedCount: 0,
      }
    }
    const importedRoots = new Set(
      allItems
        .map((item) => item.remediationMeta.derivedFromQuestionId)
        .filter((id): id is number => id != null),
    )
    const missingImportCount = pendingActiveSourceIds.filter((id) => !importedRoots.has(id)).length
    const exportedSet = new Set(batch.exportedIds)
    const remainingUnexportedCount = batch.questionIds.filter((id) => !exportedSet.has(id)).length
    return {
      activeTotal: batch.activeSourceIds.length,
      pendingCount: pendingActiveSourceIds.length,
      missingImportCount,
      remainingUnexportedCount,
    }
  }, [allItems, pendingActiveSourceIds, stored.attackBatch])

  const resolveActiveBatch = useCallback(
    (mode: 'waive' | 'pass' | 'defer', affectedUnitIds: readonly string[] = []) => {
      updateStored((prev) => {
        const batch = prev.attackBatch
        const prevItems = prev.rounds.flatMap((r) => r.items)
        const prevStates: Record<number, QuizRuntimeState> = {}
        for (const r of prev.rounds) Object.assign(prevStates, r.states)
        const pendingIds = (batch?.activeSourceIds ?? []).filter(
          (id) => !isAttackSourceComplete(id, prevItems, prevStates, batch?.sourceDispositions),
        )
        let nextBatch = batch
        const nextUnitDispositions = { ...(prev.unitDispositions ?? {}) }

        if (batch && pendingIds.length > 0) {
          if (mode === 'defer') {
            nextBatch = deferAttackBatchSources(batch, pendingIds)
          } else {
            const nextSourceDispositions: Record<number, AttackSourceDisposition> = {
              ...(batch.sourceDispositions ?? {}),
            }
            const tag: AttackSourceDisposition = mode === 'pass' ? 'passed' : 'waived'
            for (const id of pendingIds) nextSourceDispositions[id] = tag
            nextBatch = { ...batch, sourceDispositions: nextSourceDispositions }
          }
        }

        if (mode === 'pass') {
          const targetUnits = new Set(affectedUnitIds)
          if (targetUnits.size === 0) {
            const pendingSet = new Set(pendingIds)
            for (const item of prevItems) {
              const st = prevStates[item.id]
              const isWrong = st?.resolved && st.correct === false
              const inPending = item.remediationMeta.derivedFromQuestionId != null
                && pendingSet.has(item.remediationMeta.derivedFromQuestionId)
              if (isWrong || inPending) targetUnits.add(item.remediationMeta.unitId)
            }
          }
          for (const unitId of targetUnits) {
            nextUnitDispositions[unitId] = 'skipped_done'
          }
        }

        return {
          ...prev,
          attackBatch: nextBatch,
          unitDispositions: nextUnitDispositions,
        }
      })

      if (mode === 'defer') {
        toast.info('已将本批未过题后置，可先练下一批')
      } else if (mode === 'pass') {
        toast.success('本批已标为掌握，已解锁下一批')
      } else {
        toast.info('已放过本批（保留薄弱评分），已解锁下一批')
      }
    },
    [updateStored],
  )

  const canReselectAttackBatch = batchLocked && !stored.attackBatch?.hasImportedQuestions
    && !allItems.some((item) => item.remediationMeta.derivedFromQuestionId != null
      && stored.attackBatch?.activeSourceIds.includes(item.remediationMeta.derivedFromQuestionId))
  const reselectAttackBatch = useCallback(() => {
    if (!canReselectAttackBatch) return
    updateStored((prev) => {
      const batch = prev.attackBatch
      if (!batch || batch.hasImportedQuestions || prev.rounds.some((round) => round.items.some((item) =>
        item.remediationMeta.derivedFromQuestionId != null && batch.activeSourceIds.includes(item.remediationMeta.derivedFromQuestionId)))) return prev
      return { ...prev, attackBatch: {
        ...batch,
        exportedIds: batch.exportedIds.filter((id) => !batch.activeSourceIds.includes(id)),
        activeSourceIds: [],
        hasImportedQuestions: false,
      } }
    })
  }, [canReselectAttackBatch, updateStored])
  const prepareAttackBatch = useCallback((questions: readonly PalaceQuizQuestion[], config: AttackPackConfig) => {
    const existing = stored.attackBatch
    if (batchLocked && existing) {
      const unresolvedRoots = pendingActiveSourceIds
      const descendants = new Set(unresolvedRoots)
      let changed = true
      while (changed) {
        changed = false
        for (const item of allItems) {
          if (item.remediationMeta.derivedFromQuestionId != null && descendants.has(item.remediationMeta.derivedFromQuestionId) && !descendants.has(item.id)) {
            descendants.add(item.id)
            changed = true
          }
        }
      }
      const wrongs = allItems.filter((item) => descendants.has(item.id) && allStates[item.id]?.resolved && allStates[item.id]?.correct === false && !isAttackSourceComplete(item.id, allItems, allStates, existing.sourceDispositions))
      const selected = wrongs.length ? wrongs : (existing.sourceQuestions ?? mainQuestions).filter((q) => unresolvedRoots.includes(q.id))
      return { questions: selected, commit: () => undefined }
    }
    const ids = selectAttackBatchIds(existing, questions, config)
    if (!ids.length) { toast.info('全部原题已完成攻坚。'); return null }
    const pool = new Map([...(existing?.sourceQuestions ?? []), ...mainQuestions, ...questions].map((q) => [q.id, q]))
    const selected = ids.flatMap((id) => pool.has(id) ? [pool.get(id)!] : [])
    if (selected.length !== ids.length) { toast.error('部分原题未加载，无法导出下一批。'); return null }
    return {
      questions: selected,
      commit: () => updateStored((prev) => ({ ...prev, attackBatch: {
        ...prev.attackBatch,
        sourceQuestions: existing?.sourceQuestions ?? [...questions],
        questionIds: existing?.questionIds ?? [...new Set(questions.map((q) => q.id))],
        exportedIds: [...new Set([...(existing?.exportedIds ?? []), ...ids])],
        activeSourceIds: ids,
        hasImportedQuestions: false,
      } })),
    }
  }, [allItems, allStates, batchLocked, mainQuestions, pendingActiveSourceIds, stored.attackBatch, updateStored])

  return {
    attackBatch: stored.attackBatch,
    batchLocked,
    activeBatchSummary,
    resolveActiveBatch,
    canReselectAttackBatch,
    reselectAttackBatch,
    prepareAttackBatch,
    rounds: stored.rounds,
    currentRound,
    activeRoundNumber: stored.activeRoundNumber,
    activeIndex: stored.activeIndex,
    activeTrack,
    setActiveTrack,
    promptStrategy,
    setPromptStrategy,
    allItems,
    allItemSummaries,
    allStates,
    remediatedPassedUnitIds: passedOrSkippedUnitIds,
    unitDispositions,
    setUnitDisposition,
    priorRoundWrongs,
    nextCopyRoundNumber,
    tempQuestionCount: allItems.length,
    collectingId,
    parseDraftText,
    importParsedItems,
    updateRemediationState,
    setActiveRoundNumber,
    setActiveIndex,
    prepareNextRound,
    collectItemToBank,
    clearTempRemediation,
  }
}
