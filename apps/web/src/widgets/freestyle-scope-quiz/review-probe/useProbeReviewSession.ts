import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  recordPalaceQuizObjectiveAttemptApi,
  withOptimisticQuizAttempt,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import type { QuizUnitRating, QuizUnitSyncHandler } from '../quizUnitRatings'
import type { BatchQuestionView } from '../remediation/quizBatchScope'
import { ratingShortLabel, type LiveQuizTelemetry } from '../remediation/unitStatusModel'
import {
  buildProbeReviewPlan,
  findNextUnansweredProbeIndex,
  resolveInitialReviewMode,
  resolveUnitRatingPrompt,
  writeStoredDefaultReviewMode,
  type QuizReviewMode,
  type StoredProbeReviewState,
} from './probeReviewModel'
import type { ProbeManualRating } from './ProbeUnitRatingStrip'

const NON_MCQ_OBJECTIVE_TYPES = new Set([
  'true_false',
  'matching',
  'ordering',
  'categorization',
  'statement_set',
  'cloze_choice',
  'fill_blank',
])

export function useProbeReviewSession({
  enabled,
  batchView,
  allQuestions,
  questionStates,
  telemetry,
  cards,
  bindingData,
  storedProbeReview,
  onUpdateStoredProbeReview,
  currentQuestion,
  currentFullIndex,
  onGoToFullIndex,
  onSyncRatings,
  onMarkManualSynced,
  onApplyUpdatedQuestion,
  getDurationMs,
}: {
  enabled: boolean
  batchView: BatchQuestionView
  allQuestions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  telemetry: LiveQuizTelemetry
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  storedProbeReview?: StoredProbeReviewState
  onUpdateStoredProbeReview?: (
    updater: (prev: StoredProbeReviewState) => StoredProbeReviewState,
  ) => void
  currentQuestion: PalaceQuizQuestion | null
  currentFullIndex: number
  onGoToFullIndex: (nextFullIndex: number) => void
  onSyncRatings?: QuizUnitSyncHandler
  onMarkManualSynced?: (rows: readonly { cardId: string; computedRating: QuizUnitRating }[]) => void
  onApplyUpdatedQuestion?: (question: PalaceQuizQuestion) => void
  getDurationMs?: (questionId: number) => number | null
}) {
  const mode: QuizReviewMode = useMemo(() => {
    if (!enabled) return 'full'
    return resolveInitialReviewMode(cards, storedProbeReview?.mode ?? null)
  }, [cards, enabled, storedProbeReview?.mode])

  const setMode = useCallback(
    (nextMode: QuizReviewMode) => {
      if (!enabled) return
      writeStoredDefaultReviewMode(nextMode)
      onUpdateStoredProbeReview?.((prev) => ({ ...prev, mode: nextMode }))
    },
    [enabled, onUpdateStoredProbeReview],
  )

  const probePlan = useMemo(
    () =>
      buildProbeReviewPlan({
        allQuestions: batchView.questions,
        questionStates,
        telemetry,
        cards,
        bindingData,
        mode: enabled ? mode : 'full',
        manuallyExpandedUnitIds: storedProbeReview?.expandedUnitIds,
      }),
    [
      batchView.questions,
      bindingData,
      cards,
      enabled,
      mode,
      questionStates,
      storedProbeReview?.expandedUnitIds,
      telemetry,
    ],
  )

  // Compose probeView indices back through batchView.fullIndices -> authoritative `allQuestions` index.
  const composedView = useMemo(() => {
    const fullIndices: number[] = []
    const fullToDisplayIndex = new Map<number, number>()
    for (let displayIdx = 0; displayIdx < probePlan.fullIndices.length; displayIdx += 1) {
      const batchIdx = probePlan.fullIndices[displayIdx]
      const realFullIdx = batchView.fullIndices[batchIdx]
      if (realFullIdx == null) continue
      fullToDisplayIndex.set(realFullIdx, fullIndices.length)
      fullIndices.push(realFullIdx)
    }
    return {
      questions: probePlan.questions,
      fullIndices,
      fullToDisplayIndex,
    }
  }, [batchView.fullIndices, probePlan.fullIndices, probePlan.questions])

  // Notify once when a unit transitions from normal probe into auto drill-down.
  const announcedDrilldownRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!enabled || mode !== 'probe') return
    for (const plan of probePlan.unitPlans.values()) {
      if (plan.isDrilledDown && !announcedDrilldownRef.current.has(plan.unitId)) {
        announcedDrilldownRef.current.add(plan.unitId)
        if (plan.wrongCount > 0 && plan.drilldownIds.length > 0) {
          toast.info(`「${plan.title}」答错追问 +${plan.drilldownIds.length} 题`)
        }
      }
    }
  }, [enabled, mode, probePlan.unitPlans])

  const manuallyRatedUnitIds = useMemo(
    () => new Set(Object.keys(storedProbeReview?.ratedUnits ?? {})),
    [storedProbeReview?.ratedUnits],
  )

  const activeUnitRatingPrompt = useMemo(
    () =>
      enabled && mode === 'probe'
        ? resolveUnitRatingPrompt({
            currentQuestion,
            questionStates,
            telemetry,
            probePlan,
            manuallyRatedUnitIds,
          })
        : null,
    [currentQuestion, enabled, manuallyRatedUnitIds, mode, probePlan, questionStates, telemetry],
  )

  const [ratingSaving, setRatingSaving] = useState(false)

  const handleRateUnit = useCallback(
    async (unitId: string, cardId: string, rating: ProbeManualRating) => {
      if (ratingSaving) return
      const unitTitle = telemetry.unitById.get(unitId)?.title ?? '当前单元'
      setRatingSaving(true)
      try {
        if (onSyncRatings && cardId) {
          await onSyncRatings([{ cardId, rating }])
          onMarkManualSynced?.([{ cardId, computedRating: rating }])
        }
        onUpdateStoredProbeReview?.((prev) => ({
          ...prev,
          ratedUnits: { ...(prev.ratedUnits ?? {}), [unitId]: rating },
        }))
        toast.success(`「${unitTitle}」已记「${ratingShortLabel(rating)}」`)

        const nextDisplayIdx = findNextUnansweredProbeIndex({
          questions: composedView.questions,
          questionStates,
          afterUnitId: unitId,
          telemetry,
        })
        if (nextDisplayIdx != null) {
          const nextFullIdx = composedView.fullIndices[nextDisplayIdx]
          if (nextFullIdx != null && nextFullIdx !== currentFullIndex) {
            onGoToFullIndex(nextFullIdx)
          }
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '写入排期失败，请重试')
      } finally {
        setRatingSaving(false)
      }
    },
    [
      composedView.fullIndices,
      composedView.questions,
      currentFullIndex,
      onGoToFullIndex,
      onMarkManualSynced,
      onSyncRatings,
      onUpdateStoredProbeReview,
      questionStates,
      ratingSaving,
      telemetry,
    ],
  )

  // Persist objective non-MCQ attempts (matching, categorization, ordering, statement_set, cloze_choice, true_false)
  // so condensed pool questions and interactive items accurately accumulate attempt_count & probe_signal.
  const recordedObjectiveIdsRef = useRef<Set<number>>(new Set())
  const notifyObjectiveResolved = useCallback(
    (question: PalaceQuizQuestion, nextState: QuizRuntimeState, prevState: QuizRuntimeState | undefined) => {
      if (!enabled || question.id <= 0) return
      if (!NON_MCQ_OBJECTIVE_TYPES.has(question.question_type)) return
      if (prevState?.resolved || !nextState.resolved || typeof nextState.correct !== 'boolean') return
      if (recordedObjectiveIdsRef.current.has(question.id)) return
      recordedObjectiveIdsRef.current.add(question.id)

      const isCorrect = nextState.correct
      onApplyUpdatedQuestion?.(withOptimisticQuizAttempt(question, isCorrect))
      void recordPalaceQuizObjectiveAttemptApi(question.id, {
        isCorrect,
        durationMs: getDurationMs?.(question.id) ?? null,
        scene: 'palace_quiz',
      })
        .then((res) => {
          if (res.question) onApplyUpdatedQuestion?.(res.question)
        })
        .catch(() => {
          recordedObjectiveIdsRef.current.delete(question.id)
        })
    },
    [enabled, getDurationMs, onApplyUpdatedQuestion],
  )

  // Keep currentFullIndex anchored onto the visible probe list when mode toggles or questions change.
  const isProbeFiltering =
    enabled && (mode === 'probe' || composedView.questions.length !== allQuestions.length)

  return {
    mode,
    setMode,
    probePlan,
    displayQuestions: composedView.questions,
    fullIndices: composedView.fullIndices,
    fullToDisplayIndex: composedView.fullToDisplayIndex,
    isFiltered: isProbeFiltering,
    activeUnitRatingPrompt,
    ratingSaving,
    handleRateUnit,
    notifyObjectiveResolved,
  }
}
