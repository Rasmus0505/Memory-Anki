import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import {
  AI_REMEDIATION_MAX_AUTO_ROUND,
  type AiRemediationPrefs,
} from '@/shared/preferences/aiRemediationPrefs'
import type { RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { RemediationQuestionItem } from './remediationJsonParser'

export interface InlineAiEntry {
  anchorAfterMainIndex: number
  sourceQuestionId: number
  roundNumber: number
  item: RemediationQuestionItem
  state: QuizRuntimeState
}

export interface InlineAiBlockingState {
  sourceQuestionId: number
  roundNumber: number
  error: string | null
}

export interface InlineAiPendingConfirmation {
  sourceQuestionId: number
  roundNumber: number
  wrongItems: RemediationQuestionItem[]
  unitIds: string[]
}

export interface InlineAiGenerateResult {
  items: RemediationQuestionItem[]
  diagnoses: RemediationDiagnosisEntry[]
}

export function pickRandomInsertIndex(
  currentIndex: number,
  totalMainCount: number,
  rng: () => number = Math.random,
): number {
  const maxIndex = Math.max(currentIndex, totalMainCount - 1)
  const upperBound = Math.min(maxIndex, currentIndex + 4)
  if (upperBound <= currentIndex) return currentIndex
  const span = upperBound - currentIndex
  return currentIndex + Math.floor(rng() * (span + 1))
}

export function useInlineAiRemediation({
  roundId,
  enabled,
  prefs,
  mainQuestions,
  mainQuestionStates,
  currentMainIndex,
  generateForQuestions,
  onAutoImportToRemediation,
  onResolveUnitsPass,
  onUpdateQuestionState,
}: {
  roundId: string
  enabled: boolean
  prefs: AiRemediationPrefs
  mainQuestions: readonly PalaceQuizQuestion[]
  mainQuestionStates: Readonly<Record<number, QuizRuntimeState>>
  currentMainIndex: number
  generateForQuestions: (
    questions: readonly PalaceQuizQuestion[],
    roundNumber: number,
    signal?: AbortSignal,
  ) => Promise<InlineAiGenerateResult | null>
  onAutoImportToRemediation: (
    items: RemediationQuestionItem[],
    diagnoses: readonly RemediationDiagnosisEntry[],
  ) => void
  onResolveUnitsPass?: (unitIds: readonly string[]) => void
  onUpdateQuestionState?: (questionId: number, updater: (prev: QuizRuntimeState) => QuizRuntimeState) => void
}) {
  const [inFlightCount, setInFlightCount] = useState(0)
  const [blockingState, setBlockingState] = useState<InlineAiBlockingState | null>(null)
  const [entries, setEntries] = useState<InlineAiEntry[]>([])
  const [activeInlineId, setActiveInlineId] = useState<number | null>(null)
  const [pendingConfirmation, setPendingConfirmation] =
    useState<InlineAiPendingConfirmation | null>(null)

  const abortRef = useRef(new AbortController())
  const epochRef = useRef(0)
  const inFlightKeysRef = useRef(new Set<string>())
  const completedGroupsRef = useRef(new Set<string>())
  const blockingKeyRef = useRef<string | null>(null)
  const retryRef = useRef<{ questions: readonly PalaceQuizQuestion[]; sourceQuestionId: number; roundNumber: number } | null>(null)
  const triggeredMainIdsRef = useRef<Set<number>>(new Set())
  const afterRoundTriggeredRef = useRef(false)
  const currentMainIndexRef = useRef(currentMainIndex)
  currentMainIndexRef.current = currentMainIndex
  const mainQuestionsRef = useRef(mainQuestions)
  mainQuestionsRef.current = mainQuestions
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  useEffect(() => {
    epochRef.current += 1
    abortRef.current = new AbortController()
    inFlightKeysRef.current.clear()
    completedGroupsRef.current.clear()
    blockingKeyRef.current = null
    retryRef.current = null
    triggeredMainIdsRef.current.clear()
    afterRoundTriggeredRef.current = false
    setInFlightCount(0)
    setBlockingState(null)
    setEntries([])
    setActiveInlineId(null)
    setPendingConfirmation(null)
    return () => {
      epochRef.current += 1
      abortRef.current.abort()
    }
  }, [roundId])

  const runGenerationForSource = useCallback(
    async (
      sourceQuestions: readonly PalaceQuizQuestion[],
      sourceQuestionId: number,
      roundNumber: number,
      mode: 'blocking' | 'interleave' | 'remediation_block',
    ) => {
      const key = `${sourceQuestionId}:${roundNumber}`
      if (inFlightKeysRef.current.has(key)) return
      inFlightKeysRef.current.add(key)
      const runEpoch = epochRef.current
      setInFlightCount((c) => c + 1)
      if (mode === 'blocking') {
        blockingKeyRef.current = key
        retryRef.current = { questions: sourceQuestions, sourceQuestionId, roundNumber }
        setBlockingState({ sourceQuestionId, roundNumber, error: null })
      }
      try {
        const result = await generateForQuestions(sourceQuestions, roundNumber, abortRef.current.signal)
        if (runEpoch !== epochRef.current) return
        if (!result) {
          // 没确认模型（取消）或没配置：后台模式安静跳过，原地等待模式留在「可重试或跳过」。
          if (mode === 'blocking') throw new Error('没有生成：未确认 AI 模型。可重试或跳过。')
          return
        }
        if (result.items.length === 0) {
          throw new Error('未生成可用补漏题，可重试或跳过。')
        }
        onAutoImportToRemediation(result.items, result.diagnoses)
        const isBlocking = mode === 'blocking' && blockingKeyRef.current === key
        const delivery = mode === 'blocking' && !isBlocking
          ? prefsRef.current.placement === 'random_interleave' ? 'interleave' : 'remediation_block'
          : mode
        if (delivery === 'remediation_block') {
          toast.success(`AI 已自动生成 ${result.items.length} 道 R${roundNumber} 补漏题`)
          return
        }

        const nowIdx = currentMainIndexRef.current
        const total = mainQuestionsRef.current.length
        const newEntries: InlineAiEntry[] = result.items.map((item) => ({
          anchorAfterMainIndex:
            isBlocking
              ? nowIdx
              : pickRandomInsertIndex(nowIdx, total),
          sourceQuestionId,
          roundNumber,
          item,
          state: {},
        }))
        setEntries((prev) => [...prev, ...newEntries])
        if (isBlocking) {
          blockingKeyRef.current = null
          retryRef.current = null
          setBlockingState((curr) =>
            curr && curr.sourceQuestionId === sourceQuestionId ? null : curr,
          )
          setActiveInlineId(newEntries[0].item.id)
        } else {
          toast.success(`已插入 ${result.items.length} 道 R${roundNumber} 补漏题到后续题流`)
        }
      } catch (err) {
        if (runEpoch !== epochRef.current) return
        const msg = err instanceof Error ? err.message : 'AI 生成失败'
        if (mode === 'blocking' && blockingKeyRef.current === key) {
          setBlockingState({ sourceQuestionId, roundNumber, error: msg })
        } else {
          toast.error(`后台补漏生成失败：${msg}`)
        }
      } finally {
        if (runEpoch === epochRef.current) {
          inFlightKeysRef.current.delete(key)
          setInFlightCount((c) => Math.max(0, c - 1))
        }
      }
    },
    [generateForQuestions, onAutoImportToRemediation],
  )

  const notifyMainQuestionWrong = useCallback(
    (question: PalaceQuizQuestion) => {
      if (!enabled) return
      const currentPrefs = prefsRef.current
      if (currentPrefs.mode !== 'automatic') return
      if (currentPrefs.triggerTiming === 'after_round') return
      if (triggeredMainIdsRef.current.has(question.id)) return
      triggeredMainIdsRef.current.add(question.id)

      const deliveryMode =
        currentPrefs.triggerTiming === 'blocking'
          ? 'blocking'
          : currentPrefs.placement === 'random_interleave'
            ? 'interleave'
            : 'remediation_block'

      void runGenerationForSource([question], question.id, 1, deliveryMode)
    },
    [enabled, runGenerationForSource],
  )

  // Auto-trigger after_round when all main questions are answered and there are wrong ones.
  const allMainAnswered = useMemo(
    () =>
      mainQuestions.length > 0 &&
      mainQuestions.every((q) => Boolean(mainQuestionStates[q.id]?.resolved)),
    [mainQuestionStates, mainQuestions],
  )

  useEffect(() => {
    if (!enabled || !allMainAnswered) return
    if (prefs.mode !== 'automatic' || prefs.triggerTiming !== 'after_round') return
    if (afterRoundTriggeredRef.current) return
    const wrongQuestions = mainQuestions.filter((q) => {
      const st = mainQuestionStates[q.id]
      return st?.resolved && st.correct === false
    })
    if (wrongQuestions.length === 0) return
    afterRoundTriggeredRef.current = true
    void runGenerationForSource(wrongQuestions, wrongQuestions[0].id, 1, 'remediation_block')
  }, [
    allMainAnswered,
    enabled,
    mainQuestionStates,
    mainQuestions,
    prefs.mode,
    prefs.triggerTiming,
    runGenerationForSource,
  ])

  const activeEntry = useMemo(
    () => entries.find((e) => e.item.id === activeInlineId) ?? null,
    [activeInlineId, entries],
  )

  const activeGroupEntries = useMemo(() => {
    if (!activeEntry) return []
    return entries.filter(
      (e) =>
        e.sourceQuestionId === activeEntry.sourceQuestionId &&
        e.roundNumber === activeEntry.roundNumber,
    )
  }, [activeEntry, entries])

  const triggerNextRoundForConfirmation = useCallback(
    (conf: InlineAiPendingConfirmation) => {
      setPendingConfirmation(null)
      const nextRound = conf.roundNumber + 1
      const deliveryMode =
        prefsRef.current.triggerTiming === 'blocking' ? 'blocking' : 'interleave'
      const sourceQuestions: PalaceQuizQuestion[] = conf.wrongItems.map((item) => item)
      void runGenerationForSource(sourceQuestions, conf.sourceQuestionId, nextRound, deliveryMode)
    },
    [runGenerationForSource],
  )

  // Live escalation switch: if user toggles to 'until_all_correct' while confirmation is open, fire immediately.
  useEffect(() => {
    if (!enabled || !pendingConfirmation) return
    if (
      prefs.mode === 'automatic' &&
      prefs.escalation === 'until_all_correct' &&
      pendingConfirmation.roundNumber < AI_REMEDIATION_MAX_AUTO_ROUND
    ) {
      triggerNextRoundForConfirmation(pendingConfirmation)
    }
  }, [enabled, pendingConfirmation, prefs.escalation, prefs.mode, triggerNextRoundForConfirmation])

  // State updaters must stay pure: React may replay them in StrictMode.
  const updateInlineState = useCallback(
    (questionId: number, updater: (prev: QuizRuntimeState) => QuizRuntimeState) => {
      onUpdateQuestionState?.(questionId, updater)
      setEntries((prev) => prev.map((entry) =>
        entry.item.id === questionId ? { ...entry, state: updater(entry.state) } : entry,
      ))
    },
    [onUpdateQuestionState],
  )

  useEffect(() => {
    if (!activeEntry || activeGroupEntries.length === 0) return
    if (!activeGroupEntries.every((entry) => entry.state.resolved)) return
    const key = `${activeEntry.sourceQuestionId}:${activeEntry.roundNumber}`
    if (completedGroupsRef.current.has(key)) return
    completedGroupsRef.current.add(key)
    const wrongItems = activeGroupEntries
      .filter((entry) => entry.state.correct === false)
      .map((entry) => entry.item)
    if (wrongItems.length === 0) return
    setPendingConfirmation({
      sourceQuestionId: activeEntry.sourceQuestionId,
      roundNumber: activeEntry.roundNumber,
      wrongItems,
      unitIds: [...new Set(wrongItems.map((item) => item.remediationMeta.unitId))],
    })
  }, [activeEntry, activeGroupEntries])

  const handleContinueNextRound = useCallback(() => {
    if (!pendingConfirmation) return
    triggerNextRoundForConfirmation(pendingConfirmation)
  }, [pendingConfirmation, triggerNextRoundForConfirmation])

  const handleMarkConfirmationDone = useCallback(() => {
    if (!pendingConfirmation) return
    onResolveUnitsPass?.(pendingConfirmation.unitIds)
    setPendingConfirmation(null)
    setActiveInlineId(null)
  }, [onResolveUnitsPass, pendingConfirmation])

  const dismissBlockingToBackground = useCallback(() => {
    blockingKeyRef.current = null
    retryRef.current = null
    setBlockingState(null)
  }, [])

  const retryBlocking = useCallback(() => {
    const retry = retryRef.current
    if (retry) void runGenerationForSource(retry.questions, retry.sourceQuestionId, retry.roundNumber, 'blocking')
  }, [runGenerationForSource])

  /**
   * Called before moving from `currentMainIndex` to `nextMainIndex`.
   * Returns true if an inline AI question intercepted navigation and took focus.
   */
  const interceptAdvanceFromMain = useCallback(
    (fromMainIndex: number): boolean => {
      if (activeInlineId != null) {
        if (pendingConfirmation || !activeEntry?.state.resolved) return true
        const currentGroupIdx = activeGroupEntries.findIndex(
          (e) => e.item.id === activeInlineId,
        )
        const nextInGroup =
          currentGroupIdx >= 0 ? activeGroupEntries[currentGroupIdx + 1] : null
        if (nextInGroup) {
          setActiveInlineId(nextInGroup.item.id)
          return true
        }
        setActiveInlineId(null)
        setPendingConfirmation(null)
        return false
      }
      const dueEntry = entries.find(
        (e) => !e.state.resolved && e.anchorAfterMainIndex <= fromMainIndex,
      )
      if (dueEntry) {
        setActiveInlineId(dueEntry.item.id)
        return true
      }
      return false
    },
    [activeEntry, activeGroupEntries, activeInlineId, entries, pendingConfirmation],
  )

  const pendingInlineCount = useMemo(
    () => entries.filter((e) => !e.state.resolved).length,
    [entries],
  )

  return {
    inFlightCount,
    blockingState,
    activeEntry,
    activeGroupEntries,
    pendingConfirmation,
    pendingInlineCount,
    notifyMainQuestionWrong,
    updateInlineState,
    setActiveInlineId,
    handleContinueNextRound,
    handleMarkConfirmationDone,
    dismissBlockingToBackground,
    retryBlocking,
    interceptAdvanceFromMain,
  }
}
