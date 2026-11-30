import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction, type RefObject } from 'react'
import { createOperationId } from '@/modules/practice/application/feedPersistence'
import {
  ensureFreestyleOverlayQuizApi,
} from '@/modules/practice/ui/freestyle/api'
import { overlayFromRound } from './overlayQuizHydrate'
import {
  deletePalaceQuizQuestionApi,
  restorePalaceQuizQuestionApi,
} from '@/modules/quiz/domain/quiz-entity/api'
import { writeQuizSessionState, type QuizRuntimeState } from '@/modules/quiz/public'
import type {
  FreestyleFeedConfig,
  FreestyleOverlayQuizState,
  FreestyleRoundStatePayload,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
import { toast, UNDO_TOAST_DURATION_MS } from '@/shared/feedback/toast'
import { rememberPalaceQuestion } from '@/shared/study-text/studyTextLibrary'

function isAlreadyDeletedQuizQuestionError(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  return message.includes('题目不存在')
}

// Prefer a surviving neighbour over the old numeric index: other questions may
// have been removed (or restored) while the request was in flight.
function reinsertQuestion(
  questions: PalaceQuizQuestion[],
  question: PalaceQuizQuestion,
  originalOrder: number[],
  originalIndex: number,
) {
  const existingIndex = questions.findIndex((item) => item.id === question.id)
  if (existingIndex >= 0) return { questions, index: existingIndex }
  const nextId = originalOrder.slice(originalIndex + 1).find((id) => questions.some((item) => item.id === id))
  const previousId = originalOrder.slice(0, originalIndex).reverse().find((id) => questions.some((item) => item.id === id))
  const index = nextId !== undefined
    ? questions.findIndex((item) => item.id === nextId)
    : previousId !== undefined
      ? questions.findIndex((item) => item.id === previousId) + 1
      : Math.max(0, Math.min(originalIndex, questions.length))
  const next = [...questions]
  next.splice(index, 0, question)
  return { questions: next, index }
}

export interface FreestyleQuestionTrashOptions {
  current: PalaceQuizQuestion | null
  questions: PalaceQuizQuestion[]
  setQuestions: Dispatch<SetStateAction<PalaceQuizQuestion[]>>
  questionStates: Record<number, QuizRuntimeState>
  setQuestionStates: Dispatch<SetStateAction<Record<number, QuizRuntimeState>>>
  questionStatesRef: RefObject<Record<number, QuizRuntimeState>>
  index: number
  setIndex: Dispatch<SetStateAction<number>>
  indexRef: RefObject<number>
  persistProgress: (
    nextIndex: number,
    nextStates: Record<number, QuizRuntimeState>,
  ) => void
  roundIdRef: RefObject<string>
  planVersionRef: RefObject<number>
  storedConfigRef: RefObject<FreestyleFeedConfig>
  onRoundSync: (round: FreestyleRoundStatePayload) => void
  /** Invalidates UI work and toast actions when the window closes or changes source. */
  open?: boolean
  sessionKey?: string
  /** Direct question set: let the opener drop the id from its queue. */
  onQuestionDeleted?: (questionId: number) => void
  /** Direct question set: close the window when nothing is left to answer. */
  onLastQuestionDeleted?: () => void
  setOverlay: Dispatch<SetStateAction<FreestyleOverlayQuizState | null>>
  removedQuestionIdsRef: RefObject<Set<number>>
}

export function useFreestyleQuestionTrash({
  current,
  questions,
  setQuestions,
  setQuestionStates,
  questionStatesRef,
  setIndex,
  indexRef,
  persistProgress,
  roundIdRef,
  planVersionRef,
  storedConfigRef,
  onRoundSync,
  open = true,
  sessionKey,
  onQuestionDeleted,
  onLastQuestionDeleted,
  setOverlay,
  removedQuestionIdsRef,
}: FreestyleQuestionTrashOptions) {
  const questionsRef = useRef(questions)
  const sessionRef = useRef({ active: false, pendingDeletes: new Set<number>() })
  const syncRequestRef = useRef(0)
  useLayoutEffect(() => {
    questionsRef.current = questions
  }, [questions])
  useLayoutEffect(() => {
    const session = { active: open, pendingDeletes: new Set<number>() }
    sessionRef.current = session
    return () => { session.active = false }
  }, [open, sessionKey, roundIdRef, removedQuestionIdsRef])

  // The request owns its original round, never whichever round is current when
  // it finishes. A newer rebuild also supersedes an older one in the same round.
  const syncOverlayQuestionIds = useCallback(async (isCurrent: () => boolean, roundId: string) => {
    if (!roundId || !isCurrent()) return
    const request = ++syncRequestRef.current
    const canApply = () => isCurrent() && request === syncRequestRef.current
    const config = storedConfigRef.current
    const send = (expectedVersion: number) =>
      ensureFreestyleOverlayQuizApi(roundId, {
        operation_id: createOperationId(),
        expected_version: expectedVersion,
        config,
      })
    const applyVersion = (round: FreestyleRoundStatePayload) => {
      if (typeof round.plan_version === 'number' && round.plan_version > 0) {
        planVersionRef.current = round.plan_version
      } else if (typeof round.version === 'number' && round.version > 0) {
        planVersionRef.current = round.version
      }
      onRoundSync(round)
    }
    try {
      let round = await send(planVersionRef.current)
      if (!canApply()) return
      if (round.conflict) {
        applyVersion(round)
        if (!canApply()) return
        round = await send(planVersionRef.current)
      }
      if (!canApply()) return
      applyVersion(round)
      const next = overlayFromRound(round)
      if (next && canApply()) setOverlay(next)
    } catch (error) {
      if (!canApply() || isAlreadyDeletedQuizQuestionError(error)) return
      toast.error(error instanceof Error ? error.message : '同步做题会话失败。')
    }
  }, [onRoundSync, planVersionRef, setOverlay, storedConfigRef])

  const handleDeleteCurrent = useCallback(async () => {
    if (!current || !sessionRef.current.active) return
    const removedQuestion = current
    const removedId = removedQuestion.id
    const session = sessionRef.current
    const roundId = roundIdRef.current
    const removedIds = removedQuestionIdsRef.current
    const isCurrent = () => session.active && sessionRef.current === session && roundIdRef.current === roundId
    if (removedIds.has(removedId)) return
    const snapshotQuestions = questionsRef.current
    const snapshotIndex = snapshotQuestions.findIndex((item) => item.id === removedId)
    if (snapshotIndex < 0) return
    const originalOrder = snapshotQuestions.map((item) => item.id)
    const snapshotState = questionStatesRef.current[removedId]
    const selectedId = snapshotQuestions[indexRef.current]?.id
    // A rebuild started before this mutation no longer describes the local list.
    syncRequestRef.current += 1
    removedIds.add(removedId)
    session.pendingDeletes.add(removedId)
    const nextQuestions = snapshotQuestions.filter((item) => item.id !== removedId)
    const nextStates = { ...questionStatesRef.current }
    delete nextStates[removedId]
    const selectedIndex = nextQuestions.findIndex((item) => item.id === selectedId)
    const nextIndex = selectedIndex >= 0 ? selectedIndex : Math.max(0, Math.min(indexRef.current, nextQuestions.length - 1))
    questionsRef.current = nextQuestions
    setQuestions(nextQuestions)
    questionStatesRef.current = nextStates
    setQuestionStates(nextStates)
    indexRef.current = nextIndex
    setIndex(nextIndex)
    try {
      await deletePalaceQuizQuestionApi(removedId)
    } catch (error) {
      session.pendingDeletes.delete(removedId)
      if (!isAlreadyDeletedQuizQuestionError(error)) {
        if (isCurrent()) {
          removedIds.delete(removedId)
          const selectedId = questionsRef.current[indexRef.current]?.id
          const restored = reinsertQuestion(questionsRef.current, removedQuestion, originalOrder, snapshotIndex)
          const selectedIndex = restored.questions.findIndex((item) => item.id === selectedId)
          const restoredIndex = selectedIndex >= 0 ? selectedIndex : restored.index
          const states = { ...questionStatesRef.current }
          if (snapshotState && states[removedId] === undefined) states[removedId] = snapshotState
          questionsRef.current = restored.questions
          setQuestions(restored.questions)
          questionStatesRef.current = states
          setQuestionStates(states)
          indexRef.current = restoredIndex
          setIndex(restoredIndex)
          persistProgress(restoredIndex, states)
          if (session.pendingDeletes.size === 0) void syncOverlayQuestionIds(isCurrent, roundId)
        }
        toast.error(error instanceof Error ? error.message : '删除失败。')
        return
      }
    }
    session.pendingDeletes.delete(removedId)
    writeQuizSessionState(removedId, {})
    // Do not persist the pre-await snapshot over answers/deletes made meanwhile.
    if (isCurrent()) persistProgress(indexRef.current, questionStatesRef.current)
    let restoring = false
    let restored = false
    toast.success('已移入回收站', {
      duration: UNDO_TOAST_DURATION_MS,
      action: {
        label: '撤销',
        onClick: () => {
          if (restoring || restored) return
          restoring = true
          void (async () => {
            try {
              const res = await restorePalaceQuizQuestionApi(removedId)
              const question = res.item ?? removedQuestion
              rememberPalaceQuestion(question)
              // Undo remains useful after the last question closes the window,
              // but must not inject this question into a reopened/new session.
              if (snapshotState) writeQuizSessionState(question.id, snapshotState)
              if (isCurrent()) {
                syncRequestRef.current += 1
                removedIds.delete(question.id)
                const result = reinsertQuestion(questionsRef.current, question, originalOrder, snapshotIndex)
                const states = { ...questionStatesRef.current }
                if (snapshotState && states[question.id] === undefined) states[question.id] = snapshotState
                questionsRef.current = result.questions
                setQuestions(result.questions)
                questionStatesRef.current = states
                setQuestionStates(states)
                indexRef.current = result.index
                setIndex(result.index)
                persistProgress(result.index, states)
                if (session.pendingDeletes.size === 0) void syncOverlayQuestionIds(isCurrent, roundId)
              }
              restored = true
              toast.success('已恢复题目')
            } catch (error) {
              toast.error(error instanceof Error ? error.message : '恢复失败。')
            } finally {
              restoring = false
            }
          })()
        },
      },
    })
    if (!isCurrent()) return
    onQuestionDeleted?.(removedId)
    if (questionsRef.current.length === 0 && session.pendingDeletes.size === 0) onLastQuestionDeleted?.()
    if (session.pendingDeletes.size === 0) void syncOverlayQuestionIds(isCurrent, roundId)
  }, [
    current,
    indexRef,
    onLastQuestionDeleted,
    onQuestionDeleted,
    persistProgress,
    questionStatesRef,
    roundIdRef,
    removedQuestionIdsRef,
    setIndex,
    setQuestionStates,
    setQuestions,
    syncOverlayQuestionIds,
  ])

  return {
    confirmDialog: null,
    openDeleteConfirm: () => void handleDeleteCurrent(),
  }
}
