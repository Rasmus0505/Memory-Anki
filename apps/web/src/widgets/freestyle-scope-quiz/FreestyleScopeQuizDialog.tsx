import { AttackPackSessionContext } from '@/widgets/quiz-wrong-export/AttackPackSessionContext'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, History, LoaderCircle, Pencil, Settings2, Sparkles, Trash2, Zap } from 'lucide-react'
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
import { useIsPwaQuizFlow } from './pwa-feed/useIsPwaQuizFlow'
import { useQuestionLookupFocus } from '@/widgets/palace-memory-lookup'
import { useAiRunConfigDialog } from '@/modules/settings/public'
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
import { useAutomaticRemediation } from './remediation/useAutomaticRemediation'
import { readAttackPackConfig, saveAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import type { AiRuntimeOptions } from '@/shared/api/contracts'
import type { AttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import { ClearAiQuestionsDialog } from './remediation/ClearAiQuestionsDialog'
import { QuizAiCardFrame, QuizAiMetaHeader, QuizAiTrapNote } from './remediation/QuizAiCardChrome'
import { QuizCausalReceiptStrip } from './remediation/QuizCausalReceiptStrip'
import { QuizHistoryArchiveDialog } from './remediation/QuizHistoryArchiveDialog'
import { useQuizHistorySnapshot } from './remediation/QuizHistoryRoundView'
import type { QuizRoundArchiveRecord } from './remediation/quizRoundArchiveStore'
import { QuizPalaceLedgerRail } from './remediation/QuizPalaceLedgerRail'
import { QuizSettlementReceiptDialog } from './remediation/QuizSettlementReceiptDialog'
import { RemediationWorkbench } from './remediation/RemediationWorkbench'
import { archiveSettledRound, countPendingArchiveWrongs } from './remediation/quizRoundArchiveStore'
import { useFreestyleQuizTelemetry } from './remediation/useFreestyleQuizTelemetry'
import { useRemediationSession } from './remediation/useRemediationSession'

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
  const [receiptOpen, setReceiptOpen] = useState(false)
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
  const { promptForAiOptions, aiRunConfigDialog } = useAiRunConfigDialog()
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
  // Only this round's 随心 pool changes: the palace's questions leave 做题, the
  // review units and their ratings stay exactly as scheduled.
  const skipPalaceQuestions = questions.filter((item) => item.palace_id === questionPalaceId)
  const skipPalaceTitle = current?.palace_id != null
    ? scopePalaces?.palaces.find((row) => row.palace_id === current.palace_id)?.title ?? ''
    : ''
  // Only this round's 随心 pool changes; see useFreestylePalaceSkip.
  const palaceSkip = useFreestylePalaceSkip({
    roundId: isHistory ? '' : roundId,
    planVersionRef,
    palaceId: questionPalaceId,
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

  // Remediation session + live 5-state telemetry
  const remediationBindingRef = useRef<ReturnType<typeof useQuizAutoUnitRating>['bindingData']>(null)
  const remediation = useRemediationSession({
    roundId: isDirect ? `direct:${questions.map((q) => q.id).sort((a, b) => a - b).join(',')}` : remediationRoundId,
    cards: ratingCards,
    bindingData: isHistory ? snapshot?.bindingData ?? null : remediationBindingRef.current,
    mainQuestions: questions,
    fallbackPalaceId: isDirect ? directPalaceId : questionPalaceId ?? lookupPalaceId,
  })

  const autoUnitRating = useQuizAutoUnitRating({
    enabled: !isDirect && !isHistory && activeOpen,
    roundId,
    questions,
    states: questionStates,
    cards: ratingCards,
    onSync: props.onSyncRatings,
    remediatedPassedUnitIds: remediation.remediatedPassedUnitIds,
    loadBindingsAlways: !isHistory && ratingCards.length > 0,
  })
  const bindingData = isHistory ? snapshot?.bindingData ?? null : autoUnitRating.bindingData
  remediationBindingRef.current = bindingData

  const remediationActiveUnitId = remediation.activeTrack === 'remediation'
    ? remediation.currentRound?.items[remediation.activeIndex]?.remediationMeta.unitId ?? null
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
    activeUnitIdOverride: remediationActiveUnitId,
    unitDispositions: remediation.unitDispositions,
  })

  const automaticRemediation = useAutomaticRemediation(remediationRoundId)
  const [automaticAiOptions, setAutomaticAiOptions] = useState<AiRuntimeOptions | null>(null)
  const [automaticEffort, setAutomaticEffort] = useState<'default' | 'low' | 'medium' | 'high'>('default')
  const [automaticPromptConfig, setAutomaticPromptConfig] = useState(false)
  const configureAutomatic = async () => {
    const options = await promptForAiOptions({ scenarioKey: 'quiz_remediation', entrypointKey: 'freestyle-automatic-remediation', title: '自动补漏模型与思考' })
    if (options) setAutomaticAiOptions(options)
    return options
  }
  const { exporting: exportingRemediation, exportWrongQuestions } = useExportWrongQuestions()
  const resolveAttackPackSelection = useCallback(
    (selectedUnitIds?: string[]) => {
      const targetUnits =
        selectedUnitIds && selectedUnitIds.length > 0
          ? quizTelemetry.telemetry.weakUnits.filter((u) => selectedUnitIds.includes(u.unitId))
          : quizTelemetry.telemetry.weakUnits.filter((u) => u.disposition !== 'deferred_later')
      const effectiveUnits =
        targetUnits.length > 0 ? targetUnits : quizTelemetry.telemetry.weakUnits
      const targetQIds = new Set(effectiveUnits.flatMap((u) => u.wrongQuestionIds))
      const selectedQuestions =
        targetQIds.size > 0
          ? questions.filter((q) => targetQIds.has(q.id))
          : wrongQuestions
      return { effectiveUnits, selectedQuestions }
    },
    [questions, quizTelemetry.telemetry.weakUnits, wrongQuestions],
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
          priorRoundWrongs: remediation.priorRoundWrongs,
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
      const nextState = updater(currentStates[questionId] ?? {})
      const next = { ...currentStates, [questionId]: nextState }
      setQuestionStates(next)
      if (!isHistory) writeQuizSessionState(questionId, nextState)
      if (!roundIdRef.current) {
        roundQuestionStatesRef.current = next
      } else {
        persistProgress(index, next)
      }
    },
    [index, isHistory, persistProgress, setQuestionStates],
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

  const goToRoundIndex = useCallback((nextIndex: number) => {
    setIndex(nextIndex)
    persistProgress(nextIndex, questionStates)
  }, [persistProgress, questionStates, setIndex])
  const goToIndex = isDirect ? direct.goToIndex : goToRoundIndex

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
    promptForAiOptions,
    shortAnswerEntrypointKey: isDirect
      ? 'quiz.direct-question-set.short-answer'
      : 'freestyle.scope-quiz.short-answer',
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
    },
    [current, isHistory, orchestration, updateLocalState],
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
  const [remediationImportOpen, setRemediationImportOpen] = useState(false)
  const isRemediationTrack = !isDirect && remediation.activeTrack === 'remediation'
  const remediationItems = remediation.currentRound?.items ?? []
  const remediationCurrentItem = remediationItems[remediation.activeIndex] ?? remediationItems[0] ?? null
  const remediationCurrentState = remediationCurrentItem
    ? (remediation.currentRound?.states[remediationCurrentItem.id] ?? {})
    : {}
  const activeShortcutQuestion = isRemediationTrack ? remediationCurrentItem : current
  const activeShortcutState = isRemediationTrack ? remediationCurrentState : currentState
  const activeShortcutCount = isRemediationTrack ? remediationItems.length : questions.length
  const activeShortcutIndex = isRemediationTrack ? remediation.activeIndex : index
  const anySubDialogOpen =
    ratingSyncOpen
    || clearAiOpen
    || receiptOpen
    || props.historyPickerOpen
    || attackPackDialog.open
    || palaceLookupOpen
    || ratingLookupOpen
    || clearProgressOpen

  useEffect(() => {
    setKeyboardOptionIndex(0)
  }, [activeShortcutQuestion?.id])

  const showConfig = isHistory ? false : isDirect ? configOpen : !setupDone || configOpen

  useQuizAnsweringShortcuts({
    // The open editor or sub-dialog owns the keyboard; route arrows and digit/letter
    // shortcuts to whichever track (main vs remediation) is currently visible.
    enabled:
      open
      && !props.suspended
      && !showConfig
      && !editingQuestion
      && !anySubDialogOpen
      && activeShortcutQuestion != null
      && !(isRemediationTrack && remediationImportOpen),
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
    interactionRootRef: isRemediationTrack ? remediationInteractionRef : questionInteractionRef,
    onPreviousQuestion: () => {
      if (isRemediationTrack) {
        remediation.setActiveIndex(Math.max(0, remediation.activeIndex - 1))
        return
      }
      goToIndex(Math.max(0, index - 1))
    },
    onNextQuestion: () => {
      if (isRemediationTrack) {
        remediation.setActiveIndex(Math.min(Math.max(remediationItems.length - 1, 0), remediation.activeIndex + 1))
        return
      }
      const nextIndex = Math.min(Math.max(questions.length - 1, 0), index + 1)
      goToIndex(nextIndex)
    },
    // Visible option buttons own selection and feedback.
    onSelectOption: noop,
    onToggleMark: () => {
      if (isRemediationTrack || !current) return
      void handleToggleMark(!current.marked)
    },
    onDeleteQuestion: isHistory || isRemediationTrack ? noop : openDeleteConfirm,
    onResetAnswer: () => {
      if (isRemediationTrack) {
        if (!remediationCurrentItem) return
        remediation.updateRemediationState(remediationCurrentItem.id, () => ({}))
        setKeyboardOptionIndex(0)
        return
      }
      if (!current) return
      orchestration.invalidateQuestion(current.id)
      resetLocalAnswer(current.id)
      dwell.restart(current.id)
      setKeyboardOptionIndex(0)
    },
  })

  // The palace of the current question, by name from the backend scope report.
  // A bare `宫殿 27` is unreadable during a session and disagrees with the name
  // shown on the card and in the scope list, so an unknown name shows nothing
  // rather than an id.
  const currentPalaceTitle = (() => {
    const palaceId = current?.palace_id
    if (palaceId == null) return ''
    const row = scopePalaces?.palaces.find((item) => item.palace_id === palaceId)
    return row?.title || ''
  })()
  const scopeSummary = overlayScopeSummary(scopePalaces)
  const headerDetail = showConfig
    ? isDirect ? '' : scopeSummary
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
  const singleQuestionLabel = !showConfig && !loading && questions.length === 1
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
    remediation.clearTempRemediation()
    setReceiptOpen(false)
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
      onClose={() => setConfigOpen(false)}
      onConfirm={(choice) => {
        onConfirmSetup(choice)
        setConfigOpen(false)
      }}
    />
  )

  const remediationWorkbenchElement = (
    <RemediationWorkbench
      automatic={automaticRemediation.status}
      automaticModel={automaticAiOptions?.model}
      automaticProtocol={automaticAiOptions?.protocol}
      automaticEffort={automaticEffort}
      onSelectEffort={setAutomaticEffort}
      onConfigureAutomatic={() => { void configureAutomatic() }}
      onConfigurePrompt={(unitIds, roundNum) => { setAutomaticPromptConfig(true); setAttackPackDialog({ open: true, unitIds, roundNum }) }}
      onResetAutomatic={automaticRemediation.reset}
      onGenerate={(unitIds, roundNum) => { void (async () => {
        const options = automaticAiOptions ?? await configureAutomatic()
        if (!options) return
        const { effectiveUnits, selectedQuestions } = resolveAttackPackSelection(unitIds)
        const config = readAttackPackConfig()
        const batch = remediation.prepareAttackBatch(selectedQuestions, config)
        if (!batch) return
        const batchQuestions = batch.questions
        await automaticRemediation.generate(async () => {
          const palaceIds = [...new Set(batchQuestions.map((question) => question.palace_id ?? lookupPalaceId).filter((id): id is number => id != null))]
          return Promise.all(palaceIds.map(async (palaceId) => {
            const units = effectiveUnits.filter((unit) => unit.palaceId === palaceId)
            const selected = batchQuestions.filter((q) => (q.palace_id ?? lookupPalaceId) === palaceId)
            const ids = new Set(selected.map((q) => q.id))
            return { palaceId, sourceQuestionIds: [...ids], prompt: await buildAttackPackText(selected, { ...questionStates, ...remediation.allStates }, palaceId, {
              strategy: config.strategy, roundNumber: roundNum, packConfig: config,
              unitDiagnoses: units.map((unit) => ({ unitId: unit.unitId, unitTitle: unit.title, palaceId, rating: unit.effectiveRating === 2 ? 2 : 1, wrongCount: unit.mainWrong, questionIds: unit.wrongQuestionIds })),
              priorRoundWrongs: remediation.priorRoundWrongs.filter((entry) => entry.derivedFromQuestionId != null ? ids.has(entry.derivedFromQuestionId) : units.some((unit) => unit.title === entry.unitTitle)).slice(-20),
            }) }
          }))
        }, options, (text) => remediation.parseDraftText(text, roundNum, bindingData), automaticEffort === 'default' ? undefined : automaticEffort, batch.commit)
      })() }}
      telemetry={quizTelemetry.telemetry}
      rounds={remediation.rounds}
      currentRound={remediation.currentRound}
      activeRoundNumber={remediation.activeRoundNumber}
      activeIndex={remediation.activeIndex}
      promptStrategy={remediation.promptStrategy}
      nextCopyRoundNumber={remediation.nextCopyRoundNumber}
      priorRoundWrongs={remediation.priorRoundWrongs}
      exporting={exportingRemediation != null}
      collectingId={remediation.collectingId}
      latestReceipt={quizTelemetry.activeReceipt}
      fontScalePercent={fontScale.percent}
      comboScopeKey={currentComboScopeKey}
      onSelectStrategy={remediation.setPromptStrategy}
      onCopyAttackPack={(unitIds, roundNum) => handleCopyAttackPack(unitIds, roundNum)}
      onParseDraft={(rawText, roundNum) => remediation.parseDraftText(rawText, roundNum, bindingData)}
      onImportItems={remediation.importParsedItems}
      onSelectRound={remediation.setActiveRoundNumber}
      onSelectIndex={remediation.setActiveIndex}
      onUpdateState={remediation.updateRemediationState}
      onCollectItem={(item) => void remediation.collectItemToBank(item)}
      onStartNextRound={() => { remediation.prepareNextRound() }}
      onBackToMain={() => remediation.setActiveTrack('main')}
      batchLocked={remediation.batchLocked}
      activeBatchSummary={remediation.activeBatchSummary}
      onResolveBatch={remediation.resolveActiveBatch}
      onOpenNextBatch={() => handleCopyAttackPack()}
      interactionRef={remediationInteractionRef}
      onImportOpenChange={setRemediationImportOpen}
    />
  )

  return (
    <AttackPackSessionContext.Provider value={() => handleCopyAttackPack()}>
      <QuizWindowFrame open={open && !props.suspended} onOpenChange={onOpenChange} presentation={presentation} immersivePwa={isPwaQuiz} className={QUIZ_ANSWERING_DIALOG_CLASS} ref={fontScale.contentRef}>
        {isPwaQuiz ? (
          <PwaFreestyleQuizDeck
            presentation={presentation}
            isDirect={isDirect}
            historyMode={isHistory}
            showConfig={showConfig}
            setupDone={setupDone}
            loading={loading}
            loadError={loadError}
            questions={questions}
            questionStates={questionStates}
            wrongQuestions={wrongQuestions}
            index={index}
            answeredCount={answeredCount}
            current={current}
            currentState={currentState}
            currentPalaceTitle={currentPalaceTitle}
            scopeLabel={currentScopeLabel}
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
            lookupPalaceId={lookupPalaceId}
            copyPalaceId={isDirect ? directPalaceId : questionPalaceId ?? lookupPalaceId}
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
            palaceSkipDialogSlot={!isDirect ? palaceSkip.confirmDialog : null}
            onClose={() => onOpenChange(false)}
            onToggleConfig={isHistory ? noop : () => setConfigOpen((value) => !value)}
            onReload={() => (isDirect ? direct.reload() : void ensureSession())}
            onGoToIndex={goToIndex}
            onSaveEdit={questionEdit.save}
            onCancelEdit={closeQuestionEditor}
            onToggleEdit={editingQuestion ? closeQuestionEditor : questionEdit.openEditor}
            onStateChange={(updater) => {
              if (!current) return
              updateLocalState(current.id, updater)
            }}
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
            onOpenPalaceSkip={isHistory ? noop : palaceSkip.openSkipConfirm}
            onOpenClearProgress={isHistory ? noop : () => setClearProgressOpen(true)}
            onOpenDeleteConfirm={isHistory ? noop : openDeleteConfirm}
            activeTrack={remediation.activeTrack}
            onToggleTrack={!isDirect ? () => remediation.setActiveTrack((t) => (t === 'main' ? 'remediation' : 'main')) : undefined}
            telemetry={!isDirect ? quizTelemetry.telemetry : undefined}
            activeUnit={quizTelemetry.activeUnit}
            activeReceipt={quizTelemetry.activeReceipt}
            recentEvents={quizTelemetry.recentEvents}
            remediationRound={remediation.nextCopyRoundNumber}
            remediationSlot={remediationWorkbenchElement}
            onCopyAttackPack={() => handleCopyAttackPack()}
            onOpenReceipt={() => setReceiptOpen(true)}
            onOpenClearAi={() => setClearAiOpen(true)}
            pendingArchiveCount={pendingArchiveCount}
            onOpenHistory={!isDirect ? openHistory : undefined}
            historyLabel={isHistory ? '切换历史' : undefined}
            onFinish={
              !isDirect && props.onSettleAndStartNextRound
                ? () => setReceiptOpen(true)
                : undefined
            }
            onSettleAndStartNextRound={
              !isDirect && props.onSettleAndStartNextRound
                ? () => void handleSettleAndStartNextRound()
                : undefined
            }
            onOpenPalaceRangeConfig={!isDirect ? props.onOpenPalaceRangeConfig : undefined}
            onSetUnitDisposition={!isDirect ? handleSetUnitDisposition : undefined}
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
                {/* Phone: the title is redundant with the sheet and costs a header slot. */}
                <Title className="text-base font-semibold">{isHistory ? '历史题目' : presentation === 'page' ? '随心做题' : '做题'}</Title>
                {isHistory ? <>
                  <Button size="sm" variant={remediation.activeTrack === 'main' ? 'default' : 'outline'} aria-pressed={remediation.activeTrack === 'main'} onClick={() => remediation.setActiveTrack('main')}>历史题目</Button>
                  <Button size="sm" variant={remediation.activeTrack === 'remediation' ? 'default' : 'outline'} aria-pressed={remediation.activeTrack === 'remediation'} onClick={() => remediation.setActiveTrack('remediation')}>AI攻坚</Button>
                </> : null}
                {!isHistory && (wrongQuestions.length > 0 || quizTelemetry.telemetry.weakUnits.length > 0 || remediation.tempQuestionCount > 0 || remediation.activeTrack === 'remediation') ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={remediation.activeTrack === 'remediation' ? 'default' : 'outline'}
                    data-testid="desktop-remediation-toggle"
                    disabled={editingQuestion || showConfig}
                    onClick={() => remediation.setActiveTrack((t) => (t === 'main' ? 'remediation' : 'main'))}
                  >
                    <Sparkles className="size-3.5" />
                    <span>
                      {remediation.activeTrack === 'remediation'
                        ? '返回主线'
                        : `补漏 · ${quizTelemetry.telemetry.weakUnits.length}`}
                    </span>
                  </Button>
                ) : null}
                {!isDirect ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={editingQuestion || showConfig}
                    onClick={openHistory}
                  >
                    <History className="size-3.5" />
                    <span>{isHistory ? '切换历史' : pendingArchiveCount > 0 ? `历史 · ${pendingArchiveCount}` : '历史'}</span>
                  </Button>
                ) : null}
                {!isDirect && props.onSyncRatings ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant={autoUnitRating.autoSync ? 'default' : 'outline'}
                      aria-label="自动评分"
                      aria-pressed={autoUnitRating.autoSync}
                      disabled={editingQuestion || showConfig}
                      onClick={() => autoUnitRating.setAutoSync(!autoUnitRating.autoSync)}
                    >
                      {autoUnitRating.autoSyncing ? <LoaderCircle className="size-4 animate-spin" /> : <Zap className="size-4" />}
                      <span>自动评分</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={editingQuestion || showConfig || !questions.some((question) => questionStates[question.id]?.resolved)}
                      onClick={() => setRatingSyncOpen(true)}
                    >
                      同步评分到单元
                    </Button>
                  </>
                ) : null}
              </div>
              <FreestyleScopeQuizHeaderActions
                  copyPalaceId={isDirect ? directPalaceId : questionPalaceId ?? lookupPalaceId}
                  lookupPalaceId={lookupPalaceId}
                  questions={questions}
                  wrongQuestions={wrongQuestions}
                  questionStates={questionStates}
                  currentQuestion={current}
                  copyingOutline={copyingOutline}
                  onCopyOutline={(palaceId) => void copyOutline(palaceId)}
                  onOpenPalace={() => setPalaceLookupOpen(true)}
                  actionsDisabled={editingQuestion || showConfig}
                  onOpenClearProgress={isHistory ? noop : () => setClearProgressOpen(true)}
                  roundActionsAvailable={!isDirect && !isHistory}
                  prioritizeWrong={prioritizeWrong}
                  onPrioritizeWrongChange={handlePrioritizeWrongChange}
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
          <div className="flex min-w-0 min-h-0 flex-1 flex-col">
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
            {remediation.activeTrack === 'remediation' && !showConfig ? (
              remediationWorkbenchElement
            ) : (
            <>
            {!showConfig && current ? (
              <QuizQuestionIndexPager
                pinned
                count={questions.length}
                currentIndex={index}
                getItemState={(itemIndex) => {
                  const question = questions[itemIndex]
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
                  goToIndex(nextIndex)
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
            ) : !current ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-sm text-muted-foreground">
                <span>{isDirect ? '当前没有关联题目' : '当前做题范围内没有题目'}</span>
                {!isDirect ? (
                  <QuizEmptyStateActions
                    onOpenHistory={openHistory}
                    onOpenConfig={isHistory ? noop : () => setConfigOpen(true)}
                    onSettleAndStartNextRound={props.onSettleAndStartNextRound
                      ? () => void handleSettleAndStartNextRound()
                      : undefined}
                    onOpenPalaceRangeConfig={props.onOpenPalaceRangeConfig}
                  />
                ) : null}
              </div>
            ) : (
              <>
                {!isDirect && overlay?.limit_reached ? (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    已达本轮上限 {questions.length} 题（候选 {overlay.candidate_count}）。
                  </p>
                ) : null}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <QuizAttemptStatsBadge
                      correctCount={current.correct_count}
                      attemptCount={current.attempt_count}
                    />
                    <Badge variant="outline">{getQuestionTypeLabel(current.question_type)}</Badge>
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
                        title="就在这个弹窗里改题干、选项、答案和解析，不跳转页面"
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
                      aria-label="移除本宫殿本轮题目"
                      title={isDirect ? '仅随心轮次可用' : '只从本轮随心做题移除这座宫殿的题，不影响复习评分'}
                      disabled={isHistory || isDirect || editingQuestion}
                      className={canEditCurrent ? 'text-muted-foreground' : 'ml-auto text-muted-foreground'}
                      onClick={palaceSkip.openSkipConfirm}
                    >
                      移除本宫殿
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="删除本题"
                      title="移入回收站"
                      className="text-muted-foreground hover:text-destructive"
                      disabled={isHistory}
                      onClick={openDeleteConfirm}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                    {!isDirect ? palaceSkip.confirmDialog : null}
                  </div>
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
                  </QuizAiCardFrame>
                )}
              </>
            )}
            </div>
            </>
            )}
          </div>

          {!isDirect && !showConfig ? (
            <QuizPalaceLedgerRail
              telemetry={quizTelemetry.telemetry}
              activeUnitId={quizTelemetry.activeUnit?.unitId}
              flashedUnitIds={quizTelemetry.flashedUnitIds}
              recentEvents={quizTelemetry.recentEvents}
              remediationRound={remediation.nextCopyRoundNumber}
              hasTempAi={remediation.tempQuestionCount > 0}
              onCopyAttackPack={() => handleCopyAttackPack()}
              onOpenRemediation={() => remediation.setActiveTrack('remediation')}
              onOpenReceipt={() => setReceiptOpen(true)}
              onOpenClearAi={() => setClearAiOpen(true)}
              pendingArchiveCount={pendingArchiveCount}
              onOpenHistory={openHistory}
              historyLabel={isHistory ? '切换历史' : undefined}
              onSetUnitDisposition={handleSetUnitDisposition}
            />
          ) : null}
          </div>

          {!showConfig && remediation.activeTrack === 'main' && current ? (
            <FreestyleScopeQuizFooter
              questionCount={questions.length}
              answeredCount={answeredCount}
              index={index}
              currentState={currentState}
              scopeLabel={currentScopeLabel}
              navigationLocked={editingQuestion}
              goToIndex={goToIndex}
              onFinish={
                !isDirect && props.onSettleAndStartNextRound
                  ? () => setReceiptOpen(true)
                  : () => onOpenChange(false)
              }
            />
          ) : null}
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
          <QuizSettlementReceiptDialog
            open={receiptOpen}
            onOpenChange={setReceiptOpen}
            telemetry={quizTelemetry.telemetry}
            onCopyNextRound={() => handleCopyAttackPack()}
            onGoToRemediation={() => remediation.setActiveTrack('remediation')}
            onSettleAndStartNextRound={
              props.onSettleAndStartNextRound
                ? () => void handleSettleAndStartNextRound()
                : undefined
            }
            onOpenPalaceRangeConfig={
              props.onOpenPalaceRangeConfig
                ? () => {
                    setReceiptOpen(false)
                    props.onOpenPalaceRangeConfig?.()
                  }
                : undefined
            }
          />
        </>
      ) : null}
      {trashConfirmDialog}
      <QuizProgressClearDialog
        open={clearProgressOpen}
        onOpenChange={setClearProgressOpen}
        defaultPalaceId={lookupPalaceId}
        onConfirm={handleClearChoice}
      />
      <PalaceMemoryLookupDialog
        key={palaceLookupOpen ? `view-lookup-${current?.id ?? 'none'}` : 'view-lookup-closed'}
        open={palaceLookupOpen}
        onOpenChange={setPalaceLookupOpen}
        currentPalaceId={lookupPalaceId}
        followCurrentPalace
        focusNodeUid={effectiveLookupFocusNodeUids[0] ?? null}
        focusNodeUids={effectiveLookupFocusNodeUids}
        focusAncestorNodeUid={isDirect ? directNodeUid : undefined}
        focusPending={lookupFocusPending}
      />
      {!isDirect ? (
        <PalaceMemoryLookupDialog
          key={ratingLookupOpen ? 'rating-lookup' : 'rating-lookup-closed'}
          open={ratingLookupOpen}
          onOpenChange={setRatingLookupOpen}
          currentPalaceId={lookupPalaceId}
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
            initialStrategy={remediation.promptStrategy}
            copying={exportingRemediation != null}
            onConfirmCopy={executeCopyAttackPack}
          />
      {aiRunConfigDialog}
    </AttackPackSessionContext.Provider>
  )
}
