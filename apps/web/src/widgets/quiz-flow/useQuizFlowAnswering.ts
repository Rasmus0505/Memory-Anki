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

/**
 * 作答、标记、编辑、删题都走一处：
 * - 作答中的半成品（填空正在输入、配对选了左边）只在本地；
 * - 一旦判定（resolved），立即作为「answered」事件进发件箱，界面马上变色，后台送达。
 */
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

  const updateState = useCallback((id: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => {
    const before = readState(id)
    const next = updater(before)
    if (next.resolved && !before.resolved) {
      store.dispatch(
        { kind: 'answered', question_id: id, state: { ...next, duration_ms: dwell.elapsedMs(id) ?? undefined } as QuizRuntimeState },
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
  }
}
