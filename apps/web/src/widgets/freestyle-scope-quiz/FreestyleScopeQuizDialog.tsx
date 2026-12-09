import { AttackPackSessionContext } from '@/widgets/quiz-wrong-export/AttackPackSessionContext'
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import { CheckCircle2, LoaderCircle, PanelRightOpen, Pencil, Settings2, Trash2 } from 'lucide-react'
import { createOperationId } from '@/modules/practice/application/feedPersistence'
import { freestylePalaceScopeSignature } from '@/modules/practice/domain/feedConfig'
import {
  ensureFreestyleOverlayQuizApi,
} from '@/modules/practice/ui/freestyle/api'
import {
  overlayQuestionRating,
  overlayQuizScopeLabel,
  overlayScopeLeftPool,
  overlayScopeLeftPoolNotice,
  overlayScopeSummary,
} from '@/modules/practice/ui/freestyle/model/overlayQuizRange'
import { OverlayQuizSetupPanel, type OverlayQuizSetupChoice } from './OverlayQuizSetupPanel'
import { FreestyleScopeQuizHeaderActions } from './FreestyleScopeQuizHeaderActions'
import { QuizWindowFrame } from './QuizWindowFrame'
import { QuizEmptyStateActions } from './QuizEmptyStateActions'
import { QuizUnitRatingDialog } from './QuizUnitRatingDialog'
import type { QuizUnitSyncHandler } from './quizUnitRatings'
import { useQuizAutoUnitRating } from './useQuizAutoUnitRating'
import { OverlayQuizScopeLeftNotice } from './OverlayQuizScopeList'
import { QuizQuestionRoundRatingBadge } from '@/widgets/quiz-round-rating'
import { useOverlayProgressPersistence } from './useOverlayProgressPersistence'
import { useOverlayQuizClear } from './useOverlayQuizClear'
import { useOverlayRatingRefresh } from './useOverlayRatingRefresh'
import { getPalaceQuizQuestionsByIdsApi } from '@/modules/quiz/domain/quiz-entity/api'
import {
  beginQuizQuestionMarkRequest,
  canManuallyEditQuestion,
  commitQuizQuestionMark,
  getQuizChoiceShortcutOptionCount,
  isAiRemediationQuestion,
  isCurrentQuizQuestionMarkRequest,
  isQuizChoiceAttemptClosed,
  isQuizChoiceShortcutActive,
  isReviewCondensedQuestion,
  QuizAttemptStatsBadge,
  QUIZ_ANSWERING_DIALOG_CLASS,
  QUIZ_ANSWERING_SCROLL_CLASS,
  QuizQuestionEditForm,
  QuizQuestionIndexPager,
  QuizFontScaleHint,
  QuizQuestionAnswerSurface,
  useQuizAnswerMode,
  useQuizAnsweringShortcuts,
  useQuizAttemptOrchestration,
  useQuizDialogFontScale,
  useQuizDwellMs,
  readQuizSessionState,
  removeQuizSessionQuestions,
  resolveQuizFinishAction,
  subscribeQuizSessionProgress,
  writeQuizSessionState,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { DEFAULT_FREESTYLE_FEED_CONFIG } from '@/modules/practice/domain/feedConfig'
import { QuizQuestionRoundRating } from '@/widgets/quiz-round-rating'
import { useDirectQuestionSetQuiz } from './useDirectQuestionSetQuiz'
import {
  mergeOverlayAndSessionStates,
  overlayFromRound,
  resolveOverlayResumeIndex,
} from './overlayQuizHydrate'
import { useFreestyleQuestionTrash } from './useFreestyleQuestionTrash'
import { useFreestyleQuestionEdit } from './useFreestyleQuestionEdit'
import { useFreestylePalaceSkip } from './useFreestylePalaceSkip'
import { FreestyleScopeQuizFooter } from './FreestyleScopeQuizFooter'
import { PwaFreestyleQuizDeck } from './pwa-feed/PwaFreestyleQuizDeck'
import { PwaQuizChargeBar } from './pwa-feed/PwaQuizChargeBar'
import { usePwaWrongStones } from './pwa-feed/usePwaWrongStones'
import { useQuizFlowCharge } from './flow-feedback/useQuizFlowCharge'
import { StoneShatterHero } from './flow-feedback/StoneShatterHero'
import { WrongStoneTray } from './flow-feedback/WrongStoneTray'
import { useIsPwaQuizFlow } from './pwa-feed/useIsPwaQuizFlow'
import { useQuestionLookupFocus } from '@/widgets/palace-memory-lookup'
import { useSavedQuizAiConfig } from '@/modules/settings/public'
import { getQuestionTypeLabel } from '@/modules/quiz/ui/palace-quiz/model/palaceQuizPage'
import type {
  FreestyleCard,
  FreestyleFeedConfig,
  FreestyleOverlayQuizState,
  FreestyleRoundStatePayload,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { dispatchGlobalFeedback } from '@/shared/feedback/globalFeedbackModel'
import { isBusyResponseError } from '@/shared/api/busyRetry'
import { toast } from '@/shared/feedback/toast'
import { CLIENT_PREFERENCES_UPDATED_EVENT, getCachedClientPreference, saveClientPreference } from '@/shared/preferences/clientPreferences'
import {
  PalaceMemoryLookupDialog,
  useCopyPalaceMindMapOutline,
} from '@/widgets/palace-memory-lookup'
import { QuizProgressClearDialog } from '@/widgets/quiz-progress-clear/QuizProgressClearDialog'
import { useExportWrongQuestions } from '@/widgets/quiz-wrong-export/useExportWrongQuestions'
import { AttackPackConfigDialog } from '@/widgets/quiz-wrong-export/AttackPackConfigDialog'
import { buildAttackPackText } from './remediation/buildAutomaticAttackPack'
import { request } from '@/shared/api/http'
import { useAiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import { InlineAiBlockingBanner, InlineAiRemediationSurface } from './remediation/InlineAiRemediationCard'
import { useInlineAiRemediation } from './remediation/useInlineAiRemediation'
import { useAutomaticRemediation } from './remediation/useAutomaticRemediation'
import { readAttackPackConfig, saveAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import type { AttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import {
  allocateTotalCapAcrossJobs,
  configuredPerQuestionCount,
  configuredTotalCap,
  enforceRemediationCountLimit,
  resolveRemediationCountBudget,
  toRemediationCountLimit,
} from '@/widgets/quiz-wrong-export/remediationCountLimit'
import { BlueprintBoard } from '@/widgets/quiz-wrong-export/BlueprintBoard'
import { buildBlueprintRequest } from '@/widgets/quiz-wrong-export/blueprintRequest'
import { renderBlueprintDirective } from '@/widgets/quiz-wrong-export/blueprintModel'
import { useBlueprint } from '@/widgets/quiz-wrong-export/useBlueprint'
import { ClearAiQuestionsDialog } from './remediation/ClearAiQuestionsDialog'
import { ChapterPreviewWorkbench } from './remediation/ChapterPreviewWorkbench'
import { buildPreviewPackJobs } from './remediation/previewPrompts'
import { QuizAiCardFrame, QuizAiMetaHeader, QuizAiTrapNote } from './remediation/QuizAiCardChrome'
import { QuizCausalReceiptStrip } from './remediation/QuizCausalReceiptStrip'
import { QuizHistoryArchiveDialog } from './remediation/QuizHistoryArchiveDialog'
import { useQuizHistorySnapshot } from './remediation/QuizHistoryRoundView'
import type { QuizRoundArchiveRecord } from './remediation/quizRoundArchiveStore'
import { QuizPalaceLedgerRail } from './remediation/QuizPalaceLedgerRail'
import {
  buildBatchScopeLabel,
  filterQuestionsByBatchUnits,
  pickInitialBatchDisplayIndex,
  readBatchSelectedUnitIds,
  resolveNextUnfinishedBatch,
  writeBatchSelectedUnitIds,
} from './remediation/quizBatchScope'
import { PalaceSupplementQuestionsDialog } from './remediation/PalaceSupplementQuestionsDialog'
import { parseExternalAiRemediationJson } from './remediation/remediationJsonParser'
import { QuizRoundPassDialog } from './remediation/QuizRoundPassDialog'
import { SettlementMeridian } from './remediation/SettlementMeridian'
import { QuizStageFlowRail } from './remediation/QuizStageFlowRail'
import { findNextPreviewUnit } from './remediation/previewNextSection'
import { RemediationWorkbench } from './remediation/RemediationWorkbench'
import { archiveSettledRound, countPendingArchiveWrongs } from './remediation/quizRoundArchiveStore'
import {
  resolveJumpQuestionIndex,
  type PalaceLiveSnapshot,
  type RoundEncounterSnapshot,
  type RoundPlanCardSnapshot,
  type UnitLiveSnapshot,
  type UnitScheduleSaveSnapshot,
} from './remediation/unitStatusModel'
import { useFreestyleQuizTelemetry } from './remediation/useFreestyleQuizTelemetry'
import { useRemediationSession } from './remediation/useRemediationSession'
import { CondensedReviewPackDialog } from './review-probe/CondensedReviewPackDialog'
import { ProbeModeBar } from './review-probe/ProbeModeBar'
import { ProbeUnitRatingStrip } from './review-probe/ProbeUnitRatingStrip'
import { isCondensedQuestionStale, resolveInitialReviewMode } from './review-probe/probeReviewModel'
import { useProbeReviewSession } from './review-probe/useProbeReviewSession'
import { ConfirmDialog } from '@/shared/components/ui/confirm-dialog'

/** A question set known outside a 随心 round: node badge, mind-map review, unit card. */
export interface FreestyleScopeQuizQuestionSet {
  palaceId: number | null
  nodeUid?: string | null
  questionIds: readonly number[]
  initialQuestionId?: number
  initialQuestionStates?: Record<number, QuizRuntimeState>
  onQuestionNavigate?: (questionId: number) => void
  onQuestionStateChange?: (questionId: number, next: QuizRuntimeState) => void
  onQuestionCompleted?: (questionId: number) => void
  onQuestionDeleted?: (questionId: number) => void
  /** The 随心 round this window was opened inside; only then the rating badge appears. */
  roundId?: string | null
}

export type FreestyleScopeQuizDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** `questions` reuses this window for a direct question set without a round. */
  source?: 'round' | 'questions'
  roundId?: string
  planVersion?: number
  wrongUnitIds?: readonly string[]
  storedConfig?: FreestyleFeedConfig
  setupDone?: boolean
  /** Round-scoped palace count for the settlement copy, not the 做题 pool. */
  roundReviewPalaceCount?: number
  onConfirmSetup?: (next: OverlayQuizSetupChoice) => void
  onRoundSync?: (
    round: FreestyleRoundStatePayload,
    options?: { announceOrder?: boolean },
  ) => void
  questionSet?: FreestyleScopeQuizQuestionSet
  presentation?: 'dialog' | 'page'
  ratingCards?: readonly FreestyleCard[]
  onSyncRatings?: QuizUnitSyncHandler
  roundEncounters?: Readonly<Record<string, RoundEncounterSnapshot>>
  roundPlanCardsById?: Readonly<Record<string, RoundPlanCardSnapshot>>
  ratingSaveEntries?: Readonly<Record<string, UnitScheduleSaveSnapshot>>
  onExcludeCards?: (cardIds: string[]) => void
  onUndoUnitRating?: (cardId: string) => boolean
  onRetryUnsavedRatings?: () => void
  onSettleAndStartNextRound?: () => void
  onOpenPalaceRangeConfig?: () => void
}

export function FreestyleScopeQuizDialog(props: FreestyleScopeQuizDialogProps) {
  const [historyRecord, setHistoryRecord] = useState<QuizRoundArchiveRecord | null>(null)
  const [historyPickerOpen, setHistoryPickerOpen] = useState(false)
  useEffect(() => {
    if (!props.open) {
      setHistoryRecord(null)
      setHistoryPickerOpen(false)
    }
  }, [props.open])
  const [pendingArchiveCount, setPendingArchiveCount] = useState(() => countPendingArchiveWrongs())
  const refreshPendingArchiveCount = useCallback(() => {
    setPendingArchiveCount(countPendingArchiveWrongs())
  }, [])
  const historyProps = { ...props, source: 'round' as const, questionSet: undefined,
    onRoundSync: undefined, onSyncRatings: undefined, onConfirmSetup: undefined,
    onSettleAndStartNextRound: undefined, onOpenPalaceRangeConfig: undefined }
  const returnToCurrent = () => {
    setHistoryRecord(null)
    setHistoryPickerOpen(false)
  }
  return (
    <>
      <FreestyleScopeQuizLiveView
        {...props}
        suspended={historyRecord != null}
        historyPickerOpen={historyPickerOpen}
        pendingArchiveCount={pendingArchiveCount}
        onArchiveCountChange={refreshPendingArchiveCount}
        onOpenHistoryPicker={() => setHistoryPickerOpen(true)}
      />
      {props.open && historyRecord ? (
        <FreestyleScopeQuizLiveView
          {...historyProps}
          key={historyRecord.id}
          roundId={historyRecord.roundId}
          setupDone
          suspended={false}
          historyRecord={historyRecord}
          historyPickerOpen={historyPickerOpen}
          pendingArchiveCount={pendingArchiveCount}
          onArchiveCountChange={refreshPendingArchiveCount}
          onOpenChange={(next) => { if (!next) returnToCurrent() }}
          onOpenHistoryPicker={() => setHistoryPickerOpen(true)}
        />
      ) : null}
      <QuizHistoryArchiveDialog
        open={historyPickerOpen && props.open}
        onOpenChange={setHistoryPickerOpen}
        onSelectRecord={setHistoryRecord}
        onReturnToCurrent={historyRecord ? returnToCurrent : undefined}
        onArchiveChange={refreshPendingArchiveCount}
      />
    </>
  )
}

function FreestyleScopeQuizLiveView(props: FreestyleScopeQuizDialogProps & {
  suspended: boolean
  historyRecord?: QuizRoundArchiveRecord
  historyPickerOpen: boolean
  pendingArchiveCount: number
  onArchiveCountChange: () => void
  onOpenHistoryPicker: () => void
}) {
  const { open, onOpenChange, pendingArchiveCount, onArchiveCountChange } = props
  const activeOpen = open && !props.suspended
  const isHistory = props.historyRecord != null
  const history = useQuizHistorySnapshot(props.historyRecord)
  const snapshot = history.snapshot
  const ratingCards = useMemo(() => isHistory ? snapshot?.ratingCards ?? [] : props.ratingCards ?? [], [isHistory, snapshot?.ratingCards, props.ratingCards])
  const saveHistorySnapshot = history.saveSnapshot
  const openHistory = props.onOpenHistoryPicker
  const isPwaQuiz = useIsPwaQuizFlow()
  const presentation = props.presentation ?? 'dialog'
  const Title = presentation === 'page' ? 'h1' : DialogTitle
  const Description = presentation === 'page' ? 'p' : DialogDescription
  const [ratingSyncOpen, setRatingSyncOpen] = useState(false)
  const [clearAiOpen, setClearAiOpen] = useState(false)
  const [endRoundOpen, setEndRoundOpen] = useState(false)
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [mobileRailOpen, setMobileRailOpen] = useState(false)
  const [passPalaceTarget, setPassPalaceTarget] = useState<PalaceLiveSnapshot | null>(null)
  const [passPalaceBusy, setPassPalaceBusy] = useState(false)
  const [skipPalaceOverrideId, setSkipPalaceOverrideId] = useState<number | null>(null)
  const [attackPackDialog, setAttackPackDialog] = useState<{
    open: boolean
    unitIds?: string[]
    roundNum?: number
  }>({ open: false })
  const noop = useCallback(() => {}, [])
  const questionSet = props.source === 'questions' ? props.questionSet : null
  const isDirect = questionSet != null
  const roundId = isDirect ? '' : props.historyRecord?.roundId ?? props.roundId ?? ''
  const remediationRoundId = isHistory
    ? `archive:${props.historyRecord!.roundId || props.historyRecord!.id}`
    : roundId
  const planVersion = isDirect ? 0 : props.planVersion ?? 0
  const wrongUnitIds = isDirect ? [] : props.wrongUnitIds ?? []
  const storedConfig = isDirect
    ? DEFAULT_FREESTYLE_FEED_CONFIG
    : (isHistory ? snapshot?.config : props.storedConfig) ?? DEFAULT_FREESTYLE_FEED_CONFIG
  const setupDone = isDirect ? true : props.setupDone ?? true
  const roundReviewPalaceCount = isDirect ? 0 : props.roundReviewPalaceCount ?? 0
  const onConfirmSetup = isDirect ? noop : props.onConfirmSetup ?? noop
  const onRoundSync = isDirect ? noop : props.onRoundSync ?? noop
  const directPalaceId = questionSet?.palaceId ?? null
  const directNodeUid = questionSet?.nodeUid ?? null
  const directRoundId = questionSet?.roundId ?? null
  const { mode: answerMode } = useQuizAnswerMode()
  const fontScale = useQuizDialogFontScale(open)
  const { copying: copyingOutline, copyOutline } = useCopyPalaceMindMapOutline()
  const [configOpen, setConfigOpen] = useState(!setupDone)
  const [roundLoading, setRoundLoading] = useState(false)
  const [roundLoadError, setRoundLoadError] = useState('')
  const [liveOverlay, setOverlay] = useState<FreestyleOverlayQuizState | null>(null)
  const overlay = isHistory ? snapshot?.overlay ?? null : liveOverlay
  const scopePalaces = overlay?.scope_palaces ?? null
  /** Notice after a config change removed palaces from 做题. */
  const [scopeNotice, setScopeNotice] = useState('')
  const scopePalacesRef = useRef<FreestyleOverlayQuizState['scope_palaces']>(null)
  const [roundQuestions, setRoundQuestions] = useState<PalaceQuizQuestion[]>([])
  const [roundIndex, setRoundIndex] = useState(0)
  // A round update arrives before its questions do. Jumping `index` first would
  // render the new position against the old array for a frame, then swap again
  // when the fetch lands — a visible double jump. Keep the cursor still until
  // the question it points at actually exists.
  const roundQuestionsRef = useRef<PalaceQuizQuestion[]>([])
  const pendingIndexRef = useRef<number | null>(null)
  useEffect(() => {
    roundQuestionsRef.current = roundQuestions
  }, [roundQuestions])
  const [roundQuestionStates, setRoundQuestionStates] = useState<Record<number, QuizRuntimeState>>({})
  const readWrongPriority = () => getCachedClientPreference('freestyle_wrong_priority', false, (value): value is boolean => typeof value === 'boolean')
  const [prioritizeWrong, setPrioritizeWrong] = useState(readWrongPriority)
  const prioritizeWrongRef = useRef(prioritizeWrong)
  prioritizeWrongRef.current = prioritizeWrong
  useEffect(() => {
    const update = (event: Event) => {
      const value = (event as CustomEvent<{ freestyle_wrong_priority?: boolean | null }>).detail?.freestyle_wrong_priority
      setPrioritizeWrong(typeof value === 'boolean' ? value : readWrongPriority())
    }
    window.addEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, update)
    return () => window.removeEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, update)
  }, [])
  const [keyboardOptionIndex, setKeyboardOptionIndex] = useState(0)
  const [palaceLookupOpen, setPalaceLookupOpen] = useState(false)
  // 「本轮最低」 chip opens the rating view; 「查看宫殿」 keeps the full map.
  const [ratingLookupOpen, setRatingLookupOpen] = useState(false)
  const [clearProgressOpen, setClearProgressOpen] = useState(false)
  const questionInteractionRef = useRef<HTMLDivElement | null>(null)
  const answerScrollRef = useRef<HTMLDivElement | null>(null)
  const roundRemovedQuestionIdsRef = useRef(new Set<number>())
  const planVersionRef = useRef(planVersion)
  const storedConfigRef = useRef(storedConfig)
  const roundIndexRef = useRef(0)
  const roundQuestionStatesRef = useRef<Record<number, QuizRuntimeState>>({})
  const roundIdRef = useRef(roundId)
  /** Direct mode must never re-ensure a round after a delete. */
  const noRoundIdRef = useRef('')

  // The same window, fed by a direct question set instead of a round. Hooks stay
  // unconditional: the direct source is disabled while a round owns the window.
  const direct = useDirectQuestionSetQuiz({
    enabled: isDirect,
    open,
    palaceId: directPalaceId,
    nodeUid: directNodeUid,
    questionIds: questionSet?.questionIds ?? [],
    initialQuestionId: questionSet?.initialQuestionId,
    initialQuestionStates: questionSet?.initialQuestionStates,
    onQuestionStateChange: questionSet?.onQuestionStateChange,
  })
  const directQuestionIdRef = useRef<number | null>(null)
  const directNavigateCallbackRef = useRef(questionSet?.onQuestionNavigate)
  directNavigateCallbackRef.current = questionSet?.onQuestionNavigate
  useEffect(() => {
    if (!isDirect || !open) return
    const questionId = direct.questions[direct.index]?.id ?? null
    if (questionId == null || questionId === directQuestionIdRef.current) return
    directQuestionIdRef.current = questionId
    directNavigateCallbackRef.current?.(questionId)
  }, [direct.index, direct.questions, isDirect, open])
  const historyRef = useRef(snapshot)
  historyRef.current = snapshot
  const setHistoryQuestions = useCallback((next: React.SetStateAction<PalaceQuizQuestion[]>) => {
    const current = historyRef.current
    if (!current) return
    const updated = { ...current, questions: typeof next === 'function' ? next(current.questions) : next }
    historyRef.current = updated
    saveHistorySnapshot(updated)
  }, [saveHistorySnapshot])
  const setHistoryIndex = useCallback((next: React.SetStateAction<number>) => {
    const current = historyRef.current
    if (!current) return
    const updated = { ...current, currentIndex: typeof next === 'function' ? next(current.currentIndex) : next }
    historyRef.current = updated
    saveHistorySnapshot(updated)
  }, [saveHistorySnapshot])
  const setHistoryStates = useCallback((next: React.SetStateAction<Record<number, QuizRuntimeState>>) => {
    const current = historyRef.current
    if (!current) return
    const updated = { ...current, questionStates: typeof next === 'function' ? next(current.questionStates) : next }
    historyRef.current = updated
    saveHistorySnapshot(updated)
  }, [saveHistorySnapshot])
  const questions = useMemo(() => isHistory ? snapshot?.questions ?? [] : isDirect ? direct.questions : roundQuestions, [isHistory, snapshot?.questions, isDirect, direct.questions, roundQuestions])
  const setQuestions = isHistory ? setHistoryQuestions : isDirect ? direct.setQuestions : setRoundQuestions
  const index = isHistory ? snapshot?.currentIndex ?? 0 : isDirect ? direct.index : roundIndex
  const setIndex = isHistory ? setHistoryIndex : isDirect ? direct.setIndex : setRoundIndex
  const questionStates = useMemo(() => isHistory ? snapshot?.questionStates ?? {} : isDirect ? direct.questionStates : roundQuestionStates, [isHistory, snapshot?.questionStates, isDirect, direct.questionStates, roundQuestionStates])
  const setQuestionStates = isHistory ? setHistoryStates : isDirect ? direct.setQuestionStates : setRoundQuestionStates
  const loading = isHistory ? history.loading : isDirect ? direct.loading : roundLoading
  const loadError = isHistory ? (!snapshot?.questions.length ? history.warning : '') : isDirect ? direct.loadError : roundLoadError
  const setLoading = setRoundLoading
  const setLoadError = setRoundLoadError

  useEffect(() => {
    planVersionRef.current = planVersion
  }, [planVersion])

  useEffect(() => {
    storedConfigRef.current = storedConfig
  }, [storedConfig])

  useEffect(() => {
    roundIdRef.current = roundId
  }, [roundId])

  useEffect(() => {
    if (!isDirect) roundIndexRef.current = roundIndex
  }, [isDirect, roundIndex])

  useEffect(() => {
    if (!isDirect) roundQuestionStatesRef.current = roundQuestionStates
  }, [isDirect, roundQuestionStates])

  useEffect(() => {
    if (!open) return
    setConfigOpen(isDirect ? false : !setupDone)
  }, [isDirect, open, setupDone])

  const adoptRound = useCallback((round: FreestyleRoundStatePayload) => {
    onRoundSync(round)
    if (typeof round.plan_version === 'number' && round.plan_version > 0) {
      planVersionRef.current = round.plan_version
    } else if (typeof round.version === 'number' && round.version > 0) {
      planVersionRef.current = round.version
    }
    const next = overlayFromRound(round)
    // Follow the 随心 config immediately, and say which palaces the edit took
    // out of 做题. Without this the pool shrank silently mid-session.
    const left = overlayScopeLeftPool(scopePalacesRef.current, next?.scope_palaces)
    if (left.length) setScopeNotice(overlayScopeLeftPoolNotice(left))
    scopePalacesRef.current = next?.scope_palaces ?? null
    setOverlay(next)
    if (next) {
      const merged = mergeOverlayAndSessionStates(next)
      setRoundQuestionStates(merged)
      roundQuestionStatesRef.current = merged
      const nextIndex = resolveOverlayResumeIndex(next, merged)
      const desiredId = next.question_ids[nextIndex]
      if (desiredId == null || roundQuestionsRef.current.some((item) => item.id === desiredId)) {
        setRoundIndex(nextIndex)
        roundIndexRef.current = nextIndex
        pendingIndexRef.current = null
      } else {
        // loadQuestions owns the jump: it lands the new array and cursor together.
        pendingIndexRef.current = nextIndex
      }
    }
    return next
  }, [onRoundSync])

  const loadQuestions = useCallback(async (session: FreestyleOverlayQuizState) => {
    const ids = session.question_ids.filter((id) => !roundRemovedQuestionIdsRef.current.has(id))
    if (ids.length === 0) {
      roundQuestionsRef.current = []
      setRoundQuestions([])
      return
    }
    const response = await getPalaceQuizQuestionsByIdsApi(ids)
    const byId = new Map((response.items || []).map((item) => [item.id, item]))
    const loaded = ids
      .map((id) => byId.get(id))
      .filter((item): item is PalaceQuizQuestion => Boolean(item))
      .filter((item) => !roundRemovedQuestionIdsRef.current.has(item.id))
    roundQuestionsRef.current = loaded
    setRoundQuestions(loaded)
    const pending = pendingIndexRef.current
    if (pending != null) {
      pendingIndexRef.current = null
      setRoundIndex(pending)
      roundIndexRef.current = pending
    }
  }, [])

  const ensuringSessionRef = useRef(false)
  const ensureSession = useCallback(async () => {
    if (isHistory || isDirect || !roundId || ensuringSessionRef.current) return
    ensuringSessionRef.current = true
    setLoading(true)
    setLoadError('')
    try {
      const request = (expectedVersion: number) => ensureFreestyleOverlayQuizApi(roundId, {
        operation_id: createOperationId(),
        expected_version: expectedVersion,
        config: storedConfigRef.current,
      })
      let round = await request(planVersionRef.current)
      // A just-saved picker can still be replanning the round. A conflict is
      // only a snapshot: ensure the new scope before loading its question ids.
      if (round.conflict) round = await request(round.plan_version ?? round.version)
      if (round.conflict) throw new Error('本轮队列正在更新，请重试做题。')
      const next = adoptRound(round)
      if (next) await loadQuestions(next)
    } catch (error) {
      const busy = isBusyResponseError(error)
        || (error instanceof Error && error.message.includes('数据正在写入中'))
      // The raw 503 names the write lock and the request URL. That is a pause,
      // not a broken quiz. Keep the calm line in the dialog; do not toast it.
      const message = busy
        ? '做题还在同步，请再点一次。'
        : error instanceof Error ? error.message : '加载做题会话失败。'
      setLoadError(message)
      if (!busy) toast.error(message)
    } finally {
      ensuringSessionRef.current = false
      setLoading(false)
    }
  }, [adoptRound, isDirect, isHistory, loadQuestions, roundId, setLoadError, setLoading])

  useEffect(() => {
    if (open) return
    roundRemovedQuestionIdsRef.current = new Set()
  }, [open])

  useEffect(() => {
    if (isDirect || !open || !setupDone || configOpen) return
    void ensureSession()
  }, [configOpen, ensureSession, isDirect, open, setupDone])

  /**
   * Follow a 随心 config change immediately while the dialog stays open.
   *
   * Without this the pool kept the scope it was first built with until the
   * dialog was closed and reopened, so an edit made in the config dialog looked
   * like it had been ignored. Keyed on the palace/subject scope only: question
   * kind and order choices are re-ensured by the setup panel itself.
   */
  const storedScopeSignature = freestylePalaceScopeSignature(storedConfig)
  const lastScopeSignatureRef = useRef(storedScopeSignature)
  useEffect(() => {
    if (isDirect || !open || !setupDone) return
    if (lastScopeSignatureRef.current === storedScopeSignature) return
    lastScopeSignatureRef.current = storedScopeSignature
    storedConfigRef.current = storedConfig
    void ensureSession()
  }, [ensureSession, isDirect, open, setupDone, storedConfig, storedScopeSignature])

  // Debounce, conflict retry and the pagehide/visibility flush live in the hook;
  // the dialog keeps owning what the current index and question states are.
  const {
    persistProgress: persistRoundProgress,
    prioritizeNow,
  } = useOverlayProgressPersistence({
    prioritizeWrongRef,
    roundIdRef: isHistory ? noRoundIdRef : roundIdRef,
    planVersionRef,
    indexRef: roundIndexRef,
    questionStatesRef: roundQuestionStatesRef,
    open: activeOpen && !isHistory,
    onRoundSync,
    setOverlay,
  })
  // A direct question set has no round to write to: the shared session mirror
  // already persisted the answer inside `updateLocalState`.
  const persistProgress = useCallback(
    (nextIndex: number, nextStates: Record<number, QuizRuntimeState>) => {
      if (isDirect || isHistory) return
      persistRoundProgress(nextIndex, nextStates)
    },
    [isDirect, isHistory, persistRoundProgress],
  )

  const current = questions[index] ?? null
  const currentId = current?.id ?? null
  const dwell = useQuizDwellMs()
  const { restart } = dwell
  // Each visit starts a fresh clock: leaving the question and coming back is a
  // new look, not a continuation of the first one.
  useEffect(() => {
    if (!activeOpen || currentId == null) return
    restart(currentId)
  }, [activeOpen, currentId, restart])
  useLayoutEffect(() => {
    const node = answerScrollRef.current
    if (node) node.scrollTop = 0
  }, [current?.id])
  const currentState = current ? questionStates[current.id] ?? {} : {}
  /** Only 选择题 / 简答题 have editable content; other kinds stay read-only. */
  const canEditCurrent = !isHistory && current != null && canManuallyEditQuestion(current.question_type)
  const answeredCount = questions.filter((item) => questionStates[item.id]?.resolved).length
  // 导出错题 follows the red dots on the pager: a question that was retried
  // correctly is no longer wrong.
  const wrongQuestions = useMemo(
    () => questions.filter((question) => {
      const state = questionStates[question.id]
      return state?.resolved === true && state.correct === false
    }),
    [questionStates, questions],
  )
  // Weakest 1–4 this round. 「本轮尚未复习」 only when the bar still has the
  // point open. A finished or never-scheduled point hides the badge.
  const currentRating = overlayQuestionRating(overlay?.question_node_ratings, current?.id)
  const currentPending = Boolean(
    current && (overlay?.question_pending_ids ?? []).includes(String(current.id)),
  )

  const handleRoundClearChoice = useOverlayQuizClear({
    overlay,
    questions,
    questionStates,
    index,
    setQuestionStates,
    persistProgress,
  })
  const handleClearChoice = isHistory ? noop : isDirect ? direct.handleClearChoice : handleRoundClearChoice
  const questionPalaceId = current?.palace_id ?? null
  const effectiveSkipPalaceId = skipPalaceOverrideId ?? questionPalaceId
  // Only this round's 随心 pool changes: the palace's questions leave 做题, the
  // review units and their ratings stay exactly as scheduled.
  const skipPalaceQuestions = questions.filter((item) => item.palace_id === effectiveSkipPalaceId)
  const skipPalaceTitle = effectiveSkipPalaceId != null
    ? scopePalaces?.palaces.find((row) => row.palace_id === effectiveSkipPalaceId)?.title
      ?? ratingCards.find(
        (card): card is Extract<FreestyleCard, { type: 'mindmap_branch' }> =>
          card.type === 'mindmap_branch' && card.palace_id === effectiveSkipPalaceId,
      )?.palace_title
      ?? ''
    : ''
  // Only this round's 随心 pool changes; see useFreestylePalaceSkip.
  const palaceSkip = useFreestylePalaceSkip({
    roundId: isHistory ? '' : roundId,
    planVersionRef,
    palaceId: effectiveSkipPalaceId,
    palaceTitle: skipPalaceTitle,
    palaceQuestions: skipPalaceQuestions,
    adoptRound,
    loadQuestions,
  })
  const { focusNodeUids: lookupFocusNodeUids, palaceIdOverride: lookupPalaceIdOverride, pending: lookupFocusPending } = useQuestionLookupFocus(current, open)
  // A node badge knows which card opened the window; keep that node in focus.
  const effectiveLookupFocusNodeUids = isDirect && directNodeUid
    ? (lookupFocusNodeUids.includes(directNodeUid) ? lookupFocusNodeUids : [directNodeUid, ...lookupFocusNodeUids])
    : lookupFocusNodeUids
  const lookupPalaceId = isDirect
    ? (directPalaceId ?? questionPalaceId)
    : (lookupPalaceIdOverride ?? questionPalaceId)

  useOverlayRatingRefresh({ open: activeOpen && !isHistory, roundId, roundIdRef, setOverlay })

  // Remediation + Preview session + live 5-state telemetry
  const remediationBindingRef = useRef<ReturnType<typeof useQuizAutoUnitRating>['bindingData']>(null)
  const remediation = useRemediationSession({
    roundId: isDirect ? `direct:${questions.map((q) => q.id).sort((a, b) => a - b).join(',')}` : remediationRoundId,
    cards: ratingCards,
    bindingData: isHistory ? snapshot?.bindingData ?? null : remediationBindingRef.current,
    mainQuestions: questions,
    mainQuestionStates: questionStates,
    fallbackPalaceId: isDirect ? directPalaceId : questionPalaceId ?? lookupPalaceId,
  })

  const isProbeModePreferred =
    !isDirect && !isHistory && resolveInitialReviewMode(ratingCards, remediation.probeReview?.mode ?? null) === 'probe'

  const autoUnitRating = useQuizAutoUnitRating({
    enabled: !isDirect && !isHistory && activeOpen,
    roundId,
    questions,
    states: questionStates,
    cards: ratingCards,
    onSync: props.onSyncRatings,
    remediatedPassedUnitIds: remediation.remediatedPassedUnitIds,
    loadBindingsAlways: !isHistory && ratingCards.length > 0,
    suppressAutoSync: isProbeModePreferred,
  })
  const bindingData = isHistory ? snapshot?.bindingData ?? null : autoUnitRating.bindingData
  remediationBindingRef.current = bindingData

  const activeStageUnitId = remediation.activeTrack === 'remediation'
    ? (
      remediation.currentRound?.items[remediation.activeIndex]?.remediationMeta.unitId
      ?? remediation.currentRound?.items[0]?.remediationMeta.unitId
      ?? null
    )
    : remediation.activeTrack === 'preview'
      ? (
        remediation.previewSession.items[remediation.previewSession.activeIndex]?.remediationMeta.unitId
        ?? remediation.previewSession.items[0]?.remediationMeta.unitId
        ?? remediation.previewSession.selectedUnitIds[0]
        ?? null
      )
      : null

  const quizTelemetry = useFreestyleQuizTelemetry({
    enabled: !isDirect && activeOpen,
    roundId,
    questions,
    states: questionStates,
    cards: ratingCards,
    bindingData,
    remediationItems: remediation.allItemSummaries,
    remediationStates: remediation.allStates,
    strict: autoUnitRating.strict,
    scopePalaces,
    activeQuestionId: current?.id ?? null,
    activeUnitIdOverride: activeStageUnitId,
    unitDispositions: remediation.unitDispositions,
    roundEncounters: isHistory ? undefined : props.roundEncounters,
    roundPlanCardsById: isHistory ? undefined : props.roundPlanCardsById,
    ratingSaveEntries: isHistory ? undefined : props.ratingSaveEntries,
  })

  const [batchSelectedUnitIds, setBatchSelectedUnitIds] = useState<string[]>(() =>
    !isDirect && !isHistory ? readBatchSelectedUnitIds(remediationRoundId) : [],
  )
  useEffect(() => {
    if (isDirect || isHistory) {
      setBatchSelectedUnitIds([])
      return
    }
    setBatchSelectedUnitIds(readBatchSelectedUnitIds(remediationRoundId))
  }, [isDirect, isHistory, remediationRoundId])
  useEffect(() => {
    if (isDirect || isHistory || !remediationRoundId) return
    const syncRemoteBatchScope = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null
      if (detail && typeof detail === 'object' && !Object.prototype.hasOwnProperty.call(detail, 'freestyle_quiz_batch_scope')) {
        return
      }
      const next = readBatchSelectedUnitIds(remediationRoundId)
      setBatchSelectedUnitIds((current) => {
        if (current.length === next.length && current.every((id, idx) => id === next[idx])) {
          return current
        }
        return next
      })
      remediation.setPreviewSelectedUnits(next)
    }
    window.addEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, syncRemoteBatchScope)
    return () => window.removeEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, syncRemoteBatchScope)
  }, [isDirect, isHistory, remediation, remediationRoundId])

  const batchView = useMemo(
    () => filterQuestionsByBatchUnits(
      questions,
      !isDirect && !isHistory ? batchSelectedUnitIds : [],
      quizTelemetry.telemetry,
    ),
    [batchSelectedUnitIds, isDirect, isHistory, questions, quizTelemetry.telemetry],
  )
  const goToIndexRef = useRef<(nextIndex: number) => void>(noop)
  const applyUpdatedQuestion = useCallback(
    (updated: PalaceQuizQuestion) => {
      setQuestions((currentQuestions) =>
        currentQuestions.map((item) => (item.id === updated.id ? updated : item)),
      )
    },
    [setQuestions],
  )
  const probeReview = useProbeReviewSession({
    enabled: !isDirect && !isHistory && quizTelemetry.telemetry.units.length > 0,
    batchView,
    allQuestions: questions,
    questionStates,
    telemetry: quizTelemetry.telemetry,
    cards: ratingCards,
    bindingData,
    storedProbeReview: remediation.probeReview,
    onUpdateStoredProbeReview: remediation.updateProbeReview,
    currentQuestion: current,
    currentFullIndex: index,
    onGoToFullIndex: (nextFullIdx) => goToIndexRef.current(nextFullIdx),
    onSyncRatings: props.onSyncRatings,
    onMarkManualSynced: autoUnitRating.markManualSynced,
    onApplyUpdatedQuestion: applyUpdatedQuestion,
    getDurationMs: dwell.elapsedMs,
  })
  const isBatchActive = batchView.isBatchActive
  const isDisplayFiltered = isBatchActive || probeReview.isFiltered
  const displayQuestions = probeReview.displayQuestions
  const displayFullIndices = probeReview.fullIndices
  const displayFullToIndex = probeReview.fullToDisplayIndex
  const batchSelectedUnitIdSet = useMemo(
    () => new Set(batchView.validSelectedUnitIds),
    [batchView.validSelectedUnitIds],
  )
  const displayIndex = !isDisplayFiltered
    ? index
    : displayQuestions.length === 0
      ? -1
      : (displayFullToIndex.get(index) ?? 0)
  const displayAnsweredCount = useMemo(
    () => displayQuestions.filter((item) => questionStates[item.id]?.resolved).length,
    [displayQuestions, questionStates],
  )
  const displayWrongQuestions = useMemo(
    () => displayQuestions.filter((question) => {
      const state = questionStates[question.id]
      return state?.resolved === true && state.correct === false
    }),
    [displayQuestions, questionStates],
  )
  const effectiveWeakUnits = useMemo(
    () => (isBatchActive
      ? quizTelemetry.telemetry.weakUnits.filter((u) => batchSelectedUnitIdSet.has(u.unitId))
      : quizTelemetry.telemetry.weakUnits),
    [batchSelectedUnitIdSet, isBatchActive, quizTelemetry.telemetry.weakUnits],
  )
  const isBatchComplete = isBatchActive && displayQuestions.length > 0 && displayAnsweredCount === displayQuestions.length
  const nextUnfinishedBatch = useMemo(
    () => (isBatchActive ? resolveNextUnfinishedBatch(batchView.validSelectedUnitIds, quizTelemetry.telemetry) : null),
    [batchView.validSelectedUnitIds, isBatchActive, quizTelemetry.telemetry],
  )
  const batchScopeLabel = useMemo(
    () => (isBatchActive ? buildBatchScopeLabel(batchView.validSelectedUnitIds, quizTelemetry.telemetry) : ''),
    [batchView.validSelectedUnitIds, isBatchActive, quizTelemetry.telemetry],
  )

  const [aiPrefs, updateAiPrefs] = useAiRemediationPrefs()
  const automaticRemediation = useAutomaticRemediation(remediationRoundId)
  const automaticPreview = useAutomaticRemediation(`${remediationRoundId}:preview`)
  // 命题蓝图：出题前先让 AI 给方案，学习者确认后才正式出题。
  const blueprint = useBlueprint()
  const [blueprintConfirm, setBlueprintConfirm] = useState<((directive: string) => Promise<void>) | null>(null)
  const [blueprintTarget, setBlueprintTarget] = useState<{ stem: string; note: string } | null>(null)
  const [copyingPreview, setCopyingPreview] = useState(false)
  const [remediationExcludedUnitIds, setRemediationExcludedUnitIds] = useState<Set<string>>(() => new Set())
  const remediationSelectedUnitIds = useMemo(
    () => effectiveWeakUnits
      .filter((u) => !remediationExcludedUnitIds.has(u.unitId))
      .map((u) => u.unitId),
    [effectiveWeakUnits, remediationExcludedUnitIds],
  )
  const savedQuizAi = useSavedQuizAiConfig(
    activeOpen && (
      remediation.activeTrack === 'remediation'
      || remediation.activeTrack === 'preview'
      || configOpen
      || !setupDone
      || aiPrefs.mode === 'automatic'
    ),
  )
  const [automaticPromptConfig, setAutomaticPromptConfig] = useState(false)
  const navigationContext = useContext(UNSAFE_NavigationContext)
  const openQuizAiSettings = useCallback(() => {
    onOpenChange(false)
    if (navigationContext?.navigator) {
      navigationContext.navigator.push('/profile/ai')
    } else {
      window.location.assign('/profile/ai')
    }
  }, [navigationContext, onOpenChange])
  const { exporting: exportingRemediation, exportWrongQuestions } = useExportWrongQuestions()
  const resolveAttackPackSelection = useCallback(
    (selectedUnitIds?: string[]) => {
      const targetUnits =
        selectedUnitIds && selectedUnitIds.length > 0
          ? quizTelemetry.telemetry.weakUnits.filter((u) => selectedUnitIds.includes(u.unitId))
          : effectiveWeakUnits.filter((u) => u.disposition !== 'deferred_later')
      const effectiveUnits =
        targetUnits.length > 0 ? targetUnits : effectiveWeakUnits
      const targetQIds = new Set(effectiveUnits.flatMap((u) => u.wrongQuestionIds))
      const selectedQuestions =
        targetQIds.size > 0
          ? questions.filter((q) => targetQIds.has(q.id))
          : displayWrongQuestions
      return { effectiveUnits, selectedQuestions }
    },
    [displayWrongQuestions, effectiveWeakUnits, questions, quizTelemetry.telemetry.weakUnits],
  )

  const handleCopyAttackPack = useCallback((selectedUnitIds?: string[], roundNum?: number) => {
    setAutomaticPromptConfig(false)
    setAttackPackDialog({ open: true, unitIds: selectedUnitIds, roundNum })
  }, [])

  const executeCopyAttackPack = useCallback(
    async (packConfig: AttackPackConfig) => {
      if (automaticPromptConfig) {
        saveAttackPackConfig(packConfig)
        remediation.setPromptStrategy(packConfig.strategy)
        setAutomaticPromptConfig(false)
        setAttackPackDialog((prev) => ({ ...prev, open: false }))
        return Promise.resolve()
      }
      const { effectiveUnits, selectedQuestions } = resolveAttackPackSelection(
        attackPackDialog.unitIds,
      )
      remediation.setPromptStrategy(packConfig.strategy)
      const batch = remediation.prepareAttackBatch(selectedQuestions, packConfig)
      if (!batch) return false
      const unitIdsSet = new Set(effectiveUnits.map((u) => u.unitId))
      const unitTitlesSet = new Set(effectiveUnits.map((u) => u.title))
      const batchQIds = new Set(batch.questions.map((q) => q.id))
      const filteredPriorWrongs = remediation.priorRoundWrongs.filter((entry) => (
        (entry.derivedFromQuestionId != null && batchQIds.has(entry.derivedFromQuestionId))
        || (entry.rootSourceId != null && batchQIds.has(entry.rootSourceId))
        || unitTitlesSet.has(entry.unitTitle)
      )).slice(-20)
      const filteredDiagnoses = remediation.diagnosisEntries.filter((entry) => (
        (entry.unitId != null && unitIdsSet.has(entry.unitId))
        || unitTitlesSet.has(entry.unitTitle)
      ))
      const success = await exportWrongQuestions(
        batch.questions,
        'attack-pack',
        { ...questionStates, ...remediation.allStates },
        lookupPalaceId,
        {
          strategy: packConfig.strategy,
          roundNumber: attackPackDialog.roundNum ?? remediation.nextCopyRoundNumber,
          unitDiagnoses: effectiveUnits.map((u) => ({
            unitId: u.unitId,
            unitTitle: u.title,
            palaceId: u.palaceId,
            rating: u.effectiveRating === 2 ? 2 : 1,
            wrongCount: u.mainWrong,
            questionIds: u.wrongQuestionIds,
          })),
          priorRoundWrongs: filteredPriorWrongs,
          diagnosisEntries: filteredDiagnoses,
          packConfig,
        },
      )
      if (success) batch.commit()
      return success
    },
    [
      automaticPromptConfig,
      attackPackDialog.roundNum,
      attackPackDialog.unitIds,
      exportWrongQuestions,
      lookupPalaceId,
      questionStates,
      remediation,
      resolveAttackPackSelection,
    ],
  )

  useEffect(() => {
    if (!activeOpen || isHistory) return
    return subscribeQuizSessionProgress(() => {
      setQuestionStates((current) => {
        let changed = false
        const next = { ...current }
        for (const question of questions) {
          const incoming = readQuizSessionState(question.id)
          if (!incoming.resolved && !incoming.selectedOptionId && !incoming.rating) continue
          if (JSON.stringify(next[question.id]) === JSON.stringify(incoming)) continue
          next[question.id] = incoming
          changed = true
        }
        return changed ? next : current
      })
    })
  }, [activeOpen, isHistory, questions, setQuestionStates])

  const updateRoundLocalState = useCallback(
    (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => {
      const currentStates = isHistory ? historyRef.current?.questionStates ?? {} : roundQuestionStatesRef.current
      const prevState = currentStates[questionId]
      const nextState = updater(prevState ?? {})
      const next = { ...currentStates, [questionId]: nextState }
      setQuestionStates(next)
      if (!isHistory) {
        writeQuizSessionState(questionId, nextState)
        const targetQuestion = questions.find((item) => item.id === questionId)
        if (targetQuestion) {
          probeReview.notifyObjectiveResolved(targetQuestion, nextState, prevState)
        }
      }
      if (!roundIdRef.current) {
        roundQuestionStatesRef.current = next
      } else {
        persistProgress(index, next)
      }
    },
    [index, isHistory, persistProgress, probeReview, questions, setQuestionStates],
  )
  const updateLocalState = isDirect ? direct.updateLocalState : updateRoundLocalState

  const resetRoundLocalAnswer = useCallback(
    (questionId: number) => {
      if (!isHistory) removeQuizSessionQuestions([questionId])
      setQuestionStates((currentStates) => {
        if (currentStates[questionId] == null) return currentStates
        const next = { ...currentStates }
        delete next[questionId]
        persistProgress(index, next)
        return next
      })
    },
    [index, isHistory, persistProgress, setQuestionStates],
  )
  const resetLocalAnswer = isDirect ? direct.resetLocalAnswer : resetRoundLocalAnswer

  // Editing happens here, in the window where the bad question was noticed.
  // Saving rewrites the row and clears its answered state (see the hook).
  const questionEdit = useFreestyleQuestionEdit({
    current,
    setQuestions,
    resetLocalAnswer,
  })
  const { closeEditor: closeQuestionEditor, editing: editingQuestion } = questionEdit

  useEffect(() => {
    if (!open) closeQuestionEditor()
  }, [closeQuestionEditor, open])

  /** 子弹窗用：没配置模型 → 提示并打开设置；配置了 → 弹「确认模型」，取消返回 null。 */
  const resolveConfirmedAi = useCallback(async () => {
    if (!(savedQuizAi.config ?? await savedQuizAi.reload())) {
      toast.info('请先在「设置 → AI」填写中转站地址和密钥。')
      openQuizAiSettings()
      return null
    }
    return savedQuizAi.confirm('补漏题')
  }, [openQuizAiSettings, savedQuizAi])

  const generateInlineForQuestions = useCallback(
    async (sourceQuestions: readonly PalaceQuizQuestion[], roundNum: number, signal?: AbortSignal) => {
      if (!(savedQuizAi.config ?? await savedQuizAi.reload())) {
        toast.info('请先在「设置 → AI」填写中转站地址和密钥。')
        return null
      }
      const resolvedAi = await savedQuizAi.confirm(`补漏题（${sourceQuestions.length} 道错题）`)
      if (!resolvedAi) return null
      signal?.throwIfAborted()
      const config = readAttackPackConfig()
      const palaceIds = [
        ...new Set(
          sourceQuestions
            .map((q) => q.palace_id ?? lookupPalaceId)
            .filter((id): id is number => id != null),
        ),
      ]
      const palaceGroups = palaceIds
        .map((palaceId) => ({
          palaceId,
          selected: sourceQuestions.filter((q) => (q.palace_id ?? lookupPalaceId) === palaceId),
        }))
        .filter((group) => group.selected.length > 0)
      const explicitTotalCap = configuredTotalCap(config)
      const perSourceMax = configuredPerQuestionCount(config)
      const groupCaps = explicitTotalCap != null && palaceGroups.length > 1
        ? allocateTotalCapAcrossJobs(palaceGroups.map((g) => g.selected.length), explicitTotalCap, perSourceMax)
        : palaceGroups.map(() => explicitTotalCap)
      const allItems: import('./remediation/remediationJsonParser').RemediationQuestionItem[] = []
      const allDiagnoses: import('@/widgets/quiz-wrong-export/diagnosisMemory').RemediationDiagnosisEntry[] = []
      for (const [groupIndex, { palaceId, selected }] of palaceGroups.entries()) {
        signal?.throwIfAborted()
        const cap = groupCaps[groupIndex] ?? null
        if (cap != null && cap <= 0) continue
        const units = quizTelemetry.telemetry.units.filter((u) => u.palaceId === palaceId)
        const prompt = await buildAttackPackText(
          selected,
          { ...questionStates, ...remediation.allStates },
          palaceId,
          {
            strategy: config.strategy,
            roundNumber: roundNum,
            packConfig: config,
            totalCapOverride: cap,
            unitDiagnoses: units.map((u) => ({
              unitId: u.unitId,
              unitTitle: u.title,
              palaceId,
              rating: u.effectiveRating === 2 ? 2 : 1,
              wrongCount: Math.max(1, u.mainWrong),
              questionIds: u.wrongQuestionIds.length ? u.wrongQuestionIds : selected.map((s) => s.id),
            })),
            diagnosisEntries: remediation.diagnosisEntries.filter((e) => e.palaceId === palaceId),
            priorRoundWrongs: remediation.priorRoundWrongs.slice(-20),
          },
        )
        const response = await request<{ text: string }>('/quiz-remediation/generate', {
          method: 'POST',
          body: JSON.stringify({
            prompt,
            ai_options: resolvedAi.options,
            reasoning_effort: resolvedAi.effort === 'default' ? undefined : resolvedAi.effort,
          }),
          persistence: false,
          timeoutMs: 200_000,
          signal,
        })
        signal?.throwIfAborted()
        const parsed = parseExternalAiRemediationJson(response.text, {
          roundNumber: roundNum,
          promptStrategy: config.strategy,
          cards: ratingCards.filter((card) => 'palace_id' in card && card.palace_id === palaceId),
          knownUnits: units.map((u) => ({
            unitId: u.unitId,
            palaceId: u.palaceId,
            title: u.title,
            palaceTitle: u.palaceTitle,
          })),
          allowedUnitIds: units.map((u) => u.unitId),
          bindingData,
          mainQuestions: [...selected, ...remediation.allItems],
          fallbackPalaceId: palaceId,
          fallbackUnitId: units[0]?.unitId ?? null,
        })
        const budget = resolveRemediationCountBudget(config, {
          sourceCount: selected.length,
          totalCapOverride: cap,
        })
        const { kept } = enforceRemediationCountLimit(
          parsed.items,
          (item) => item.remediationMeta.derivedFromQuestionId ?? item.id,
          toRemediationCountLimit(budget),
          selected.map((q) => q.id),
        )
        if (kept.length > 0) allItems.push(...kept)
        if (parsed.diagnoses?.length) allDiagnoses.push(...parsed.diagnoses)
      }
      return { items: allItems, diagnoses: allDiagnoses }
    },
    [bindingData, lookupPalaceId, questionStates, quizTelemetry.telemetry.units, ratingCards, remediation, savedQuizAi],
  )

  const inlineAi = useInlineAiRemediation({
    roundId: remediationRoundId,
    enabled: !isDirect && !isHistory && !configOpen && setupDone,
    prefs: aiPrefs,
    mainQuestions: questions,
    mainQuestionStates: questionStates,
    currentMainIndex: index,
    generateForQuestions: generateInlineForQuestions,
    onUpdateQuestionState: remediation.updateRemediationState,
    onAutoImportToRemediation: (items, diagnoses) => {
      remediation.importParsedItems(items, diagnoses, { stayOnCurrentTrack: true })
    },
    onResolveUnitsPass: (unitIds) => {
      for (const unitId of unitIds) {
        remediation.setUnitDisposition(unitId, 'skipped_done')
      }
    },
  })

  const goToRoundIndex = useCallback((nextIndex: number) => {
    if (nextIndex > index && inlineAi.interceptAdvanceFromMain(index)) {
      return
    }
    inlineAi.setActiveInlineId(null)
    setIndex(nextIndex)
    persistProgress(nextIndex, questionStates)
  }, [index, inlineAi, persistProgress, questionStates, setIndex])
  const goToIndex = isDirect ? direct.goToIndex : goToRoundIndex
  goToIndexRef.current = goToIndex

  const goToDisplayIndex = useCallback((nextDisplayIndex: number) => {
    if (!isDisplayFiltered) {
      goToIndex(nextDisplayIndex)
      return
    }
    if (displayFullIndices.length === 0) return
    const clamped = Math.max(0, Math.min(displayFullIndices.length - 1, nextDisplayIndex))
    const fullIdx = displayFullIndices[clamped]
    if (fullIdx != null) goToIndex(fullIdx)
  }, [displayFullIndices, goToIndex, isDisplayFiltered])

  const applyBatchSelection = useCallback(
    (nextUnitIds: readonly string[], options?: { skipAutoJump?: boolean }) => {
      if (isDirect || isHistory) return
      const clean = [...new Set(nextUnitIds.filter(Boolean))]
      setBatchSelectedUnitIds(clean)
      writeBatchSelectedUnitIds(remediationRoundId, clean)
      remediation.setPreviewSelectedUnits(clean)
      setRemediationExcludedUnitIds(new Set())
      if (options?.skipAutoJump || editingQuestion) return
      const nextView = filterQuestionsByBatchUnits(questions, clean, quizTelemetry.telemetry)
      if (nextView.isBatchActive && nextView.questions.length > 0 && !nextView.fullToDisplayIndex.has(index)) {
        const nextDisplayIdx = pickInitialBatchDisplayIndex(nextView.questions, questionStates)
        const nextFullIdx = nextView.fullIndices[Math.max(0, nextDisplayIdx)]
        if (nextFullIdx != null) goToIndex(nextFullIdx)
      }
    },
    [editingQuestion, goToIndex, index, isDirect, isHistory, questionStates, questions, quizTelemetry.telemetry, remediation, remediationRoundId],
  )

  const handleToggleBatchUnit = useCallback((unitId: string) => {
    const exists = batchSelectedUnitIds.includes(unitId)
    const next = exists
      ? batchSelectedUnitIds.filter((id) => id !== unitId)
      : [...batchSelectedUnitIds, unitId]
    applyBatchSelection(next)
  }, [applyBatchSelection, batchSelectedUnitIds])

  const handleToggleBatchGroup = useCallback((unitIds: readonly string[]) => {
    if (unitIds.length === 0) return
    const allSelected = unitIds.every((id) => batchSelectedUnitIds.includes(id))
    const next = allSelected
      ? batchSelectedUnitIds.filter((id) => !unitIds.includes(id))
      : [...new Set([...batchSelectedUnitIds, ...unitIds])]
    applyBatchSelection(next)
  }, [applyBatchSelection, batchSelectedUnitIds])

  useEffect(() => {
    if (!isDisplayFiltered || editingQuestion || displayQuestions.length === 0) return
    if (displayFullToIndex.has(index)) return
    const nextDisplayIdx = pickInitialBatchDisplayIndex(displayQuestions, questionStates)
    const nextFullIdx = displayFullIndices[Math.max(0, nextDisplayIdx)]
    if (nextFullIdx != null && nextFullIdx !== index) {
      setIndex(nextFullIdx)
    }
  }, [displayFullIndices, displayFullToIndex, displayQuestions, editingQuestion, index, isDisplayFiltered, questionStates, setIndex])

  const isQuestionRemoved = useCallback((questionId: number) => (
    (isDirect ? direct.removedQuestionIdsRef.current : roundRemovedQuestionIdsRef.current)
      .has(questionId)
  ), [direct.removedQuestionIdsRef, isDirect])

  const adapter = useMemo(
    () => ({
      readQuestionState: (questionId: number) => questionStates[questionId] ?? {},
      updateQuestionState: (
        questionId: number,
        updater: (current: QuizRuntimeState) => QuizRuntimeState,
      ) => {
        updateLocalState(questionId, updater)
      },
      applyUpdatedQuestion: (question: PalaceQuizQuestion) => {
        if (isQuestionRemoved(question.id)) return
        setQuestions((currentQuestions) =>
          currentQuestions.map((item) => (item.id === question.id ? question : item)),
        )
      },
    }),
    [isQuestionRemoved, questionStates, setQuestions, updateLocalState],
  )

  const shouldToastAttemptError = useCallback(
    (questionId: number) => !isQuestionRemoved(questionId),
    [isQuestionRemoved],
  )


  const orchestration = useQuizAttemptOrchestration({
    adapter,
    resultFeedbackMode: 'immediate',
    emitFeedback: dispatchGlobalFeedback,
    onChoiceStart: isDirect
      ? ({ question }) => questionSet?.onQuestionCompleted?.(question.id)
      : undefined,
    shouldToastAttemptError,
    getDurationMs: dwell.elapsedMs,
  })

  const handleChoiceResolve = useCallback(
    (optionId: string | string[], isCorrect: boolean) => {
      if (!current) return
      if (isHistory) {
        updateLocalState(current.id, (state) => ({ ...state, ...(Array.isArray(optionId) ? { selectedOptionIds: optionId } : { selectedOptionId: optionId }), resolved: true, correct: isCorrect }))
        return
      }
      orchestration.handleChoiceSelect(current, optionId, isCorrect)
      if (!isCorrect && !isDirect) {
        inlineAi.notifyMainQuestionWrong(current)
      }
    },
    [current, inlineAi, isDirect, isHistory, orchestration, updateLocalState],
  )

  const handleToggleMark = useCallback(async (marked: boolean) => {
    if (!current || isHistory) return
    const questionId = current.id
    const previousMarked = Boolean(current.marked)
    const token = beginQuizQuestionMarkRequest(questionId)
    const stillCurrent = () => (
      isCurrentQuizQuestionMarkRequest(questionId, token)
      && !isQuestionRemoved(questionId)
    )
    try {
      await commitQuizQuestionMark({
        questionId,
        marked,
        previousMarked,
        token,
        stillCurrent,
        apply: (nextMarked, saved) => {
          setQuestions((items) => items.map((item) => {
            if (item.id !== questionId) return item
            if (saved && saved.id === item.id) return { ...item, ...saved, marked: nextMarked }
            return { ...item, marked: nextMarked }
          }))
        },
      })
    } catch (error) {
      if (!stillCurrent()) return
      toast.error(error instanceof Error ? error.message : '保存标记失败。')
    }
  }, [current, isHistory, isQuestionRemoved, setQuestions])

  const { confirmDialog: trashConfirmDialog, openDeleteConfirm } = useFreestyleQuestionTrash({
    open: activeOpen,
    sessionKey: remediationRoundId,
    current,
    questions,
    setQuestions,
    questionStates,
    setQuestionStates,
    questionStatesRef: isDirect ? direct.questionStatesRef : roundQuestionStatesRef,
    index,
    setIndex,
    indexRef: isDirect ? direct.indexRef : roundIndexRef,
    persistProgress,
    roundIdRef: isDirect ? noRoundIdRef : roundIdRef,
    planVersionRef,
    storedConfigRef,
    onRoundSync,
    onQuestionDeleted: questionSet?.onQuestionDeleted,
    onLastQuestionDeleted: () => onOpenChange(false),
    setOverlay,
    removedQuestionIdsRef: isDirect ? direct.removedQuestionIdsRef : roundRemovedQuestionIdsRef,
  })

  const remediationInteractionRef = useRef<HTMLDivElement | null>(null)
  const previewInteractionRef = useRef<HTMLDivElement | null>(null)
  const [remediationImportOpen, setRemediationImportOpen] = useState(false)
  const [previewImportOpen, setPreviewImportOpen] = useState(false)
  const [supplementOpen, setSupplementOpen] = useState(false)
  const [supplementPalaceId, setSupplementPalaceId] = useState<number | null>(null)
  const [condensedPackOpen, setCondensedPackOpen] = useState(false)
  const isRemediationTrack = !isDirect && remediation.activeTrack === 'remediation'
  const isPreviewTrack = !isDirect && remediation.activeTrack === 'preview'
  const remediationRoundItems = remediation.currentRound?.items
  const remediationItems = useMemo(() => remediationRoundItems ?? [], [remediationRoundItems])
  const remediationCurrentItem = remediationItems[remediation.activeIndex] ?? remediationItems[0] ?? null
  const remediationCurrentState = remediationCurrentItem
    ? (remediation.currentRound?.states[remediationCurrentItem.id] ?? {})
    : {}
  const previewItems = remediation.previewSession.items
  const previewCurrentItem = previewItems[remediation.previewSession.activeIndex] ?? previewItems[0] ?? null
  const previewCurrentState = previewCurrentItem
    ? (remediation.previewSession.states[previewCurrentItem.id] ?? {})
    : {}
  const previewAnsweredCount = previewItems.filter(
    (item) => remediation.previewSession.states[item.id]?.resolved,
  ).length
  const activeShortcutQuestion = isRemediationTrack
    ? remediationCurrentItem
    : isPreviewTrack
      ? previewCurrentItem
      : (isBatchActive && displayQuestions.length === 0 ? null : current)
  const activeShortcutState = isRemediationTrack
    ? remediationCurrentState
    : isPreviewTrack
      ? previewCurrentState
      : currentState
  const activeShortcutCount = isRemediationTrack
    ? remediationItems.length
    : isPreviewTrack
      ? previewItems.length
      : displayQuestions.length
  const activeShortcutIndex = isRemediationTrack
    ? remediation.activeIndex
    : isPreviewTrack
      ? remediation.previewSession.activeIndex
      : Math.max(0, displayIndex)
  const anySubDialogOpen =
    ratingSyncOpen
    || clearAiOpen
    || endRoundOpen
    || mobileRailOpen
    || passPalaceTarget != null
    || props.historyPickerOpen
    || attackPackDialog.open
    || palaceLookupOpen
    || ratingLookupOpen
    || clearProgressOpen
    || condensedPackOpen

  useEffect(() => {
    setKeyboardOptionIndex(0)
  }, [activeShortcutQuestion?.id])

  const showConfig = isHistory ? false : isDirect ? configOpen : !setupDone || configOpen

  // 电脑端的进度条与错题石块（手机端由牌堆自己驱动，这里关掉避免双响）。
  const desktopFlowFeedback = !isPwaQuiz && open && !showConfig
  const deskCharge = useQuizFlowCharge({
    enabled: desktopFlowFeedback,
    activeId: activeShortcutQuestion?.id ?? null,
    activeState: activeShortcutState,
    seedLists: [
      { items: questions, states: questionStates, resetKey: `main:${roundId ?? 'direct'}` },
      { items: remediationItems, states: remediation.currentRound?.states ?? {}, resetKey: `r${remediation.activeRoundNumber}` },
      { items: previewItems, states: remediation.previewSession.states, resetKey: 'preview' },
    ],
  })
  const deskStones = usePwaWrongStones({
    enabled: desktopFlowFeedback && !isDirect && !isHistory && remediation.activeTrack !== 'preview',
    mainQuestions: questions,
    mainStates: questionStates,
    remediationRounds: remediation.rounds,
    activeRemediationItem: isRemediationTrack ? remediationCurrentItem : null,
    telemetry: quizTelemetry.telemetry,
  })

  // 撤销本题作答：PC 的 Ctrl+Z 与手机撤销按钮共用这一个入口，按当前轨道（真题/补漏/预习）分别处理。
  const resetCurrentAnswer = () => {
    if (isRemediationTrack) {
      if (!remediationCurrentItem) return
      remediation.updateRemediationState(remediationCurrentItem.id, () => ({}))
      setKeyboardOptionIndex(0)
      return
    }
    if (isPreviewTrack) {
      if (!previewCurrentItem) return
      remediation.updatePreviewState(previewCurrentItem.id, () => ({}))
      setKeyboardOptionIndex(0)
      return
    }
    if (!current) return
    orchestration.invalidateQuestion(current.id)
    resetLocalAnswer(current.id)
    dwell.restart(current.id)
    setKeyboardOptionIndex(0)
  }

  useQuizAnsweringShortcuts({
    // The open editor or sub-dialog owns the keyboard; route arrows and digit/letter
    // shortcuts to whichever track (preview / main / remediation) is currently visible.
    enabled:
      open
      && !props.suspended
      && !showConfig
      && !editingQuestion
      && !anySubDialogOpen
      && activeShortcutQuestion != null
      && !(isRemediationTrack && remediationImportOpen)
      && !(isPreviewTrack && previewImportOpen),
    questionCount: activeShortcutCount,
    optionCount: getQuizChoiceShortcutOptionCount(activeShortcutQuestion),
    choiceShortcutsActive:
      activeShortcutQuestion != null
      && isQuizChoiceShortcutActive(activeShortcutQuestion.question_type, answerMode),
    attemptClosed: isQuizChoiceAttemptClosed(activeShortcutState),
    answerRevealed: Boolean(activeShortcutState.resolved),
    hasNextQuestion: activeShortcutIndex < activeShortcutCount - 1,
    keyboardOptionIndex,
    setKeyboardOptionIndex,
    interactionRootRef: isRemediationTrack
      ? remediationInteractionRef
      : isPreviewTrack
        ? previewInteractionRef
        : questionInteractionRef,
    onPreviousQuestion: () => {
      if (isRemediationTrack) {
        remediation.setActiveIndex(Math.max(0, remediation.activeIndex - 1))
        return
      }
      if (isPreviewTrack) {
        remediation.setPreviewActiveIndex(Math.max(0, remediation.previewSession.activeIndex - 1))
        return
      }
      goToDisplayIndex(Math.max(0, displayIndex - 1))
    },
    onNextQuestion: () => {
      if (isRemediationTrack) {
        remediation.setActiveIndex(Math.min(Math.max(remediationItems.length - 1, 0), remediation.activeIndex + 1))
        return
      }
      if (isPreviewTrack) {
        remediation.setPreviewActiveIndex(Math.min(Math.max(previewItems.length - 1, 0), remediation.previewSession.activeIndex + 1))
        return
      }
      const nextIndex = Math.min(Math.max(displayQuestions.length - 1, 0), displayIndex + 1)
      goToDisplayIndex(nextIndex)
    },
    // Visible option buttons own selection and feedback.
    onSelectOption: noop,
    onToggleMark: () => {
      if (isRemediationTrack || isPreviewTrack || !current) return
      void handleToggleMark(!current.marked)
    },
    onDeleteQuestion: isHistory || isRemediationTrack || isPreviewTrack ? noop : openDeleteConfirm,
    onResetAnswer: resetCurrentAnswer,
  })

  const knownRemediationUnits = useMemo(
    () => quizTelemetry.telemetry.units.map((u) => ({
      unitId: u.unitId,
      palaceId: u.palaceId,
      title: u.title,
      palaceTitle: u.palaceTitle,
    })),
    [quizTelemetry.telemetry.units],
  )
  const resolvePalaceTitleById = useCallback((palaceId: number | null | undefined): string => {
    if (palaceId == null || palaceId <= 0) return ''
    return (
      scopePalaces?.palaces.find((item) => item.palace_id === palaceId)?.title
      || quizTelemetry.telemetry.palaces.find((p) => p.palaceId === palaceId)?.title
      || ratingCards.find(
        (card): card is Extract<FreestyleCard, { type: 'mindmap_branch' }> =>
          card.type === 'mindmap_branch' && card.palace_id === palaceId && Boolean(card.palace_title),
      )?.palace_title
      || ''
    )
  }, [quizTelemetry.telemetry.palaces, ratingCards, scopePalaces?.palaces])
  const resolveRemediationItemPalaceId = useCallback((item: { palace_id?: number | null; remediationMeta: { unitId: string; palaceId: number } } | null | undefined): number | null => {
    if (!item) return null
    const unitPalaceId = item.remediationMeta.unitId
      ? quizTelemetry.telemetry.unitById.get(item.remediationMeta.unitId)?.palaceId
      : undefined
    if (unitPalaceId != null && unitPalaceId > 0) return unitPalaceId
    if (item.remediationMeta.palaceId > 0) return item.remediationMeta.palaceId
    if (item.palace_id != null && item.palace_id > 0) return item.palace_id
    return null
  }, [quizTelemetry.telemetry.unitById])
  const selectedPreviewPalaceId = useMemo(() => {
    for (const uid of remediation.previewSession.selectedUnitIds) {
      const unit = quizTelemetry.telemetry.unitById.get(uid)
      if (unit && unit.palaceId > 0) return unit.palaceId
    }
    return null
  }, [quizTelemetry.telemetry.unitById, remediation.previewSession.selectedUnitIds])
  const selectedRemediationPalaceId = useMemo(() => {
    for (const uid of remediationSelectedUnitIds) {
      const unit = quizTelemetry.telemetry.unitById.get(uid)
      if (unit && unit.palaceId > 0) return unit.palaceId
    }
    return null
  }, [quizTelemetry.telemetry.unitById, remediationSelectedUnitIds])

  const inlineActiveItem = !isPreviewTrack && !isRemediationTrack
    ? inlineAi.activeEntry?.item ?? null
    : null
  const activePreviewPalaceId =
    (previewImportOpen ? null : resolveRemediationItemPalaceId(previewCurrentItem))
    ?? selectedPreviewPalaceId
    ?? resolveRemediationItemPalaceId(previewCurrentItem)
  const activeRemediationPalaceId =
    (remediationImportOpen ? null : resolveRemediationItemPalaceId(remediationCurrentItem))
    ?? selectedRemediationPalaceId
    ?? resolveRemediationItemPalaceId(remediationCurrentItem)
  const activeMainPalaceId = inlineActiveItem
    ? (resolveRemediationItemPalaceId(inlineActiveItem) ?? lookupPalaceId)
    : (current?.palace_id ?? lookupPalaceIdOverride ?? null)
  const activeLookupPalaceId = isDirect
    ? lookupPalaceId
    : isPreviewTrack
      ? activePreviewPalaceId
      : isRemediationTrack
        ? activeRemediationPalaceId
        : inlineActiveItem
          ? (resolveRemediationItemPalaceId(inlineActiveItem) ?? lookupPalaceId)
          : lookupPalaceId
  const activeCopyPalaceId = isDirect
    ? directPalaceId
    : isPreviewTrack || isRemediationTrack || inlineActiveItem != null
      ? activeLookupPalaceId
      : (questionPalaceId ?? lookupPalaceId)
  const activeStageItem = isPreviewTrack
    ? (previewImportOpen ? null : previewCurrentItem)
    : isRemediationTrack
      ? (remediationImportOpen ? null : remediationCurrentItem)
      : inlineActiveItem
  const activeHeaderQuestion = isPreviewTrack
    ? (previewImportOpen ? null : previewCurrentItem)
    : isRemediationTrack
      ? (remediationImportOpen ? null : remediationCurrentItem)
      : inlineActiveItem ?? (isBatchActive && displayQuestions.length === 0 ? null : current)
  const activeHeaderQuestions = isPreviewTrack
    ? previewItems
    : isRemediationTrack
      ? remediationItems
      : displayQuestions
  const activeHeaderQuestionStates = isPreviewTrack
    ? remediation.previewSession.states
    : isRemediationTrack
      ? (remediation.currentRound?.states ?? {})
      : questionStates
  const activeHeaderWrongQuestions = useMemo(() => {
    if (isPreviewTrack) {
      return previewItems.filter((item) => {
        const st = remediation.previewSession.states[item.id]
        return st?.resolved === true && st.correct === false
      })
    }
    if (isRemediationTrack) {
      const states = remediation.currentRound?.states ?? {}
      return remediationItems.filter((item) => {
        const st = states[item.id]
        return st?.resolved === true && st.correct === false
      })
    }
    return displayWrongQuestions
  }, [displayWrongQuestions, isPreviewTrack, isRemediationTrack, previewItems, remediation.currentRound?.states, remediation.previewSession.states, remediationItems])
  const activeLookupFocusNodeUids = activeStageItem
    ? (activeStageItem.remediationMeta.targetNodeId ? [activeStageItem.remediationMeta.targetNodeId] : [])
    : effectiveLookupFocusNodeUids
  const activeLookupFocusPending = activeStageItem != null || isPreviewTrack || isRemediationTrack
    ? false
    : lookupFocusPending
  const activeLedgerUnitId = inlineActiveItem?.remediationMeta.unitId ?? quizTelemetry.activeUnit?.unitId

  // The palace of the current question, by name from the backend scope report.
  // A bare `宫殿 27` is unreadable during a session and disagrees with the name
  // shown on the card and in the scope list, so an unknown name shows nothing
  // rather than an id.
  const currentPalaceTitle = resolvePalaceTitleById(activeMainPalaceId)
  const remediationAnsweredCount = remediationItems.filter(
    (item) => remediation.currentRound?.states[item.id]?.resolved,
  ).length
  const remediationPalaceTitle = resolvePalaceTitleById(activeRemediationPalaceId)
  const previewPalaceTitle = resolvePalaceTitleById(activePreviewPalaceId)
  const scopeSummary = overlayScopeSummary(scopePalaces)
  const headerDetail = showConfig
    ? isDirect ? '' : scopeSummary
    : isPreviewTrack
      ? [
          previewItems.length > 0
            ? `预习 · 已练 ${previewAnsweredCount}/${previewItems.length}`
            : '章节预习',
          previewPalaceTitle || null,
        ].filter(Boolean).join(' · ')
      : isRemediationTrack
        ? [
            remediationItems.length > 0
              ? `补漏 R${remediation.activeRoundNumber} · 已答 ${remediationAnsweredCount}/${remediationItems.length}`
              : `补漏 R${remediation.nextCopyRoundNumber}`,
            remediationPalaceTitle || null,
          ].filter(Boolean).join(' · ')
        : loading
          ? '加载中…'
          : questions.length > 0
            ? [
                // The pager row owns the progress counter once there is more than one question.
                answeredCount > 0 ? `已答 ${answeredCount}` : null,
                currentPalaceTitle || null,
              ]
                .filter((part) => part != null && part !== '')
                .join(' · ')
            : isDirect
              ? '当前没有关联题目'
              : scopeSummary
  const singleQuestionLabel = !isPreviewTrack && !isRemediationTrack && !inlineActiveItem && !showConfig && !loading && questions.length === 1
    ? `已完成 ${answeredCount} / ${questions.length} 题`
    : null
  const handlePrioritizeWrongChange = isDirect || isHistory
    ? undefined
    : (enabled: boolean) => {
        setPrioritizeWrong(enabled)
        prioritizeWrongRef.current = enabled
        void saveClientPreference('freestyle_wrong_priority', enabled).then((result) => {
          if (!result.persisted) toast.error('错题优先开关未保存，请稍后重试。')
        })
        // Only reorder once the overlay is loaded: an empty local
        // state must never overwrite the round's saved answers.
        if (!enabled) return
        if (wrongUnitIds.length === 0) {
          toast.info('错题优先已开启：本轮还没有答错的题，答错后会把对应复习单元提前')
          return
        }
        if (!overlay) {
          toast.info('错题优先已开启')
          return
        }
        // Say what changed. Turning the switch on used to reorder
        // silently, so there was no way to tell whether it took
        // effect. The server counts the units it hoisted and the
        // palaces they live in; only those units move now, not the
        // whole palace.
        void prioritizeNow().then((round) => {
          const summary = round?.wrong_priority
          if (!summary) return
          if (summary.unit_count === 0) {
            toast.info('错题优先已开启：答错的复习单元已完成，没有需要提前的')
            return
          }
          const palaces = summary.palace_count > 0
            ? `，涉及 ${summary.palace_count} 个宫殿`
            : ''
          toast.success(`错题优先：已把 ${summary.unit_count} 个复习单元提前${palaces}`)
        })
      }

  const currentComboScopeKey = isDirect
    ? `quiz-direct:${directPalaceId ?? 'unknown'}:${directNodeUid ?? 'all'}`
    : `freestyle-overlay:${roundId}`
  const currentScopeLabel = isDirect
    ? '关联题目'
    : isHistory ? '历史题目' : overlayQuizScopeLabel(storedConfig.streams.quiz.quiz_scope)

  const currentRatingBadge = current ? (
    isDirect ? (
      directRoundId ? (
        <QuizQuestionRoundRating
          roundId={directRoundId}
          questionId={current.id}
          palaceId={current.palace_id ?? directPalaceId ?? null}
          open={open}
          onOpenSource={() => setPalaceLookupOpen(true)}
        />
      ) : null
    ) : (
      <QuizQuestionRoundRatingBadge
        rating={currentRating}
        pending={currentPending}
        palaceId={current.palace_id ?? null}
        onOpenSource={() => setRatingLookupOpen(true)}
      />
    )
  ) : null

  const handleSettleAndStartNextRound = useCallback(async () => {
    if (!props.onSettleAndStartNextRound) return
    const titleMap = new Map<number, string>()
    for (const sp of scopePalaces?.palaces ?? []) {
      if (sp.title) titleMap.set(sp.palace_id, sp.title)
    }
    for (const card of props.ratingCards ?? []) {
      if (card.type === 'mindmap_branch' && card.palace_id && card.palace_title) {
        titleMap.set(card.palace_id, card.palace_title)
      }
    }
    const archived = archiveSettledRound({
      roundId,
      questions,
      questionStates,
      wrongQuestions,
      telemetry: quizTelemetry.telemetry,
      aiRemediationRoundsDone: remediation.rounds.length,
      diagnosisEntries: remediation.diagnosisEntries,
      palaceTitleById: titleMap,
      currentIndex: index,
      config: storedConfig,
      overlay: overlay ?? undefined,
      ratingCards: [...ratingCards],
      bindingData: bindingData ?? undefined,
    })
    onArchiveCountChange()
    if (archived) {
      const pendingWrongs = archived.wrongItems.filter((w) => !w.resolvedLater).length
      if (pendingWrongs > 0) {
        toast.info(`已归档本轮战绩，${pendingWrongs} 道待攻坚错题可在「历史」重练`)
      } else {
        toast.success('本轮已归档至「历史战绩」')
      }
    }
    onOpenChange(false)
    props.onSettleAndStartNextRound()
  }, [
    onArchiveCountChange,
    onOpenChange,
    props,
    questionStates,
    questions,
    quizTelemetry.telemetry,
    remediation,
    roundId,
    scopePalaces?.palaces,
    storedConfig,
    overlay,
    ratingCards,
    bindingData,
    index,
    wrongQuestions,
  ])

  const handleSetUnitDisposition = useCallback(
    (unitId: string, disposition: Parameters<typeof remediation.setUnitDisposition>[1]) => {
      const unit = quizTelemetry.telemetry.units.find((u) => u.unitId === unitId)
      remediation.setUnitDisposition(unitId, disposition, unit?.wrongQuestionIds)
    },
    [quizTelemetry.telemetry.units, remediation],
  )

  const handleJumpToUnit = useCallback(
    (unit: UnitLiveSnapshot) => {
      if (editingQuestion) return
      const targetIdx = resolveJumpQuestionIndex(unit, questions, questionStates)
      if (targetIdx == null) return
      if (isBatchActive && !batchSelectedUnitIdSet.has(unit.unitId)) {
        applyBatchSelection([...batchView.validSelectedUnitIds, unit.unitId], { skipAutoJump: true })
      }
      if (remediation.activeTrack !== 'main') {
        remediation.setActiveTrack('main')
      }
      goToIndex(targetIdx)
      setMobileRailOpen(false)
    },
    [applyBatchSelection, batchSelectedUnitIdSet, batchView.validSelectedUnitIds, editingQuestion, goToIndex, isBatchActive, questionStates, questions, remediation],
  )

  const handlePassUnit = useCallback(
    (unit: UnitLiveSnapshot) => {
      remediation.setUnitDisposition(unit.unitId, 'skipped_done', unit.wrongQuestionIds)
      if (!props.onSyncRatings || !unit.cardId) return
      void props.onSyncRatings([{ cardId: unit.cardId, rating: 3 }])
        .then(() => {
          autoUnitRating.markManualSynced([{ cardId: unit.cardId, computedRating: 3 }])
          toast.success(`「${unit.title}」已按「记得」写入排期`)
        })
        .catch((err: unknown) => {
          remediation.setUnitDisposition(unit.unitId, null, unit.wrongQuestionIds)
          toast.error(err instanceof Error ? err.message : '写入排期失败，请重试。')
        })
    },
    [autoUnitRating, props, remediation],
  )

  const handleUndoUnit = useCallback(
    (unit: UnitLiveSnapshot) => {
      remediation.setUnitDisposition(unit.unitId, null, unit.wrongQuestionIds)
      if (unit.canUndoSync && props.onUndoUnitRating) {
        const queued = props.onUndoUnitRating(unit.cardId)
        if (queued) toast.info(`已撤销「${unit.title}」的评分`)
      }
    },
    [props, remediation],
  )

  const handleSkipNoQuestionUnit = useCallback(
    (unit: UnitLiveSnapshot) => {
      if (!props.onExcludeCards) return
      props.onExcludeCards([unit.cardId])
      toast.info(`已将「${unit.title}」跳过本轮，原排期不变`)
    },
    [props],
  )

  const handleConfirmPassPalace = useCallback(async () => {
    if (!passPalaceTarget || passPalaceBusy) return
    const targets = passPalaceTarget.units.filter(
      (u) => Boolean(u.cardId) && !(u.syncState === 'synced' && (u.syncedRating === 3 || u.syncedRating === 4)),
    )
    if (targets.length === 0) {
      setPassPalaceTarget(null)
      return
    }
    setPassPalaceBusy(true)
    try {
      if (props.onSyncRatings) {
        const payload = targets.map((u) => ({ cardId: u.cardId, rating: 3 as const }))
        await props.onSyncRatings(payload)
        autoUnitRating.markManualSynced(payload.map((entry) => ({ cardId: entry.cardId, computedRating: 3 })))
      }
      for (const u of targets) {
        if (u.phase === 'weak_pending' || u.phase === 'remediating') {
          remediation.setUnitDisposition(u.unitId, 'skipped_done', u.wrongQuestionIds)
        }
      }
      toast.success(`「${passPalaceTarget.title}」${targets.length} 个单元已按「记得」写入排期`)
      setPassPalaceTarget(null)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '写入排期失败，请重试。')
    } finally {
      setPassPalaceBusy(false)
    }
  }, [autoUnitRating, passPalaceBusy, passPalaceTarget, props, remediation])

  const setupPanelElement = (
    <OverlayQuizSetupPanel
      roundId={roundId}
      planVersion={planVersion}
      storedConfig={storedConfig}
      setupDone={setupDone}
      scopePalaces={scopePalaces}
      palaceCount={roundReviewPalaceCount}
      // adoptRound, not raw onRoundSync: the setup panel's ensure is
      // what first populates `scope_palaces` on a fresh open, and the
      // list beside it renders that state.
      onRoundSync={adoptRound}
      directMode={isDirect}
      directQuestionCount={questions.length}
      aiQuestionCount={overlay?.ai_question_count ?? 0}
      onOpenClearAi={!isDirect ? () => setClearAiOpen(true) : undefined}
      onOpenPalaceRangeConfig={!isDirect ? props.onOpenPalaceRangeConfig : undefined}
      aiModelLabel={savedQuizAi.config?.label ?? null}
      onOpenAiSettings={!isDirect ? openQuizAiSettings : undefined}
      onClose={() => setConfigOpen(false)}
      onConfirm={(choice) => {
        onConfirmSetup(choice)
        setConfigOpen(false)
      }}
    />
  )

  const handleToggleRemediationUnitSelect = useCallback((unitId: string) => {
    setRemediationExcludedUnitIds((prev) => {
      const next = new Set(prev)
      if (next.has(unitId)) next.delete(unitId)
      else next.add(unitId)
      return next
    })
  }, [])

  const handleToggleRemediationPalaceSelect = useCallback((palaceUnitIds: readonly string[]) => {
    if (palaceUnitIds.length === 0) return
    setRemediationExcludedUnitIds((prev) => {
      const allSelected = palaceUnitIds.every((id) => !prev.has(id))
      const next = new Set(prev)
      for (const id of palaceUnitIds) {
        if (allSelected) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }, [])

  const handlePreviewCurrentUnit = useCallback(() => {
    if (!current || isDirect || isHistory) return
    const matchedUnit = quizTelemetry.telemetry.unitByQuestionId.get(current.id)
      ?? quizTelemetry.telemetry.units.find((u) => u.palaceId === current.palace_id)
    if (matchedUnit) {
      remediation.setPreviewSelectedUnits([matchedUnit.unitId])
    } else if (current.palace_id != null) {
      const palaceUnitIds = quizTelemetry.telemetry.units
        .filter((u) => u.palaceId === current.palace_id)
        .map((u) => u.unitId)
      if (palaceUnitIds.length > 0) remediation.setPreviewSelectedUnits(palaceUnitIds)
    }
    remediation.setPreviewReturnAnchor(current.id)
    remediation.setActiveTrack('preview')
  }, [current, isDirect, isHistory, quizTelemetry.telemetry.unitByQuestionId, quizTelemetry.telemetry.units, remediation])

  const [previewPrepareSignal, setPreviewPrepareSignal] = useState(0)
  const nextPreviewUnit = useMemo(() => findNextPreviewUnit({
    units: quizTelemetry.telemetry.units,
    selectedUnitIds: remediation.previewSession.selectedUnitIds,
    previewItems,
    coverage: remediation.previewCoverageByUnit,
  }), [previewItems, quizTelemetry.telemetry.units, remediation.previewCoverageByUnit, remediation.previewSession.selectedUnitIds])
  // 预习做完后「预习下一节」：选中下一节、留在预习轨道并打开出题面板，等你复制或生成题目。
  const handlePreviewNextSection = useCallback(() => {
    if (!nextPreviewUnit || isDirect || isHistory) return
    remediation.setPreviewSelectedUnits([nextPreviewUnit.unitId])
    remediation.setPreviewReturnAnchor(null)
    remediation.setActiveTrack('preview')
    setPreviewImportOpen(true)
    setPreviewPrepareSignal((n) => n + 1)
  }, [isDirect, isHistory, nextPreviewUnit, remediation])

  const handlePreviewPalace = useCallback((palace: PalaceLiveSnapshot) => {
    if (isDirect || isHistory) return
    const unitIds = palace.units.map((u) => u.unitId)
    if (unitIds.length === 0) return
    remediation.setPreviewSelectedUnits(unitIds)
    remediation.setPreviewReturnAnchor(null)
    remediation.setActiveTrack('preview')
    setMobileRailOpen(false)
  }, [isDirect, isHistory, remediation])

  const handleSupplementPalace = useCallback((palace: PalaceLiveSnapshot) => {
    if (isHistory) return
    setSupplementPalaceId(palace.palaceId)
    setSupplementOpen(true)
    setMobileRailOpen(false)
  }, [isHistory])

  const handleSupplementImported = useCallback((
    created: PalaceQuizQuestion[],
    { addToCurrentStream }: { addToCurrentStream: boolean },
  ) => {
    if (!addToCurrentStream || created.length === 0) return
    setQuestions((prev) => {
      const existingIds = new Set(prev.map((q) => q.id))
      const fresh = created.filter((q) => !existingIds.has(q.id))
      return fresh.length > 0 ? [...prev, ...fresh] : prev
    })
  }, [setQuestions])

  const handleCondensedImported = useCallback((created: PalaceQuizQuestion[]) => {
    if (created.length === 0) return
    setQuestions((prev) => {
      const existingIds = new Set(prev.map((q) => q.id))
      const fresh = created.filter((q) => !existingIds.has(q.id))
      return fresh.length > 0 ? [...prev, ...fresh] : prev
    })
    probeReview.setMode('probe')
    if (remediation.activeTrack !== 'main') {
      remediation.setActiveTrack('main')
    }
  }, [probeReview, remediation, setQuestions])

  const handleReturnToPreviewAnchor = useCallback(() => {
    const anchorId = remediation.previewSession.returnAnchorQuestionId
    remediation.setPreviewReturnAnchor(null)
    remediation.setActiveTrack('main')
    if (anchorId != null) {
      const targetIdx = questions.findIndex((q) => q.id === anchorId)
      if (targetIdx >= 0) goToIndex(targetIdx)
    }
  }, [goToIndex, questions, remediation])

  const handleEnterMainExamFromPreview = useCallback((unitIds: readonly string[]) => {
    remediation.setPreviewReturnAnchor(null)
    if (isBatchActive && unitIds.length > 0 && unitIds.every((id) => !batchSelectedUnitIdSet.has(id))) {
      applyBatchSelection(unitIds, { skipAutoJump: true })
    }
    remediation.setActiveTrack('main')
    for (const uid of unitIds) {
      const unit = quizTelemetry.telemetry.unitById.get(uid)
      if (!unit) continue
      const targetIdx = resolveJumpQuestionIndex(unit, questions, questionStates)
      if (targetIdx != null) {
        goToIndex(targetIdx)
        return
      }
    }
    if (unitIds.length > 0) {
      toast.info('所选预习单元在本轮真题池暂无题目，已切回主线真题。')
    }
  }, [applyBatchSelection, batchSelectedUnitIdSet, goToIndex, isBatchActive, questionStates, questions, quizTelemetry.telemetry.unitById, remediation])

  const handleCopyPreviewPack = useCallback(async (
    unitIds: string[],
    options?: { focusUncoveredOnly?: boolean; retryWrongOnly?: boolean },
  ) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error('当前环境不支持写入剪贴板。')
      return
    }
    const selectedUnits = quizTelemetry.telemetry.units.filter((u) => unitIds.includes(u.unitId))
    if (selectedUnits.length === 0) {
      toast.info('请先勾选要预习的章节或单元。')
      return
    }
    setCopyingPreview(true)
    try {
      const retryWrongItems = options?.retryWrongOnly
        ? remediation.previewSession.items.filter((item) => {
            const st = remediation.previewSession.states[item.id]
            return st?.resolved && st.correct === false
          })
        : []
      const { unitNodesPatch, combinedPrompt } = await buildPreviewPackJobs({
        selectedUnits,
        cards: ratingCards,
        bindingData,
        previewSession: remediation.previewSession,
        focusUncoveredOnly: options?.focusUncoveredOnly,
        retryWrongItems,
      })
      remediation.recordPreviewUnitNodes(unitNodesPatch)
      if (!combinedPrompt.trim()) {
        toast.info('当前所选范围没有可导出的预习内容。')
        return
      }
      await navigator.clipboard.writeText(combinedPrompt)
      toast.success(
        retryWrongItems.length > 0
          ? `已复制 ${retryWrongItems.length} 道预习错题巩固包。`
          : `已复制 ${selectedUnits.length} 个单元的章节预习包。`,
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '复制预习包失败。')
    } finally {
      setCopyingPreview(false)
    }
  }, [bindingData, quizTelemetry.telemetry.units, ratingCards, remediation])

  const handleGeneratePreview = useCallback((
    unitIds: string[],
    options?: { focusUncoveredOnly?: boolean; retryWrongOnly?: boolean },
  ) => {
    void (async () => {
      if (!(savedQuizAi.config ?? await savedQuizAi.reload())) {
        toast.info('请先在「设置 → AI」填写中转站地址和密钥。')
        openQuizAiSettings()
        return
      }
      const resolvedAi = await savedQuizAi.confirm(`预习题（已选 ${unitIds.length} 项）`)
      if (!resolvedAi) return
      const selectedUnits = quizTelemetry.telemetry.units.filter((u) => unitIds.includes(u.unitId))
      if (selectedUnits.length === 0) {
        toast.info('请先勾选要预习的章节或单元。')
        return
      }
      const retryWrongItems = options?.retryWrongOnly
        ? remediation.previewSession.items.filter((item) => {
            const st = remediation.previewSession.states[item.id]
            return st?.resolved && st.correct === false
          })
        : []
      await automaticPreview.generate(
        async () => {
          const { jobs, unitNodesPatch } = await buildPreviewPackJobs({
            selectedUnits,
            cards: ratingCards,
            bindingData,
            previewSession: remediation.previewSession,
            focusUncoveredOnly: options?.focusUncoveredOnly,
            retryWrongItems,
          })
          remediation.recordPreviewUnitNodes(unitNodesPatch)
          return jobs
        },
        resolvedAi.options,
        (text, job) => remediation.parsePreviewDraftText(
          text,
          job.unitIds?.[0] ?? selectedUnits[0]?.unitId,
          bindingData,
          {
            fallbackPalaceId: job.palaceId,
            allowedUnitIds: job.unitIds,
            knownUnits: knownRemediationUnits,
          },
        ),
        resolvedAi.effort === 'default' ? undefined : resolvedAi.effort,
      )
    })()
  }, [automaticPreview, bindingData, knownRemediationUnits, openQuizAiSettings, quizTelemetry.telemetry.units, ratingCards, remediation, savedQuizAi])

  const previewWorkbenchElement = (
    <ChapterPreviewWorkbench
      telemetry={quizTelemetry.telemetry}
      previewSession={remediation.previewSession}
      previewCoverageByUnit={remediation.previewCoverageByUnit}
      automatic={automaticPreview.status}
      automaticModelLabel={savedQuizAi.config?.label ?? null}
      copying={copyingPreview}
      collectingId={remediation.collectingId}
      fontScalePercent={fontScale.percent}
      comboScopeKey={`${currentComboScopeKey}:preview`}
      showInlineUnitPicker={isPwaQuiz || railCollapsed}
      onToggleUnit={remediation.togglePreviewUnit}
      onSelectAllPalaceUnits={remediation.togglePreviewPalace}
      onCopyPreviewPack={(unitIds, opts) => void handleCopyPreviewPack(unitIds, opts)}
      onGeneratePreview={handleGeneratePreview}
      onResetAutomatic={automaticPreview.reset}
      onOpenAiSettings={openQuizAiSettings}
      onParseDraft={(rawText) => remediation.parsePreviewDraftText(
        rawText,
        remediation.previewSession.selectedUnitIds[0],
        bindingData,
        {
          fallbackPalaceId: selectedPreviewPalaceId,
          allowedUnitIds: remediation.previewSession.selectedUnitIds,
          knownUnits: knownRemediationUnits,
        },
      )}
      onImportItems={(items) => remediation.importPreviewItems(items)}
      onSelectIndex={remediation.setPreviewActiveIndex}
      onUpdateState={remediation.updatePreviewState}
      onCollectItem={(item) => void remediation.collectItemToBank(item)}
      onClearPreview={remediation.clearPreviewSession}
      onEnterMainExam={handleEnterMainExamFromPreview}
      onReturnToAnchor={remediation.previewSession.returnAnchorQuestionId != null ? handleReturnToPreviewAnchor : undefined}
      interactionRef={previewInteractionRef}
      onImportOpenChange={setPreviewImportOpen}
      importOnly={isPwaQuiz}
      nextSectionTitle={nextPreviewUnit?.title ?? null}
      onPreviewNextSection={nextPreviewUnit ? handlePreviewNextSection : undefined}
      prepareSignal={previewPrepareSignal}
    />
  )

  // 蓝图阶段：出题前先让学习者确认「这次考哪几个点」，确认后才走原来的出题链路。
  const blueprintBoardElement = blueprint.state.phase === 'idle' || !blueprintConfirm ? null : (
    <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-background p-4" data-testid="blueprint-stage">
      {blueprint.state.phase === 'loading' ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          正在想这次考哪几个点…
        </div>
      ) : blueprint.state.phase === 'error' ? (
        <div className="py-8 text-center">
          <p role="alert" className="text-sm text-destructive">{blueprint.state.error}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-3"
            onClick={() => { blueprint.reset(); setBlueprintConfirm(null); setBlueprintTarget(null) }}
          >
            返回
          </Button>
        </div>
      ) : (
        <BlueprintBoard
          blueprint={blueprint.state.blueprint}
          wrongStem={blueprintTarget?.stem ?? ''}
          wrongNote={blueprintTarget?.note}
          busy={automaticRemediation.status.phase === 'generating'}
          onChange={blueprint.update}
          onConfirm={() => {
            const run = blueprintConfirm
            const directive = renderBlueprintDirective(blueprint.state.blueprint)
            blueprint.reset()
            setBlueprintConfirm(null)
            setBlueprintTarget(null)
            void run?.(directive)
          }}
          onRegenerate={() => { blueprint.reset(); setBlueprintConfirm(null); setBlueprintTarget(null) }}
          onCancel={() => { blueprint.reset(); setBlueprintConfirm(null); setBlueprintTarget(null) }}
        />
      )}
    </div>
  )

  const remediationWorkbenchElement = blueprintBoardElement ?? (
    <RemediationWorkbench
      automatic={automaticRemediation.status}
      automaticModelLabel={savedQuizAi.config?.label ?? null}
      onOpenAiSettings={openQuizAiSettings}
      onConfigurePrompt={(unitIds, roundNum) => { setAutomaticPromptConfig(true); setAttackPackDialog({ open: true, unitIds, roundNum }) }}
      onResetAutomatic={automaticRemediation.reset}
      onGenerate={(unitIds, roundNum) => { void (async () => {
        if (!(savedQuizAi.config ?? await savedQuizAi.reload())) {
          toast.info('请先在「设置 → AI」填写中转站地址和密钥。')
          openQuizAiSettings()
          return
        }
        const resolvedAi = await savedQuizAi.confirm('补漏题')
        if (!resolvedAi) return
        const { effectiveUnits, selectedQuestions } = resolveAttackPackSelection(unitIds)
        const config = readAttackPackConfig()
        const batch = remediation.prepareAttackBatch(selectedQuestions, config)
        if (!batch) return
        const batchQuestions = batch.questions
        // 出题前先给一份命题蓝图：学习者删改确认后，AI 才照着这个方案出题。
        // 没有蓝图就直接出题的话，AI 跑偏到相邻考点要等题出完才发现。
        const blueprintTarget = batchQuestions[0]
        const blueprintPalaceId = blueprintTarget?.palace_id ?? lookupPalaceId
        if (!blueprintTarget || blueprintPalaceId == null) {
          toast.info('没有可出题的错题。')
          return
        }
        const explicitTotalCap = configuredTotalCap(config)
        const perSourceMax = configuredPerQuestionCount(config)
        const palaceGroups = [...new Set(batchQuestions.map((question) => question.palace_id ?? lookupPalaceId).filter((id): id is number => id != null))]
          .map((palaceId) => ({
            palaceId,
            selected: batchQuestions.filter((q) => (q.palace_id ?? lookupPalaceId) === palaceId),
          }))
          .filter((group) => group.selected.length > 0)
        const groupCaps = explicitTotalCap != null && palaceGroups.length > 1
          ? allocateTotalCapAcrossJobs(palaceGroups.map((g) => g.selected.length), explicitTotalCap, perSourceMax)
          : palaceGroups.map(() => explicitTotalCap)
        const capByPalace = new Map<number, number | null>(
          palaceGroups.map((group, idx) => [group.palaceId, groupCaps[idx] ?? null]),
        )
        const runGeneration = (blueprintDirective: string) => automaticRemediation.generate(async () => {
          const activeGroups = palaceGroups.filter((group) => {
            const cap = capByPalace.get(group.palaceId) ?? null
            return cap == null || cap > 0
          })
          return Promise.all(activeGroups.map(async ({ palaceId, selected }) => {
            const units = effectiveUnits.filter((unit) => unit.palaceId === palaceId)
            const ids = new Set(selected.map((q) => q.id))
            const rootIds = new Set<number>(
              selected.flatMap((q) => {
                const meta = (q as { remediationMeta?: { rootSourceId?: number | null; derivedFromQuestionId?: number | null } }).remediationMeta
                return [q.id, meta?.rootSourceId, meta?.derivedFromQuestionId].filter((id): id is number => id != null)
              }),
            )
            const unitTitles = new Set(units.map((unit) => unit.title))
            const palaceDiagnosisEntries = remediation.diagnosisEntries.filter(
              (entry) => entry.palaceId === palaceId || (entry.unitId != null && units.some((u) => u.unitId === entry.unitId)) || unitTitles.has(entry.unitTitle),
            )
            return { palaceId, unitIds: units.map((unit) => unit.unitId), sourceQuestionIds: [...ids], prompt: await buildAttackPackText(selected, { ...questionStates, ...remediation.allStates }, palaceId, {
              strategy: config.strategy, roundNumber: roundNum, packConfig: config,
              totalCapOverride: capByPalace.get(palaceId) ?? null,
              unitDiagnoses: units.map((unit) => ({ unitId: unit.unitId, unitTitle: unit.title, palaceId, rating: unit.effectiveRating === 2 ? 2 : 1, wrongCount: unit.mainWrong, questionIds: unit.wrongQuestionIds })),
              diagnosisEntries: palaceDiagnosisEntries,
              priorRoundWrongs: remediation.priorRoundWrongs.filter((entry) => (
                (entry.derivedFromQuestionId != null && ids.has(entry.derivedFromQuestionId))
                || (entry.rootSourceId != null && rootIds.has(entry.rootSourceId))
                || unitTitles.has(entry.unitTitle)
              )).slice(-20),
              blueprintDirective,
            }) }
          }))
        }, resolvedAi.options, (text, job) => {
          const parsed = remediation.parseDraftText(text, roundNum, bindingData, {
            fallbackPalaceId: job.palaceId,
            allowedUnitIds: job.unitIds,
            knownUnits: knownRemediationUnits,
          })
          const sourceIds = job.sourceQuestionIds ?? []
          const budget = resolveRemediationCountBudget(config, {
            sourceCount: sourceIds.length || undefined,
            totalCapOverride: capByPalace.get(job.palaceId) ?? null,
          })
          const { kept } = enforceRemediationCountLimit(
            parsed.items,
            (item) => item.remediationMeta.derivedFromQuestionId ?? item.id,
            toRemediationCountLimit(budget),
            sourceIds,
          )
          return { ...parsed, items: kept }
        }, resolvedAi.effort === 'default' ? undefined : resolvedAi.effort, batch.commit)
        setBlueprintConfirm(() => runGeneration)
        const firstUnit = effectiveUnits.find((unit) => unit.palaceId === blueprintPalaceId)
        const blueprintPalace = quizTelemetry.telemetry.palaces.find((palace) => palace.palaceId === blueprintPalaceId)
        const blueprintBudget = resolveRemediationCountBudget(config, { sourceCount: 1 })
        const blueprintRequest = await buildBlueprintRequest({
          question: blueprintTarget,
          palaceId: blueprintPalaceId,
          palaceTitle: firstUnit?.palaceTitle ?? '',
          subject: blueprintPalace?.subjectName ?? '',
          chapter: blueprintPalace?.chapterName ?? '',
          selectedOptionId: (questionStates[blueprintTarget.id] ?? remediation.allStates[blueprintTarget.id])?.selectedOptionId ?? null,
          exactPoints: blueprintBudget.perSourceMax != null ? blueprintBudget.totalMax : null,
          maxPoints: blueprintBudget.totalMax,
        })
        setBlueprintTarget({
          stem: blueprintTarget.stem,
          note: blueprintRequest.selectedText
            ? `你选了「${blueprintRequest.selectedText}」，正确答案是「${blueprintRequest.correctText}」`
            : '',
        })
        await blueprint.load(
          blueprintRequest,
          resolvedAi.options,
          resolvedAi.effort === 'default' ? undefined : resolvedAi.effort,
        )
      })() }}
      telemetry={quizTelemetry.telemetry}
      rounds={remediation.rounds}
      currentRound={remediation.currentRound}
      activeRoundNumber={remediation.activeRoundNumber}
      activeIndex={remediation.activeIndex}
      promptStrategy={remediation.promptStrategy}
      nextCopyRoundNumber={remediation.nextCopyRoundNumber}
      priorRoundWrongs={remediation.priorRoundWrongs}
      diagnosisEntries={remediation.diagnosisEntries}
      onUpdateDiagnosis={remediation.updateDiagnosisEntry}
      onRemoveDiagnosis={remediation.removeDiagnosisEntry}
      controlledSelectedUnitIds={!isPwaQuiz ? remediationSelectedUnitIds : undefined}
      onToggleControlledUnit={!isPwaQuiz ? handleToggleRemediationUnitSelect : undefined}
      hideInlineUnitChips={!isPwaQuiz && !railCollapsed}
      exporting={exportingRemediation != null}
      collectingId={remediation.collectingId}
      latestReceipt={quizTelemetry.activeReceipt}
      fontScalePercent={fontScale.percent}
      comboScopeKey={currentComboScopeKey}
      onSelectStrategy={remediation.setPromptStrategy}
      onCopyAttackPack={(unitIds, roundNum) => handleCopyAttackPack(unitIds, roundNum)}
      onParseDraft={(rawText, roundNum) => remediation.parseDraftText(rawText, roundNum, bindingData, {
        fallbackPalaceId: selectedRemediationPalaceId,
        allowedUnitIds: remediationSelectedUnitIds,
        knownUnits: knownRemediationUnits,
      })}
      onImportItems={remediation.importParsedItems}
      onSelectRound={remediation.setActiveRoundNumber}
      onSelectIndex={remediation.setActiveIndex}
      onUpdateState={remediation.updateRemediationState}
      onCollectItem={(item) => void remediation.collectItemToBank(item)}
      onStartNextRound={() => { remediation.prepareNextRound() }}
      onBackToMain={() => remediation.setActiveTrack('main')}
      showHeaderBack={false}
      onOpenEndRound={!isHistory && props.onSettleAndStartNextRound ? () => setEndRoundOpen(true) : undefined}
      batchLocked={remediation.batchLocked}
      activeBatchSummary={remediation.activeBatchSummary}
      onResolveBatch={remediation.resolveActiveBatch}
      onOpenNextBatch={() => handleCopyAttackPack()}
      interactionRef={remediationInteractionRef}
      onImportOpenChange={setRemediationImportOpen}
      importOnly={isPwaQuiz}
    />
  )

  const inlineRemediationElement = inlineAi.activeEntry ? (
              <InlineAiRemediationSurface
                entry={inlineAi.activeEntry}
                groupEntries={inlineAi.activeGroupEntries}
                pendingConfirmation={inlineAi.pendingConfirmation}
                aiPrefs={aiPrefs}
                onToggleEscalation={() => updateAiPrefs({
                  escalation: aiPrefs.escalation === 'confirm' ? 'until_all_correct' : 'confirm',
                })}
                fontScalePercent={fontScale.percent}
                comboScopeKey={`inline-ai:${remediationRoundId}`}
                collectingId={remediation.collectingId}
                onUpdateState={inlineAi.updateInlineState}
                onCollectItem={(item) => void remediation.collectItemToBank(item)}
                onSelectEntry={inlineAi.setActiveInlineId}
                onContinueNextRound={inlineAi.handleContinueNextRound}
                onMarkDone={inlineAi.handleMarkConfirmationDone}
                onBackToMain={() => inlineAi.setActiveInlineId(null)}
              />
  ) : null
  const inlineBlockingElement = inlineAi.blockingState ? (
    <InlineAiBlockingBanner
      state={inlineAi.blockingState}
      onSkipToBackground={inlineAi.dismissBlockingToBackground}
      onRetry={inlineAi.retryBlocking}
    />
  ) : null

  const probeModeBarElement =
    !showConfig && !isDirect && !isHistory && remediation.activeTrack === 'main' && quizTelemetry.telemetry.units.length > 0 ? (
      <ProbeModeBar
        mode={probeReview.mode}
        onModeChange={probeReview.setMode}
        savedQuestionCount={probeReview.probePlan.savedQuestionCount}
        staleUnitCount={probeReview.probePlan.staleUnitIds.length}
        condensedFreshTotal={probeReview.probePlan.condensedFreshTotal}
        onOpenCondensedPack={() => setCondensedPackOpen(true)}
        compact={isPwaQuiz}
        disabled={editingQuestion}
      />
    ) : null

  const probeRatingStripElement =
    probeReview.activeUnitRatingPrompt && !isDirect && !isHistory && remediation.activeTrack === 'main' ? (
      <ProbeUnitRatingStrip
        prompt={probeReview.activeUnitRatingPrompt}
        saving={probeReview.ratingSaving}
        compact={isPwaQuiz}
        onRate={(unitId, cardId, rating) => void probeReview.handleRateUnit(unitId, cardId, rating)}
        onGoToRemediation={() => remediation.setActiveTrack('remediation')}
      />
    ) : null

  // 右侧「本轮面板」：电脑内嵌；手机刷题流作为右侧抽屉（同一个组件、同一套操作）。
  const renderLedgerRail = (drawer: boolean) => (
    <QuizPalaceLedgerRail
      telemetry={quizTelemetry.telemetry}
      activeTrack={remediation.activeTrack}
      isHistory={isHistory}
      mainAnswered={answeredCount}
      batchLocked={remediation.batchLocked}
      batchPendingCount={remediation.activeBatchSummary.pendingCount}
      activeUnitId={activeLedgerUnitId}
      flashedUnitIds={quizTelemetry.flashedUnitIds}
      hasSyncRatings={Boolean(props.onSyncRatings)}
      autoSync={autoUnitRating.autoSync}
      autoSyncing={autoUnitRating.autoSyncing}
      onAutoSyncChange={autoUnitRating.setAutoSync}
      onOpenSyncRatings={() => setRatingSyncOpen(true)}
      onRetryUnsavedRatings={props.onRetryUnsavedRatings}
      prioritizeWrong={prioritizeWrong}
      onPrioritizeWrongChange={handlePrioritizeWrongChange}
      onOpenEndRound={
        !isHistory && props.onSettleAndStartNextRound
          ? () => {
              setMobileRailOpen(false)
              setEndRoundOpen(true)
            }
          : undefined
      }
      onOpenClearAi={() => setClearAiOpen(true)}
      onOpenCondensedPack={!isHistory && quizTelemetry.telemetry.units.length > 0 ? () => {
        setMobileRailOpen(false)
        setCondensedPackOpen(true)
      } : undefined}
      pendingArchiveCount={pendingArchiveCount}
      onOpenHistory={openHistory}
      historyLabel={isHistory ? '切换历史' : undefined}
      selectionMode={
        isHistory
          ? 'none'
          : remediation.activeTrack === 'preview' && (previewImportOpen || previewItems.length === 0)
            ? 'preview'
            : remediation.activeTrack === 'remediation' && remediationImportOpen
              ? 'remediation'
              : 'batch'
      }
      selectedUnitIds={
        remediation.activeTrack === 'preview' && (previewImportOpen || previewItems.length === 0)
          ? new Set(remediation.previewSession.selectedUnitIds)
          : remediation.activeTrack === 'remediation' && remediationImportOpen
            ? new Set(remediationSelectedUnitIds)
            : batchSelectedUnitIdSet
      }
      batchQuestionCount={displayQuestions.length}
      onClearBatchSelection={isBatchActive ? () => applyBatchSelection([]) : undefined}
      previewCoverageByUnit={remediation.previewCoverageByUnit}
      onToggleUnitSelect={
        remediation.activeTrack === 'preview' && (previewImportOpen || previewItems.length === 0)
          ? remediation.togglePreviewUnit
          : remediation.activeTrack === 'remediation' && remediationImportOpen
            ? handleToggleRemediationUnitSelect
            : handleToggleBatchUnit
      }
      onTogglePalaceSelect={
        remediation.activeTrack === 'preview' && (previewImportOpen || previewItems.length === 0)
          ? remediation.togglePreviewPalace
          : remediation.activeTrack === 'remediation' && remediationImportOpen
            ? handleToggleRemediationPalaceSelect
            : handleToggleBatchGroup
      }
      onPreviewPalace={!isHistory ? handlePreviewPalace : undefined}
      onSupplementPalace={!isHistory ? handleSupplementPalace : undefined}
      onJumpToUnit={handleJumpToUnit}
      onPassUnit={!isHistory ? handlePassUnit : undefined}
      onUndoUnit={!isHistory ? handleUndoUnit : undefined}
      onDeferUnit={!isHistory ? (unit, deferred) => handleSetUnitDisposition(unit.unitId, deferred ? 'deferred_later' : null) : undefined}
      onSkipNoQuestionUnit={!isHistory && props.onExcludeCards ? handleSkipNoQuestionUnit : undefined}
      onPassPalace={!isHistory && props.onSyncRatings ? (palace) => setPassPalaceTarget(palace) : undefined}
      onSkipPalaceQuiz={!isHistory ? (palace) => {
        setSkipPalaceOverrideId(palace.palaceId)
        palaceSkip.openSkipConfirm()
      } : undefined}
      collapsed={railCollapsed}
      onCollapsedChange={setRailCollapsed}
      mobileOpen={drawer || mobileRailOpen}
    drawer={drawer}
      onMobileClose={() => setMobileRailOpen(false)}
      disabled={editingQuestion}
    />
  )

  return (
    <AttackPackSessionContext.Provider value={() => handleCopyAttackPack()}>
      <QuizWindowFrame open={open && !props.suspended} onOpenChange={onOpenChange} presentation={presentation} immersivePwa={isPwaQuiz} className={QUIZ_ANSWERING_DIALOG_CLASS} clayStage={!isPwaQuiz} ref={fontScale.contentRef}>
        {isPwaQuiz ? (
          <PwaFreestyleQuizDeck
            presentation={presentation}
            isDirect={isDirect}
            historyMode={isHistory}
            showConfig={showConfig}
            setupDone={setupDone}
            loading={loading}
            loadError={loadError}
            questions={displayQuestions}
            questionStates={questionStates}
            wrongQuestions={displayWrongQuestions}
            index={Math.max(0, displayIndex)}
            answeredCount={displayAnsweredCount}
            current={isBatchActive && displayQuestions.length === 0 ? null : current}
            currentState={currentState}
            currentPalaceTitle={currentPalaceTitle}
            scopeLabel={isBatchActive && batchScopeLabel ? batchScopeLabel : currentScopeLabel}
            isBatchActive={isBatchActive}
            isBatchComplete={isBatchComplete}
            weakUnitCount={effectiveWeakUnits.length}
            nextUnfinishedBatchLabel={nextUnfinishedBatch?.label ?? null}
            onSelectNextBatch={
              nextUnfinishedBatch ? () => applyBatchSelection(nextUnfinishedBatch.unitIds) : undefined
            }
            onClearBatchSelection={
              !isDirect && !isHistory && isBatchActive ? () => applyBatchSelection([]) : undefined
            }
            limitReachedText={!isDirect && overlay?.limit_reached
              ? `已达本轮上限 ${questions.length} 题（候选 ${overlay.candidate_count}）。`
              : null}
            canEditCurrent={canEditCurrent}
            editingQuestion={editingQuestion}
            savingEdit={questionEdit.saving}
            prioritizeWrong={prioritizeWrong}
            hasSyncRatings={!isDirect && Boolean(props.onSyncRatings)}
            canSyncRatings={questions.some((question) => questionStates[question.id]?.resolved)}
            autoSyncRatings={autoUnitRating.autoSync}
            autoSyncingRatings={autoUnitRating.autoSyncing}
            lookupPalaceId={activeLookupPalaceId}
            copyPalaceId={activeCopyPalaceId}
            copyingOutline={copyingOutline}
            fontScalePercent={fontScale.percent}
            interactionRef={questionInteractionRef}
            comboScopeKey={currentComboScopeKey}
            ratingBadge={currentRatingBadge}
            scopeNoticeSlot={(
              <OverlayQuizScopeLeftNotice
                notice={isHistory ? history.warning : scopeNotice}
                onDismiss={() => setScopeNotice('')}
              />
            )}
            setupPanelSlot={setupPanelElement}
            mainStageSlot={inlineRemediationElement}
            mainNoticeSlot={
              probeModeBarElement || inlineBlockingElement ? (
                <>
                  {probeModeBarElement}
                  {inlineBlockingElement}
                </>
              ) : null
            }
            afterAnswerSlot={probeRatingStripElement}
            palaceSkipDialogSlot={!isDirect ? palaceSkip.confirmDialog : null}
            onClose={() => onOpenChange(false)}
            onToggleConfig={isHistory ? noop : () => setConfigOpen((value) => !value)}
            onReload={() => (isDirect ? direct.reload() : void ensureSession())}
            onGoToIndex={goToDisplayIndex}
            onSaveEdit={questionEdit.save}
            onCancelEdit={closeQuestionEditor}
            onToggleEdit={editingQuestion ? closeQuestionEditor : questionEdit.openEditor}
            onStateChange={(updater) => {
              if (!current) return
              updateLocalState(current.id, updater)
            }}
            onResetAnswer={resetCurrentAnswer}
            onChoiceResolve={handleChoiceResolve}
            onShortAnswerSubmit={() => {
              if (!current) return
              orchestration.handleShortAnswerSubmit(current.id)
              if (isDirect) questionSet?.onQuestionCompleted?.(current.id)
            }}
            getDurationMs={dwell.elapsedMs}
            onToggleMark={(marked) => void handleToggleMark(marked)}
            onOpenPalace={() => setPalaceLookupOpen(true)}
            onCopyOutline={(palaceId) => void copyOutline(palaceId)}
            onPrioritizeWrongChange={handlePrioritizeWrongChange}
            onAutoSyncRatingsChange={autoUnitRating.setAutoSync}
            onOpenSyncRatings={() => setRatingSyncOpen(true)}
            onOpenPalaceSkip={isHistory ? noop : () => { setSkipPalaceOverrideId(null); palaceSkip.openSkipConfirm() }}
            onOpenClearProgress={isHistory ? noop : () => setClearProgressOpen(true)}
            onOpenDeleteConfirm={isHistory ? noop : openDeleteConfirm}
            activeTrack={remediation.activeTrack}
            onToggleTrack={!isDirect ? () => remediation.setActiveTrack((t) => (t === 'main' ? 'remediation' : 'main')) : undefined}
            telemetry={!isDirect ? quizTelemetry.telemetry : undefined}
            activeUnit={quizTelemetry.activeUnit}
            activeReceipt={quizTelemetry.activeReceipt}
            recentEvents={quizTelemetry.recentEvents}
            remediationRound={remediation.nextCopyRoundNumber}
            diagnosisEntries={remediation.diagnosisEntries}
            onUpdateDiagnosis={remediation.updateDiagnosisEntry}
            onRemoveDiagnosis={remediation.removeDiagnosisEntry}
            previewSlot={previewWorkbenchElement}
            previewDeck={!isDirect && !isHistory ? {
              items: previewItems,
              states: remediation.previewSession.states,
              activeIndex: remediation.previewSession.activeIndex,
              collectingId: remediation.collectingId,
              importOpen: previewImportOpen,
              onImportOpenChange: setPreviewImportOpen,
              onSelectIndex: remediation.setPreviewActiveIndex,
              onUpdateState: remediation.updatePreviewState,
              onCollectItem: (item) => void remediation.collectItemToBank(item),
              onPreviewCurrentUnit: handlePreviewCurrentUnit,
              onReturnToAnchor: remediation.previewSession.returnAnchorQuestionId != null ? handleReturnToPreviewAnchor : undefined,
              onEnterMainExam: () => handleEnterMainExamFromPreview(
                remediation.previewSession.selectedUnitIds.length > 0
                  ? remediation.previewSession.selectedUnitIds
                  : [...new Set(previewItems.map((item) => item.remediationMeta.unitId))],
              ),
              previewCoverageByUnit: remediation.previewCoverageByUnit,
              interactionRef: previewInteractionRef,
              selectedUnitIds: remediation.previewSession.selectedUnitIds,
              returnToAnchor: remediation.previewSession.returnAnchorQuestionId != null,
              nextSectionTitle: nextPreviewUnit?.title ?? null,
              onPreviewNextSection: nextPreviewUnit ? handlePreviewNextSection : undefined,
              unitTitleById: (unitId: string) => quizTelemetry.telemetry.unitById.get(unitId)?.title ?? '',
            } : undefined}
            remediationSlot={remediationWorkbenchElement}
            ledgerRailSlot={!isDirect && !showConfig && mobileRailOpen ? renderLedgerRail(true) : null}
            onOpenLedgerRail={!isDirect ? () => setMobileRailOpen(true) : undefined}
            onCloseLedgerRail={() => setMobileRailOpen(false)}
            remediationDeck={!isDirect ? {
              rounds: remediation.rounds,
              currentRound: remediation.currentRound,
              activeRoundNumber: remediation.activeRoundNumber,
              activeIndex: remediation.activeIndex,
              collectingId: remediation.collectingId,
              importOpen: remediationImportOpen,
              onImportOpenChange: setRemediationImportOpen,
              onSelectTrack: remediation.setActiveTrack,
              onSelectRound: remediation.setActiveRoundNumber,
              onSelectIndex: remediation.setActiveIndex,
              onUpdateState: remediation.updateRemediationState,
              onCollectItem: (item) => void remediation.collectItemToBank(item),
              onStartNextRound: () => { remediation.prepareNextRound() },
              batchLocked: remediation.batchLocked,
              activeBatchSummary: remediation.activeBatchSummary,
              onResolveBatch: remediation.resolveActiveBatch,
              onOpenNextBatch: () => handleCopyAttackPack(),
              interactionRef: remediationInteractionRef,
            } : undefined}
            onCopyAttackPack={() => handleCopyAttackPack()}
            onOpenEndRound={!isDirect && !isHistory && props.onSettleAndStartNextRound ? () => setEndRoundOpen(true) : undefined}
            onOpenClearAi={() => setClearAiOpen(true)}
            pendingArchiveCount={pendingArchiveCount}
            onOpenHistory={!isDirect ? openHistory : undefined}
            historyLabel={isHistory ? '切换历史' : undefined}
            onFinish={
              !isDirect && props.onSettleAndStartNextRound
                ? () => setEndRoundOpen(true)
                : undefined
            }
            onSettleAndStartNextRound={
              !isDirect && props.onSettleAndStartNextRound
                ? () => void handleSettleAndStartNextRound()
                : undefined
            }
            onOpenPalaceRangeConfig={!isDirect ? props.onOpenPalaceRangeConfig : undefined}
            onSetUnitDisposition={!isDirect ? handleSetUnitDisposition : undefined}
            onJumpToUnit={!isDirect ? handleJumpToUnit : undefined}
            onPassUnit={!isDirect && !isHistory ? handlePassUnit : undefined}
            onUndoUnit={!isDirect && !isHistory ? handleUndoUnit : undefined}
            onSkipNoQuestionUnit={!isDirect && !isHistory && props.onExcludeCards ? handleSkipNoQuestionUnit : undefined}
          />
        ) : (
          <>
          <QuizFontScaleHint percent={fontScale.percent} visible={fontScale.hintVisible} />
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={showConfig ? 'default' : 'outline'}
                  aria-label="做题配置"
                  title="做题配置"
                  disabled={isHistory || (!setupDone && showConfig)}
                  onClick={() => setConfigOpen((value) => !value)}
                >
                  <Settings2 className="size-4" />
                  <span className="hidden min-[480px]:inline">配置</span>
                </Button>
                <Title className="text-base font-semibold">
                  {isHistory ? '历史题目' : presentation === 'page' ? '刷题流' : '做题'}
                </Title>
                {!isDirect && !showConfig ? (
                  <QuizStageFlowRail
                    activeTrack={remediation.activeTrack}
                    onSelectTrack={(track) => {
                      if (track === 'preview' && isBatchActive && remediation.previewSession.selectedUnitIds.length === 0) {
                        remediation.setPreviewSelectedUnits(batchView.validSelectedUnitIds)
                      }
                      remediation.setActiveTrack(track)
                      setMobileRailOpen(false)
                    }}
                    isHistory={isHistory}
                    previewAnswered={previewAnsweredCount}
                    previewTotal={previewItems.length}
                    mainAnswered={displayAnsweredCount}
                    mainTotal={displayQuestions.length}
                    weakCount={effectiveWeakUnits.length}
                    activeRemediationRound={remediation.activeRoundNumber}
                    remediationAnswered={remediationAnsweredCount}
                    remediationTotal={remediationItems.length}
                    hasRemediationRounds={remediation.rounds.length > 0}
                    disabled={editingQuestion}
                  />
                ) : null}
                {!isDirect && !showConfig && inlineAi.inFlightCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-ai-border bg-ai-surface px-2.5 py-0.5 text-xs font-medium text-ai-accent">
                    <LoaderCircle className="size-3 animate-spin" />
                    AI 后台生成中
                  </span>
                ) : null}
                {!isDirect && !showConfig ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className={railCollapsed ? 'gap-1.5' : 'gap-1.5 lg:hidden'}
                    aria-label="打开本轮面板"
                    onClick={() => {
                      if (railCollapsed) setRailCollapsed(false)
                      setMobileRailOpen(true)
                    }}
                  >
                    <PanelRightOpen className="size-3.5" />
                    <span className="font-mono text-xs tabular-nums">
                      本轮 {quizTelemetry.telemetry.roundSummary.syncedPassedUnits}/{quizTelemetry.telemetry.roundSummary.totalUnits}
                    </span>
                  </Button>
                ) : null}
              </div>
              <FreestyleScopeQuizHeaderActions
                copyPalaceId={activeCopyPalaceId}
                lookupPalaceId={activeLookupPalaceId}
                questions={activeHeaderQuestions}
                wrongQuestions={activeHeaderWrongQuestions}
                questionStates={activeHeaderQuestionStates}
                currentQuestion={activeHeaderQuestion}
                copyingOutline={copyingOutline}
                onCopyOutline={(palaceId) => void copyOutline(palaceId)}
                onOpenPalace={() => setPalaceLookupOpen(true)}
                actionsDisabled={editingQuestion || showConfig}
                onOpenClearProgress={isHistory ? noop : () => setClearProgressOpen(true)}
              />
            </div>
            {singleQuestionLabel || headerDetail ? (
              <Description className="text-xs leading-relaxed text-muted-foreground">
                {singleQuestionLabel ? (
                  <span className={current?.marked ? 'font-medium text-rose-700 dark:text-rose-300' : undefined}>
                    {singleQuestionLabel}
                    {current?.marked ? ' · 已标记' : ''}
                  </span>
                ) : null}
                {singleQuestionLabel && headerDetail ? ' · ' : null}
                {headerDetail}
              </Description>
            ) : null}
            <OverlayQuizScopeLeftNotice
              notice={isHistory ? history.warning : scopeNotice}
              onDismiss={() => setScopeNotice('')}
            />
          </DialogHeader>

          <div className="flex min-h-0 min-w-0 flex-1 gap-3 overflow-hidden">
          <div className={showConfig ? 'flex min-w-0 min-h-0 flex-1 flex-col' : 'qf-clay-panel relative flex min-w-0 min-h-0 flex-1 flex-col px-2 pt-2.5'}>
            {!showConfig && !loading && (activeShortcutCount > 0 || deskStones.stones.length > 0) ? (
              <div data-testid="desktop-flow-feedback" className="mb-1.5 flex shrink-0 items-center gap-3 px-2">
                <div className="min-w-0 flex-1">
                  <PwaQuizChargeBar
                    charge={deskCharge.charge}
                    burst={deskCharge.burst}
                    burstPhase={deskCharge.burstPhase}
                    size="roomy"
                  />
                </div>
                <WrongStoneTray stones={deskStones.stones} />
              </div>
            ) : null}
            <StoneShatterHero event={deskStones.heroShatter} />
            {quizTelemetry.palaceClearedNotice ? (
              <div
                data-testid="palace-cleared-banner"
                className="ma-stamp-pop mb-2 flex items-center justify-between gap-2 rounded-lg border border-success/40 bg-success-soft px-3 py-1.5 text-xs font-medium text-success-strong"
              >
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5" />
                  {quizTelemetry.palaceClearedNotice.summary}
                </span>
              </div>
            ) : null}
            {!showConfig && !isDirect && !isHistory && remediation.activeTrack === 'main' && isBatchComplete ? (
              <div
                data-testid="batch-complete-banner"
                className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/40 bg-success-soft px-3 py-1.5 text-xs font-medium text-success-strong"
              >
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span>
                    本批已刷完（{displayAnsweredCount}/{displayQuestions.length}）
                    {effectiveWeakUnits.length > 0 ? ` · 待补 ${effectiveWeakUnits.length}` : ''}
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  {effectiveWeakUnits.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => remediation.setActiveTrack('remediation')}
                    >
                      去补漏
                    </Button>
                  ) : null}
                  {nextUnfinishedBatch ? (
                    <Button
                      type="button"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => applyBatchSelection(nextUnfinishedBatch.unitIds)}
                    >
                      下一批：{nextUnfinishedBatch.label}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => applyBatchSelection([])}
                  >
                    全部题目
                  </Button>
                </div>
              </div>
            ) : null}
            {remediation.activeTrack === 'preview' && !showConfig && !isHistory ? (
              previewWorkbenchElement
            ) : remediation.activeTrack === 'remediation' && !showConfig ? (
              remediationWorkbenchElement
            ) : (
            <>
            {probeModeBarElement}
            {!showConfig && displayQuestions.length > 0 && current ? (
              <QuizQuestionIndexPager
                pinned
                count={displayQuestions.length}
                currentIndex={Math.max(0, displayIndex)}
                getItemState={(itemIndex) => {
                  const question = displayQuestions[itemIndex]
                  const itemState = questionStates[question?.id]
                  return {
                    done: Boolean(itemState?.resolved),
                    correct: itemState?.correct,
                    marked: Boolean(question?.marked),
                    wrong: itemState?.resolved === true && itemState.correct === false,
                  }
                }}
                onSelect={(nextIndex) => {
                  // Half-edited text must not be carried to another question.
                  if (editingQuestion) return
                  goToDisplayIndex(nextIndex)
                }}
              />
            ) : null}
            <div ref={answerScrollRef} className={QUIZ_ANSWERING_SCROLL_CLASS}>
            {showConfig ? (
              setupPanelElement
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                加载题目…
              </div>
            ) : loadError ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-4 text-sm text-destructive">
                <p>{loadError}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => (isDirect ? direct.reload() : void ensureSession())}
                >
                  再试一次
                </Button>
              </div>
            ) : inlineAi.activeEntry ? (
              inlineRemediationElement
            ) : isBatchActive && displayQuestions.length === 0 ? (
              <div
                data-testid="batch-empty-state"
                className="flex flex-col items-center justify-center gap-3 py-12 text-center text-sm text-muted-foreground"
              >
                <span>所选范围暂无题目</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => applyBatchSelection([])}
                >
                  全部题目
                </Button>
              </div>
            ) : !current ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-sm text-muted-foreground">
                <span>{isDirect ? '当前没有关联题目' : '当前做题范围内没有题目'}</span>
                {!isDirect ? (
                  <QuizEmptyStateActions
                    onOpenHistory={openHistory}
                    onOpenConfig={isHistory ? noop : () => setConfigOpen(true)}
                    onSettleAndStartNextRound={props.onSettleAndStartNextRound
                      ? () => setEndRoundOpen(true)
                      : undefined}
                    onOpenPalaceRangeConfig={props.onOpenPalaceRangeConfig}
                  />
                ) : null}
              </div>
            ) : (
              <>
                {inlineBlockingElement}
                {!isDirect && overlay?.limit_reached ? (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    已达本轮上限 {questions.length} 题（候选 {overlay.candidate_count}）。
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-1.5">
                  <QuizAttemptStatsBadge
                    correctCount={current.correct_count}
                    attemptCount={current.attempt_count}
                  />
                  <Badge variant="outline">{getQuestionTypeLabel(current.question_type)}</Badge>
                  {isReviewCondensedQuestion(current) ? (
                    <Badge
                      variant="outline"
                      className="border-ai-border/70 bg-ai-surface/70 text-ai-accent"
                    >
                      {isCondensedQuestionStale(current) ? '浓缩·已熟' : '浓缩体检'}
                    </Badge>
                  ) : null}
                  {isDirect ? (
                    directRoundId ? (
                      <QuizQuestionRoundRating
                        roundId={directRoundId}
                        questionId={current.id}
                        palaceId={current.palace_id ?? directPalaceId ?? null}
                        open={open}
                        onOpenSource={() => setPalaceLookupOpen(true)}
                      />
                    ) : null
                  ) : (
                    <QuizQuestionRoundRatingBadge
                      rating={currentRating}
                      pending={currentPending}
                      palaceId={current.palace_id ?? null}
                      onOpenSource={() => setRatingLookupOpen(true)}
                    />
                  )}
                  {current.marked ? (
                    <Badge className="border-rose-600 bg-rose-600 text-white">已标记</Badge>
                  ) : null}
                  {currentState.resolved ? (
                    <Badge variant={currentState.correct ? 'secondary' : 'destructive'}>
                      {currentState.correct ? '已答对' : '已作答'}
                    </Badge>
                  ) : null}
                  {canEditCurrent ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={editingQuestion ? 'default' : 'ghost'}
                      aria-label={editingQuestion ? '退出编辑本题' : '编辑本题'}
                      aria-pressed={editingQuestion}
                      title="编辑本题"
                      className={editingQuestion ? 'ml-auto' : 'ml-auto text-muted-foreground'}
                      onClick={editingQuestion ? closeQuestionEditor : questionEdit.openEditor}
                    >
                      <Pencil className="size-4" />
                      <span className="hidden sm:inline">
                        {editingQuestion ? '正在编辑' : '编辑'}
                      </span>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="删除本题"
                    title="移入回收站"
                    className={canEditCurrent ? 'text-muted-foreground hover:text-destructive' : 'ml-auto text-muted-foreground hover:text-destructive'}
                    disabled={isHistory}
                    onClick={openDeleteConfirm}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                {editingQuestion ? (
                  <QuizQuestionEditForm
                    key={current.id}
                    question={current}
                    saving={questionEdit.saving}
                    onSave={questionEdit.save}
                    onCancel={closeQuestionEditor}
                  />
                ) : (
                  <QuizAiCardFrame isAi={isAiRemediationQuestion(current)}>
                    <QuizAiMetaHeader question={current} />
                    <QuizQuestionAnswerSurface
                      question={current}
                      state={currentState}
                      fontScalePercent={fontScale.percent}
                      interactionRef={questionInteractionRef}
                      onStateChange={(updater) => updateLocalState(current.id, updater)}
                      onChoiceResolve={handleChoiceResolve}
                      onShortAnswerSubmit={() => {
                        orchestration.handleShortAnswerSubmit(current.id)
                        if (isDirect) questionSet?.onQuestionCompleted?.(current.id)
                      }}
                      getDurationMs={dwell.elapsedMs}
                      comboScopeKey={isDirect
                        ? `quiz-direct:${directPalaceId ?? 'unknown'}:${directNodeUid ?? 'all'}`
                        : `freestyle-overlay:${roundId}`}
                      mark={{
                        marked: Boolean(current.marked),
                        onToggle: (marked) => void handleToggleMark(marked),
                      }}
                    />
                    <QuizAiTrapNote question={current} answered={Boolean(currentState.resolved)} />
                    {!isDirect ? (
                      <QuizCausalReceiptStrip
                        event={quizTelemetry.activeReceipt}
                        onGoToRemediation={() => remediation.setActiveTrack('remediation')}
                      />
                    ) : null}
                    {probeRatingStripElement}
                  </QuizAiCardFrame>
                )}
              </>
            )}
            </div>
            </>
            )}
          </div>

          {!isDirect && !showConfig ? renderLedgerRail(false) : null}
          </div>

          {!showConfig && remediation.activeTrack === 'main' && displayQuestions.length > 0 && current ? (() => {
            const desktopFinish = resolveQuizFinishAction({
              count: displayQuestions.length,
              currentIndex: Math.max(0, displayIndex),
              bypass: isHistory,
              completeLabel: '完成',
              stateAt: (idx) => (displayQuestions[idx] ? questionStates[displayQuestions[idx].id] : undefined),
              onComplete: !isDirect && !isHistory && props.onSettleAndStartNextRound
                ? () => setEndRoundOpen(true)
                : () => onOpenChange(false),
              onJump: goToDisplayIndex,
              onNotify: (msg) => toast.info(msg),
            })
            return (
              <FreestyleScopeQuizFooter
                questionCount={displayQuestions.length}
                answeredCount={displayAnsweredCount}
                index={Math.max(0, displayIndex)}
                currentState={currentState}
                scopeLabel={isBatchActive && batchScopeLabel ? batchScopeLabel : currentScopeLabel}
                navigationLocked={editingQuestion}
                onPreviewCurrentUnit={!isDirect && !isHistory && quizTelemetry.telemetry.units.length > 0 ? handlePreviewCurrentUnit : undefined}
                goToIndex={goToDisplayIndex}
                onFinish={desktopFinish.onClick}
                finishLabel={desktopFinish.label}
              />
            )
          })() : null}
          </>
        )}
      </QuizWindowFrame>
      {!isDirect && props.onSyncRatings && props.ratingCards ? (
        <QuizUnitRatingDialog
          open={ratingSyncOpen}
          onOpenChange={setRatingSyncOpen}
          questions={questions}
          states={questionStates}
          cards={props.ratingCards}
          onSync={props.onSyncRatings}
          strict={autoUnitRating.strict}
          onStrictChange={autoUnitRating.setStrict}
          initialBindingData={autoUnitRating.bindingData}
          onSynced={autoUnitRating.markManualSynced}
          remediatedPassedUnitIds={remediation.remediatedPassedUnitIds}
        />
      ) : null}
      {!isDirect ? (
        <>
          <ClearAiQuestionsDialog
            open={clearAiOpen}
            onOpenChange={setClearAiOpen}
            palaceIds={!isHistory ? [...new Set(questions.map((q) => q.palace_id).filter((id): id is number => id != null))] : []}
            tempCount={remediation.tempQuestionCount}
            onClearTemp={remediation.clearTempRemediation}
            onClearedSaved={(deletedIds) => {
              if (deletedIds.length === 0) return
              const deletedSet = new Set(deletedIds)
              setRoundQuestions((prev) => prev.filter((q) => !deletedSet.has(q.id)))
            }}
          />
          {!isDirect ? palaceSkip.confirmDialog : null}
          <SettlementMeridian
            palace={quizTelemetry.settlementPalace}
            open={quizTelemetry.settlementPalace !== null}
            onOpenChange={(next) => {
              if (!next) quizTelemetry.dismissSettlement()
            }}
          />
          {!isHistory && props.onSettleAndStartNextRound ? (
            <QuizRoundPassDialog
              open={endRoundOpen}
              onOpenChange={setEndRoundOpen}
              telemetry={quizTelemetry.telemetry}
              onSyncRatings={props.onSyncRatings}
              onSynced={autoUnitRating.markManualSynced}
              onSettleAndStartNextRound={() => handleSettleAndStartNextRound()}
              onOpenPalaceRangeConfig={
                props.onOpenPalaceRangeConfig
                  ? () => {
                      setEndRoundOpen(false)
                      props.onOpenPalaceRangeConfig?.()
                    }
                  : undefined
              }
            />
          ) : null}
          {!isHistory && passPalaceTarget ? (
            <ConfirmDialog
              open
              onOpenChange={(next) => { if (!next && !passPalaceBusy) setPassPalaceTarget(null) }}
              title={`将「${passPalaceTarget.title}」全标掌握？`}
              description={`将本宫未通过的 ${passPalaceTarget.units.filter((u) => !(u.syncState === 'synced' && (u.syncedRating === 3 || u.syncedRating === 4))).length} 个单元按「记得」写入宫殿复习排期。`}
              confirmText={passPalaceBusy ? '写入中…' : '确认写入「记得」'}
              onConfirm={() => void handleConfirmPassPalace()}
            />
          ) : null}
        </>
      ) : null}
      {trashConfirmDialog}
      <QuizProgressClearDialog
        open={clearProgressOpen}
        onOpenChange={setClearProgressOpen}
        defaultPalaceId={activeLookupPalaceId}
        onConfirm={handleClearChoice}
      />
      <PalaceMemoryLookupDialog
        key={palaceLookupOpen ? `view-lookup-${remediation.activeTrack}-${activeHeaderQuestion?.id ?? 'none'}-${activeLookupPalaceId ?? 'none'}` : 'view-lookup-closed'}
        open={palaceLookupOpen}
        onOpenChange={setPalaceLookupOpen}
        currentPalaceId={activeLookupPalaceId}
        followCurrentPalace
        focusNodeUid={activeLookupFocusNodeUids[0] ?? null}
        focusNodeUids={activeLookupFocusNodeUids}
        focusAncestorNodeUid={isDirect ? directNodeUid : undefined}
        focusPending={activeLookupFocusPending}
      />
      {!isDirect ? (
        <PalaceMemoryLookupDialog
          key={ratingLookupOpen ? `rating-lookup-${activeLookupPalaceId ?? 'none'}` : 'rating-lookup-closed'}
          open={ratingLookupOpen}
          onOpenChange={setRatingLookupOpen}
          currentPalaceId={activeLookupPalaceId}
          followCurrentPalace
          ratingMode
        />
      ) : null}
          <AttackPackConfigDialog
            title={automaticPromptConfig ? '出题参数' : undefined}
            confirmLabel={automaticPromptConfig ? '保存出题参数' : undefined}
            open={attackPackDialog.open}
            onOpenChange={(next) => setAttackPackDialog((prev) => ({ ...prev, open: next }))}
            originalTotalCount={remediation.attackBatch?.questionIds.length}
            remainingCount={remediation.attackBatch ? remediation.attackBatch.questionIds.length - remediation.attackBatch.exportedIds.length : undefined}
            batchLocked={remediation.batchLocked}
            onReselectBatch={remediation.canReselectAttackBatch ? remediation.reselectAttackBatch : undefined}
            questionCount={resolveAttackPackSelection(attackPackDialog.unitIds).selectedQuestions.length}
            unitCount={resolveAttackPackSelection(attackPackDialog.unitIds).effectiveUnits.length}
            roundNumber={attackPackDialog.roundNum ?? remediation.nextCopyRoundNumber}
            unitDiagnoses={resolveAttackPackSelection(attackPackDialog.unitIds).effectiveUnits.map((u) => ({
              unitId: u.unitId,
              unitTitle: u.title,
              palaceId: u.palaceId,
              rating: u.effectiveRating === 2 ? 2 : 1,
              wrongCount: u.mainWrong,
              questionIds: u.wrongQuestionIds,
            }))}
            priorRoundWrongs={remediation.priorRoundWrongs}
            diagnosisEntries={remediation.diagnosisEntries}
            initialStrategy={remediation.promptStrategy}
            copying={exportingRemediation != null}
            onConfirmCopy={executeCopyAttackPack}
          />
          <PalaceSupplementQuestionsDialog
            open={supplementOpen}
            onOpenChange={setSupplementOpen}
            palaces={quizTelemetry.telemetry.palaces}
            initialPalaceId={supplementPalaceId}
            cards={ratingCards}
            bindingData={bindingData}
            resolveAiConfig={resolveConfirmedAi}
            aiModelLabel={savedQuizAi.config?.label ?? null}
            onOpenAiSettings={openQuizAiSettings}
            onImported={handleSupplementImported}
          />
          {!isDirect && !isHistory ? (
            <CondensedReviewPackDialog
              open={condensedPackOpen}
              onOpenChange={setCondensedPackOpen}
              palaces={quizTelemetry.telemetry.palaces}
              unitPlans={probeReview.probePlan.unitPlans}
              staleUnitIds={probeReview.probePlan.staleUnitIds}
              cards={ratingCards}
              bindingData={bindingData}
              questions={questions}
              diagnosisEntries={remediation.diagnosisEntries}
              resolveAiConfig={resolveConfirmedAi}
              onOpenAiSettings={openQuizAiSettings}
              onImported={handleCondensedImported}
            />
          ) : null}
    </AttackPackSessionContext.Provider>
  )
}
