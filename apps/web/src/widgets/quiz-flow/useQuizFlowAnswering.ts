import { useCallback, useMemo, useRef, useState } from 'react'
import {
  beginQuizQuestionMarkRequest,
  commitQuizQuestionMark,
  deletePalaceQuizQuestionApi,
  restorePalaceQuizQuestionApi,
  updatePalaceQuizQuestionApi,
  buildDraftFromForm,
  useQuizAttemptOrchestration,
  useQuizDwellMs,
  soundMark,
  type QuizAttemptStateAdapter,
  type QuizQuestionFormState,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import type { QuizFlowStore, QuizFlowSnapshot } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { dispatchGlobalFeedback } from '@/shared/feedback/globalFeedbackModel'
import { toast } from '@/shared/feedback/toast'
import { markHonestApi } from '@/modules/learning-engine/public'

export function useQuizFlowAnswering(store: QuizFlowStore, snapshot: QuizFlowSnapshot) {
  const [drafts, setDrafts] = useState<Record<number, QuizRuntimeState>>({})
  const [editingId, setEditingId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const dwell = useQuizDwellMs()
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot

  const readState = useCallback((id: number): QuizRuntimeState => {
    const saved = snapshotRef.current.progress?.states[id]
    return saved ? { ...saved, ...drafts[id] } : drafts[id] ?? {}
  }, [drafts])

  // 学习引擎的行为信号：犹豫多久才动手、判定前改了几次主意。只在本题判定时一并写进作答。
  const behaviorRef = useRef(new Map<number, { hesitationMs?: number; changes: number }>())

  const updateState = useCallback((id: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => {
    const before = readState(id)
    const next = updater(before)
    if (!before.resolved) {
      const behavior = behaviorRef.current.get(id) ?? { changes: 0 }
      const touched = touchedSomething(before, next)
      if (touched && behavior.hesitationMs == null) behavior.hesitationMs = dwell.elapsedMs(id) ?? undefined
      behavior.changes += removedSelections(before, next)
      behaviorRef.current.set(id, behavior)
    }
    if (next.resolved && !before.resolved) {
      const behavior = behaviorRef.current.get(id)
      behaviorRef.current.delete(id)
      const durationMs = dwell.elapsedMs(id) ?? undefined
      store.dispatch(
        {
          kind: 'answered',
          question_id: id,
          state: {
            ...next,
            duration_ms: durationMs,
            hesitation_ms: behavior?.hesitationMs ?? durationMs,
            ...(behavior?.changes ? { changes: behavior.changes } : {}),
          } as QuizRuntimeState,
        },
        { immediate: true },
      )
      setDrafts((current) => {
        const copy = { ...current }
        delete copy[id]
        return copy
      })
      return
    }
    // 未判定的半成品、或已判定题的展示字段（展开解析、简答点评）：只留在本地。
    setDrafts((current) => ({ ...current, [id]: next }))
  }, [dwell, readState, store])

  const adapter = useMemo<QuizAttemptStateAdapter>(() => ({
    readQuestionState: readState,
    updateQuestionState: updateState,
    applyUpdatedQuestion: (question: PalaceQuizQuestion) => store.putQuestion(question),
  }), [readState, store, updateState])

  const orchestration = useQuizAttemptOrchestration({
    adapter,
    // 刷题流顶部 4–6 格进度条承担作答音效的逐格递进，这里用 external 避免固定和弦盖掉进度条层级。
    resultFeedbackMode: 'external',
    emitFeedback: dispatchGlobalFeedback,
    getDurationMs: dwell.elapsedMs,
  })

  const resolveChoice = useCallback((question: PalaceQuizQuestion, optionId: string | string[], correct: boolean) => {
    // 作答区已通过 onStateChange 把这题判定为 resolved；这里只记一次统计与反馈。
    orchestration.handleChoiceSelect(question, optionId, correct)
  }, [orchestration])

  const toggleMark = useCallback(async (question: PalaceQuizQuestion, marked: boolean) => {
    soundMark('real', marked)
    const token = beginQuizQuestionMarkRequest(question.id)
    try {
      await commitQuizQuestionMark({
        questionId: question.id,
        marked,
        previousMarked: Boolean(question.marked),
        token,
        apply: (value, saved) => store.putQuestion({ ...question, ...saved, marked: value }),
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '标记没保存上')
    }
  }, [store])

  const saveEdit = useCallback(async (question: PalaceQuizQuestion, form: QuizQuestionFormState) => {
    setSaving(true)
    try {
      const response = await updatePalaceQuizQuestionApi(question.id, buildDraftFromForm(form))
      if (response.item) store.putQuestion({ ...response.item, id: question.id })
      store.dispatch({ kind: 'answer_undone', question_id: question.id })
      setEditingId(null)
      toast.success('题目已更新，原来的作答已清空，可以重新作答')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存题目失败')
    } finally {
      setSaving(false)
    }
  }, [store])

  const deleteQuestion = useCallback(async (question: PalaceQuizQuestion) => {
    store.dispatch({ kind: 'excluded', question_id: question.id }, { immediate: true })
    try {
      await deletePalaceQuizQuestionApi(question.id)
      toast.success('已移入回收站', {
        duration: 8000,
        action: {
          label: '撤销',
          onClick: () => {
            void restorePalaceQuizQuestionApi(question.id).then(() => {
              store.dispatch({ kind: 'restored', question_id: question.id }, { immediate: true })
              toast.success('已恢复这道题')
            })
          },
        },
      })
    } catch (error) {
      store.dispatch({ kind: 'restored', question_id: question.id }, { immediate: true })
      toast.error(error instanceof Error ? error.message : '删除失败')
    }
  }, [store])

  /** 作答前「不会」：直接判为没答出（看答案），记 honest=unknown。 */
  const markUnknown = useCallback((question: PalaceQuizQuestion) => {
    updateState(question.id, (current) => ({ ...current, resolved: true, correct: false, honest: 'unknown' }))
  }, [updateState])

  /** 答对后「蒙的」：本地先显示，作答送达后再告诉引擎（不重新计一次作答）。 */
  const markGuess = useCallback(async (question: PalaceQuizQuestion, guess: boolean) => {
    setDrafts((current) => {
      const next = { ...(current[question.id] ?? {}) }
      if (guess) next.honest = 'guess'
      else delete next.honest
      return { ...current, [question.id]: next }
    })
    const roundId = snapshotRef.current.session?.round.round_id
    if (!roundId) return
    try {
      await store.flush()
      await markHonestApi(roundId, question.id, guess ? 'guess' : null)
    } catch {
      toast.error('“蒙的”没记上，稍后再按一次')
    }
  }, [store])

  const stateOf = useCallback((id: number): QuizRuntimeState | undefined => {
    const saved = snapshot.progress?.states[id]
    return saved ? { ...saved, ...drafts[id] } : drafts[id]
  }, [drafts, snapshot.progress])

  return {
    dwell,
    orchestration,
    stateOf,
    updateState,
    resolveChoice,
    toggleMark,
    editingId,
    setEditingId,
    saving,
    saveEdit,
    deleteQuestion,
    markUnknown,
    markGuess,
  }
}

function selectionOf(state: QuizRuntimeState): string[] {
  if (state.selectedOptionIds?.length) return state.selectedOptionIds
  return state.selectedOptionId ? [state.selectedOptionId] : []
}

/** 这次更新是否算「动手了」：选了选项，或答案文本从空变成有字。 */
function touchedSomething(before: QuizRuntimeState, next: QuizRuntimeState): boolean {
  if (selectionOf(next).length > selectionOf(before).length) return true
  if (!before.shortAnswerText && next.shortAnswerText) return true
  return Boolean(next.resolved)
}

/** 撤掉了几个之前选中的选项（单选换选项也算一次）。 */
function removedSelections(before: QuizRuntimeState, next: QuizRuntimeState): number {
  const kept = new Set(selectionOf(next))
  return selectionOf(before).filter((id) => !kept.has(id)).length
}
