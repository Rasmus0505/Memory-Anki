import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { LoaderCircle } from 'lucide-react'
import {
  beginQuizQuestionMarkRequest,
  buildDraftFromForm,
  commitQuizQuestionMark,
  deletePalaceQuizQuestionApi,
  getPalaceQuizQuestionsApi,
  getPalaceQuizQuestionsByIdsApi,
  recordPalaceQuizChoiceAttemptApi,
  recordPalaceQuizObjectiveAttemptApi,
  updatePalaceQuizQuestionApi,
  useQuizDialogFontScale,
  type QuizQuestionFormState,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { Dialog, DialogContent, DialogTitle } from '@/shared/components/ui/dialog'
import { toast } from '@/shared/feedback/toast'
import { StagePractice } from './StagePractice'

const PHONE_QUERY = '(max-width: 1023px)'
function subscribePhone(listener: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const media = window.matchMedia(PHONE_QUERY)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}
function useIsPhoneLayout() {
  return useSyncExternalStore(
    subscribePhone,
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(PHONE_QUERY).matches
        : false,
    () => false,
  )
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export interface ScopedQuestionSetProps {
  palaceId: number | null
  palaceTitle?: string
  nodeUid?: string | null
  questionIds: readonly number[]
  initialQuestionId?: number
  initialQuestionStates?: Record<number, QuizRuntimeState>
  onQuestionStateChange?: (questionId: number, state: QuizRuntimeState) => void
  onQuestionCompleted?: (questionId: number, correct: boolean) => void
  onQuestionNavigate?: (questionId: number) => void
  onQuestionDeleted?: (questionId: number) => void
}

export interface ScopedQuestionQuizDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  questionSet: ScopedQuestionSetProps
}

/**
 * 统一的「单宫殿 / 单节点」做题弹窗：直接复用首页刷题流的 StagePractice
 * （电脑 QuestionCard + QuizFlowFooter，手机 PwaQuizSwipeStage 上下滑），
 * 取代旧版 3.3 万行的 FreestyleScopeQuizDialog。
 */
export function ScopedQuestionQuizDialog({
  open,
  onOpenChange,
  questionSet,
}: ScopedQuestionQuizDialogProps) {
  const phone = useIsPhoneLayout()
  const { percent: fontScalePercent } = useQuizDialogFontScale(open)
  const interactionRef = useRef<HTMLDivElement | null>(null)
  const [loading, setLoading] = useState(false)
  const [questions, setQuestions] = useState<PalaceQuizQuestion[]>([])
  const [states, setStates] = useState<Record<number, QuizRuntimeState>>({})
  const statesRef = useRef<Record<number, QuizRuntimeState>>({})
  statesRef.current = states
  const [cursor, setCursor] = useState(0)
  const [direction, setDirection] = useState<1 | -1 | 0>(0)
  const [editing, setEditing] = useState(false)
  const recordedAttemptsRef = useRef<Set<number>>(new Set())

  const idsKey = questionSet.questionIds.join(',')
  const { palaceId, initialQuestionId } = questionSet
  const initialStatesRef = useRef(questionSet.initialQuestionStates)
  initialStatesRef.current = questionSet.initialQuestionStates

  useEffect(() => {
    if (!open) {
      setEditing(false)
      return
    }
    const targetIds = idsKey ? idsKey.split(',').map(Number).filter((n) => Number.isFinite(n) && n > 0) : []
    if (!targetIds.length) {
      setQuestions([])
      return
    }
    let cancelled = false
    setLoading(true)
    recordedAttemptsRef.current = new Set()
    const loader =
      palaceId != null && palaceId > 0
        ? getPalaceQuizQuestionsApi(palaceId).then((res) => {
            const byId = new Map((res.items ?? []).map((item) => [item.id, item]))
            const matched = targetIds.map((id) => byId.get(id)).filter((q): q is PalaceQuizQuestion => Boolean(q))
            return matched.length === targetIds.length
              ? matched
              : getPalaceQuizQuestionsByIdsApi(targetIds).then((fb) => fb.items ?? matched)
          })
        : getPalaceQuizQuestionsByIdsApi(targetIds).then((res) => res.items ?? [])

    void loader
      .then((loaded) => {
        if (cancelled) return
        const byId = new Map(loaded.map((q) => [q.id, q]))
        const ordered = targetIds.map((id) => byId.get(id)).filter((q): q is PalaceQuizQuestion => Boolean(q))
        setQuestions(ordered)
        const seeded = initialStatesRef.current ? { ...initialStatesRef.current } : {}
        statesRef.current = seeded
        setStates(seeded)
        const startIdx = initialQuestionId != null ? ordered.findIndex((q) => q.id === initialQuestionId) : 0
        setCursor(startIdx >= 0 ? startIdx : 0)
        setDirection(0)
      })
      .catch((error) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : '加载题目失败')
          setQuestions([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, idsKey, palaceId, initialQuestionId])

  const clampedCursor = Math.min(Math.max(cursor, 0), Math.max(questions.length - 1, 0))
  const currentQuestion = questions[clampedCursor]
  const currentState = currentQuestion ? states[currentQuestion.id] : undefined

  const goTo = useCallback(
    (nextIndex: number) => {
      if (!questions.length) return
      const bounded = Math.min(Math.max(nextIndex, 0), questions.length - 1)
      setDirection(bounded > clampedCursor ? 1 : bounded < clampedCursor ? -1 : 0)
      setCursor(bounded)
      setEditing(false)
      const nextQ = questions[bounded]
      if (nextQ) questionSet.onQuestionNavigate?.(nextQ.id)
    },
    [clampedCursor, questionSet, questions],
  )

  const handleStateChange = useCallback(
    (updater: (state: QuizRuntimeState) => QuizRuntimeState) => {
      if (!currentQuestion) return
      const qid = currentQuestion.id
      const before = statesRef.current[qid] ?? {}
      const after = updater(before)
      const nextStates = { ...statesRef.current, [qid]: after }
      statesRef.current = nextStates
      setStates(nextStates)
      questionSet.onQuestionStateChange?.(qid, after)
      if (!before.resolved && after.resolved && !recordedAttemptsRef.current.has(qid)) {
        recordedAttemptsRef.current.add(qid)
        const isCorrect = after.correct !== false
        questionSet.onQuestionCompleted?.(qid, isCorrect)
        if (currentQuestion.question_type === 'multiple_choice' && (after.selectedOptionIds?.length || after.selectedOptionId)) {
          const picked = after.selectedOptionIds?.length ? after.selectedOptionIds : after.selectedOptionId!
          void recordPalaceQuizChoiceAttemptApi(qid, picked, {}).catch(() => undefined)
        } else {
          void recordPalaceQuizObjectiveAttemptApi(qid, { isCorrect, scene: 'palace_quiz' }).catch(() => undefined)
        }
      }
    },
    [currentQuestion, questionSet],
  )

  const handleReset = useCallback(() => {
    if (!currentQuestion) return
    const qid = currentQuestion.id
    recordedAttemptsRef.current.delete(qid)
    const next = { ...statesRef.current }
    delete next[qid]
    statesRef.current = next
    setStates(next)
    questionSet.onQuestionStateChange?.(qid, {})
  }, [currentQuestion, questionSet])

  useEffect(() => {
    if (!open || editing || !currentQuestion) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableElement(event.target)) return
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        handleReset()
        return
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === 'ArrowLeft' && clampedCursor > 0) {
          event.preventDefault()
          goTo(clampedCursor - 1)
        } else if (event.key === 'ArrowRight' && clampedCursor < questions.length - 1) {
          event.preventDefault()
          goTo(clampedCursor + 1)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, editing, currentQuestion, clampedCursor, questions.length, goTo, handleReset])

  const handleToggleMark = useCallback(() => {
    if (!currentQuestion) return
    const qid = currentQuestion.id
    const prevMarked = Boolean(currentQuestion.marked)
    const nextMarked = !prevMarked
    const token = beginQuizQuestionMarkRequest(qid)
    void commitQuizQuestionMark({
      questionId: qid,
      marked: nextMarked,
      previousMarked: prevMarked,
      token,
      apply: (marked, saved) => {
        setQuestions((list) =>
          list.map((q) => (q.id === qid ? (saved ? { ...q, ...saved, marked } : { ...q, marked }) : q)),
        )
      },
    }).catch(() => toast.error('更新标记失败'))
  }, [currentQuestion])

  const handleSaveEdit = useCallback(
    (form: QuizQuestionFormState) => {
      if (!currentQuestion) return
      const qid = currentQuestion.id
      let draft
      try {
        draft = buildDraftFromForm(form)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '题目内容有误')
        return
      }
      void updatePalaceQuizQuestionApi(qid, draft)
        .then((res) => {
          if (res.item) {
            setQuestions((list) => list.map((q) => (q.id === qid ? res.item : q)))
          }
          setEditing(false)
          toast.success('题目已更新')
        })
        .catch((error) => toast.error(error instanceof Error ? error.message : '保存失败'))
    },
    [currentQuestion],
  )

  const handleDelete = useCallback(() => {
    if (!currentQuestion) return
    const qid = currentQuestion.id
    void deletePalaceQuizQuestionApi(qid)
      .then(() => {
        setQuestions((list) => {
          const next = list.filter((q) => q.id !== qid)
          if (!next.length) onOpenChange(false)
          return next
        })
        questionSet.onQuestionDeleted?.(qid)
        toast.success('题目已删除')
      })
      .catch((error) => toast.error(error instanceof Error ? error.message : '删除失败'))
  }, [currentQuestion, onOpenChange, questionSet])

  const contextLabel = useMemo(() => {
    if (questionSet.palaceTitle) return questionSet.palaceTitle
    return palaceId ? `宫殿 #${palaceId}` : '题目练习'
  }, [palaceId, questionSet.palaceTitle])

  const aiPalace = useMemo(
    () => ({ id: palaceId ?? currentQuestion?.palace_id ?? 0, title: contextLabel }),
    [contextLabel, currentQuestion?.palace_id, palaceId],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="scoped-question-quiz-dialog"
        aria-describedby={undefined}
        className="qf-ink-scope flex h-[92dvh] max-h-[92dvh] w-[96vw] max-w-4xl flex-col overflow-hidden border-qf-border bg-qf-bg p-3 text-qf-ink sm:h-[88dvh] sm:p-4"
      >
        <DialogTitle className="sr-only">刷题窗口</DialogTitle>
        {loading ? (
          <div className="flex flex-1 items-center justify-center text-qf-muted">
            <LoaderCircle className="size-5 animate-spin" />
          </div>
        ) : !currentQuestion ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-qf-muted">
            <p>暂无可作答的题目</p>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-qf-border px-4 py-1.5 text-xs font-medium text-qf-ink hover:bg-qf-glass-hover"
            >
              关闭
            </button>
          </div>
        ) : (
          <StagePractice
            variant={phone ? 'phone' : 'desktop'}
            flavor="preview"
            question={currentQuestion}
            state={currentState}
            questionAt={(index) => questions[index]}
            stateAt={(index) => {
              const q = questions[index]
              return q ? states[q.id] : undefined
            }}
            count={questions.length}
            cursor={clampedCursor}
            direction={direction}
            backLabel="返回"
            backTitle="关闭刷题窗口"
            onBack={() => onOpenChange(false)}
            progressText={`${clampedCursor + 1} / ${questions.length}`}
            context={contextLabel}
            aiPalace={aiPalace}
            aiBankQuestionId={currentQuestion.id > 0 ? currentQuestion.id : null}
            onAiQuestionUpdated={(updated) =>
              setQuestions((list) => list.map((q) => (q.id === updated.id ? updated : q)))
            }
            comboScopeKey={`scoped:${palaceId ?? 0}:${questionSet.nodeUid ?? 'all'}`}
            finish={{ label: '完成', onClick: () => onOpenChange(false) }}
            fontScalePercent={fontScalePercent}
            interactionRef={interactionRef}
            editing={editing}
            onEdit={() => setEditing(true)}
            onCancelEdit={() => setEditing(false)}
            onSaveEdit={handleSaveEdit}
            onStateChange={handleStateChange}
            onJump={goTo}
            onPrev={() => goTo(clampedCursor - 1)}
            onNext={() => goTo(clampedCursor + 1)}
            onToggleMark={handleToggleMark}
            onDelete={handleDelete}
            onReset={handleReset}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
