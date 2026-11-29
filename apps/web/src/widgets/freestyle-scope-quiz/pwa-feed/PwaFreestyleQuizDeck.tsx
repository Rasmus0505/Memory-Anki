import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  MoreHorizontal,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { getQuestionTypeLabel } from '@/modules/quiz/ui/palace-quiz/model/palaceQuizPage'
import { PwaQuizChargeBar } from './PwaQuizChargeBar'
import { QuizEmptyStateActions } from '../QuizEmptyStateActions'
import {
  advanceChargeState,
  readStoredChargeState,
  writeStoredChargeState,
  type PwaQuizBurstEvent,
  type PwaQuizChargeState,
} from './pwaQuizChargeModel'
import { playPwaChargeBurst, playPwaSwipeTick } from './pwaQuizJellyAudio'
import { PwaPalaceStatusSheet } from './PwaPalaceStatusSheet'
import { PwaQuizJumpSheet, PwaQuizMoreSheet } from './PwaQuizSheets'
import { PwaQuizSwipeStage, resolvePwaQuestionAccent } from './PwaQuizSwipeStage'
import { PwaUnitPulseBar } from './PwaUnitPulseBar'
import type {
  CausalEvent,
  LiveQuizTelemetry,
  UnitLiveSnapshot,
  UnitRemediationDisposition,
} from '../remediation/unitStatusModel'

function compactPreviewText(question: PalaceQuizQuestion): string {
  const plain = (question.stem || '')
    .replace(/[#*_`>[\]()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return plain || '下一题'
}

export function PwaFreestyleQuizDeck({
  presentation,
  historyMode = false,
  historyLabel,
  isDirect,
  showConfig,
  setupDone,
  loading,
  loadError,
  questions,
  questionStates,
  wrongQuestions,
  index,
  answeredCount,
  current,
  currentState,
  currentPalaceTitle,
  scopeLabel,
  limitReachedText,
  canEditCurrent,
  editingQuestion,
  savingEdit,
  prioritizeWrong,
  hasSyncRatings,
  canSyncRatings,
  autoSyncRatings = false,
  autoSyncingRatings = false,
  lookupPalaceId,
  copyPalaceId,
  copyingOutline,
  fontScalePercent,
  interactionRef,
  comboScopeKey,
  ratingBadge,
  scopeNoticeSlot,
  setupPanelSlot,
  palaceSkipDialogSlot,
  onClose,
  onToggleConfig,
  onReload,
  onGoToIndex,
  onSaveEdit,
  onCancelEdit,
  onToggleEdit,
  onStateChange,
  onChoiceResolve,
  onShortAnswerSubmit,
  getDurationMs,
  onToggleMark,
  onOpenPalace,
  onCopyOutline,
  onPrioritizeWrongChange,
  onAutoSyncRatingsChange,
  onOpenSyncRatings,
  onOpenPalaceSkip,
  onOpenClearProgress,
  onOpenDeleteConfirm,
  activeTrack = 'main',
  onToggleTrack,
  telemetry,
  activeUnit = null,
  activeReceipt = null,
  recentEvents = [],
  remediationRound = 1,
  remediationSlot,
  onCopyAttackPack,
  onOpenReceipt,
  onOpenClearAi,
  pendingArchiveCount = 0,
  onOpenHistory,
  onFinish,
  onSettleAndStartNextRound,
  onOpenPalaceRangeConfig,
  onSetUnitDisposition,
}: {
  presentation: 'dialog' | 'page'
  historyMode?: boolean
  historyLabel?: string
  isDirect: boolean
  showConfig: boolean
  setupDone: boolean
  loading: boolean
  loadError: string
  questions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  wrongQuestions: readonly PalaceQuizQuestion[]
  index: number
  answeredCount: number
  current: PalaceQuizQuestion | null
  currentState: QuizRuntimeState
  currentPalaceTitle: string
  scopeLabel: string
  limitReachedText: string | null
  canEditCurrent: boolean
  editingQuestion: boolean
  savingEdit: boolean
  prioritizeWrong: boolean
  hasSyncRatings: boolean
  canSyncRatings: boolean
  autoSyncRatings?: boolean
  autoSyncingRatings?: boolean
  lookupPalaceId: number | null
  copyPalaceId: number | null
  copyingOutline: boolean
  fontScalePercent: number
  interactionRef: RefObject<HTMLDivElement | null>
  comboScopeKey: string
  ratingBadge: ReactNode
  scopeNoticeSlot: ReactNode
  setupPanelSlot: ReactNode
  palaceSkipDialogSlot: ReactNode
  onClose: () => void
  onToggleConfig: () => void
  onReload: () => void
  onGoToIndex: (nextIndex: number) => void
  onSaveEdit: Parameters<typeof PwaQuizSwipeStage>[0]['onSaveEdit']
  onCancelEdit: () => void
  onToggleEdit: () => void
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onChoiceResolve: (optionId: string | string[], isCorrect: boolean) => void
  onShortAnswerSubmit: () => void
  getDurationMs: (questionId: number) => number | null
  onToggleMark: (marked: boolean) => void
  onOpenPalace: () => void
  onCopyOutline: (palaceId: number) => void
  onPrioritizeWrongChange?: (enabled: boolean) => void
  onAutoSyncRatingsChange?: (enabled: boolean) => void
  onOpenSyncRatings: () => void
  onOpenPalaceSkip: () => void
  onOpenClearProgress: () => void
  onOpenDeleteConfirm: () => void
  activeTrack?: 'main' | 'remediation'
  onToggleTrack?: () => void
  telemetry?: LiveQuizTelemetry
  activeUnit?: UnitLiveSnapshot | null
  activeReceipt?: CausalEvent | null
  recentEvents?: readonly CausalEvent[]
  remediationRound?: number
  remediationSlot?: ReactNode
  onCopyAttackPack?: () => void
  onOpenReceipt?: () => void
  onOpenClearAi?: () => void
  pendingArchiveCount?: number
  onOpenHistory?: () => void
  onFinish?: () => void
  onSettleAndStartNextRound?: () => void
  onOpenPalaceRangeConfig?: () => void
  onSetUnitDisposition?: (unitId: string, disposition: UnitRemediationDisposition | null) => void
}) {
  const [direction, setDirection] = useState<1 | -1 | 0>(0)
  const [jumpSheetOpen, setJumpSheetOpen] = useState(false)
  const [moreSheetOpen, setMoreSheetOpen] = useState(false)
  const [statusSheetOpen, setStatusSheetOpen] = useState(false)
  const [charge, setCharge] = useState<PwaQuizChargeState>(() => readStoredChargeState())
  const [burst, setBurst] = useState<PwaQuizBurstEvent | null>(null)
  const burstTimerRef = useRef<number | null>(null)
  const chargedQuestionIdsRef = useRef<Set<number>>(new Set())

  // Seed already-resolved questions so reopening a round never double-charges them.
  useEffect(() => {
    for (const question of questions) {
      if (questionStates[question.id]?.resolved) {
        chargedQuestionIdsRef.current.add(question.id)
      }
    }
    // Only seed on initial load of a question list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions.length])

  // Clear burst timer on unmount.
  useEffect(() => () => {
    if (burstTimerRef.current != null) window.clearTimeout(burstTimerRef.current)
  }, [])

  // Detect fresh resolution of the active question and advance the VR 4-6 charge bar.
  useEffect(() => {
    if (!current || !currentState.resolved) return
    if (chargedQuestionIdsRef.current.has(current.id)) return
    chargedQuestionIdsRef.current.add(current.id)
    setCharge((prev) => {
      const outcome = advanceChargeState(prev, currentState.correct !== false)
      writeStoredChargeState(outcome.next)
      if (outcome.burst) {
        if (burstTimerRef.current != null) window.clearTimeout(burstTimerRef.current)
        setBurst(outcome.burst)
        playPwaChargeBurst()
        burstTimerRef.current = window.setTimeout(() => setBurst(null), 1450)
      }
      return outcome.next
    })
  }, [current, currentState.correct, currentState.resolved])

  // If a question's answer is reset (e.g. after editing), allow it to charge again.
  useEffect(() => {
    if (!current || currentState.resolved) return
    chargedQuestionIdsRef.current.delete(current.id)
  }, [current, currentState.resolved])

  const moveBy = useCallback((delta: 1 | -1) => {
    if (editingQuestion || questions.length <= 1) return
    const target = Math.max(0, Math.min(questions.length - 1, index + delta))
    if (target === index) return
    setDirection(delta)
    playPwaSwipeTick()
    onGoToIndex(target)
  }, [editingQuestion, index, onGoToIndex, questions.length])

  const jumpTo = useCallback((target: number) => {
    if (editingQuestion) return
    const clamped = Math.max(0, Math.min(questions.length - 1, target))
    if (clamped === index) return
    setDirection(clamped > index ? 1 : -1)
    playPwaSwipeTick()
    onGoToIndex(clamped)
  }, [editingQuestion, index, onGoToIndex, questions.length])

  const accent = resolvePwaQuestionAccent(current, currentState)
  const nextQuestion = index < questions.length - 1 ? questions[index + 1] : null
  const nextAccent = nextQuestion ? resolvePwaQuestionAccent(nextQuestion, {}) : 'var(--color-qf-sky)'
  const topTitle = currentPalaceTitle || scopeLabel || '随心刷题'

  return (
    <div
      data-testid="pwa-freestyle-quiz-deck"
      data-ui-sound="off"
      className="qf-shell"
      style={{ '--qf-accent': accent } as CSSProperties}
    >
      <div className="qf-ambient-glow" aria-hidden="true" />
      <div className="qf-dots" aria-hidden="true" />

      <div className="relative z-10 mx-auto flex h-full min-h-0 w-full max-w-[472px] flex-col px-3 pb-[max(env(safe-area-inset-bottom,0px),0.75rem)] pt-[max(env(safe-area-inset-top,0px),0.65rem)]">
        {/* Compact top bar */}
        <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {presentation === 'page' ? (
              <Link
                to="/freestyle"
                aria-label="返回随心"
                className="qf-icon-btn size-9 shrink-0"
              >
                <ArrowLeft className="size-4" />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setJumpSheetOpen(true)}
              disabled={showConfig || questions.length === 0}
              className="qf-top-pill flex h-9 min-w-0 items-center gap-2 rounded-full pl-3 pr-2.5 text-[13px] font-medium disabled:opacity-50"
            >
              <span className="truncate">{topTitle}</span>
              {questions.length > 0 ? (
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--color-qf-muted)]">
                  {answeredCount}/{questions.length}
                </span>
              ) : null}
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!isDirect && onToggleTrack && (historyMode || (telemetry?.weakUnits.length ?? 0) > 0 || activeTrack === 'remediation') ? (
              <button
                type="button"
                data-testid="pwa-remediation-toggle"
                onClick={onToggleTrack}
                className="qf-chip h-8 shrink-0 px-2.5 text-[11.5px] font-semibold"
                style={{
                  '--qf-chip-color': activeTrack === 'remediation' ? 'var(--color-qf-variant)' : 'var(--color-qf-bad)',
                } as CSSProperties}
              >
                <Sparkles className="size-3.5" />
                {historyMode ? (activeTrack === 'remediation' ? '历史题目' : 'AI 攻坚') : activeTrack === 'remediation' ? '主线' : `补漏·${telemetry?.weakUnits.length ?? 0}`}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="查看宫殿"
              disabled={lookupPalaceId == null || editingQuestion || showConfig}
              onClick={onOpenPalace}
              className="qf-icon-btn size-9"
            >
              <BookOpen className="size-4" />
            </button>
            <button
              type="button"
              aria-label="做题配置"
              aria-pressed={showConfig}
              disabled={historyMode || (!setupDone && showConfig)}
              onClick={onToggleConfig}
              className="qf-icon-btn size-9"
              style={showConfig ? {
                borderColor: 'var(--color-qf-sky)',
                color: 'var(--color-qf-sky)',
              } : undefined}
            >
              <Settings2 className="size-4" />
            </button>
            <button
              type="button"
              aria-label="更多操作"
              onClick={() => setMoreSheetOpen(true)}
              className="qf-icon-btn size-9"
            >
              <MoreHorizontal className="size-4" />
            </button>
            {presentation === 'dialog' ? (
              <button
                type="button"
                aria-label="关闭做题"
                onClick={onClose}
                className="qf-icon-btn size-9"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* VR 4-6 Charge Bar + Combo Flame + 24px Unit Pulse Bar */}
        {!showConfig && questions.length > 0 && activeTrack === 'main' ? (
          <div className="mb-2 shrink-0">
            <PwaQuizChargeBar charge={charge} burst={burst} />
            {!isDirect ? (
              <div className="mt-1.5">
                <PwaUnitPulseBar
                  unit={activeUnit}
                  latestReceipt={activeReceipt}
                  weakCount={telemetry?.weakUnits.length ?? 0}
                  onOpenSheet={() => setStatusSheetOpen(true)}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {scopeNoticeSlot}
        {limitReachedText ? (
          <p className="mb-1.5 shrink-0 text-[11.5px] text-[var(--color-qf-amber)]">
            {limitReachedText}
          </p>
        ) : null}

        {/* Main stage */}
        {activeTrack === 'remediation' && remediationSlot ? (
          <div className="qf-card-surface min-h-0 flex-1">
            <div className="qf-scroll-panel min-h-0 flex-1 p-3 text-foreground">
              <div className="rounded-2xl bg-background p-3.5 text-foreground">
                {remediationSlot}
              </div>
            </div>
          </div>
        ) : showConfig ? (
          <div data-testid="pwa-quiz-config-surface" className="qf-card-surface min-h-0 flex-1">
            <div
              data-testid="pwa-quiz-config-scroller"
              className="qf-scroll-panel min-h-0 flex-1 p-3 text-foreground"
            >
              <div className="rounded-2xl bg-background p-4 text-foreground">
                {setupPanelSlot}
              </div>
            </div>
          </div>
        ) : loading ? (
          <div className="qf-card-surface flex flex-1 items-center justify-center gap-2 text-sm text-[var(--color-qf-muted)]">
            <LoaderCircle className="size-4 animate-spin" />
            <span>加载题目…</span>
          </div>
        ) : loadError ? (
          <div className="qf-card-surface flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-[var(--color-qf-bad)]">{loadError}</p>
            <Button type="button" variant="outline" size="sm" onClick={onReload}>
              再试一次
            </Button>
          </div>
        ) : !current ? (
          <div className="qf-card-surface flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-[var(--color-qf-muted)]">
            <span>{isDirect ? '当前没有关联题目' : '当前做题范围内没有题目'}</span>
            {!isDirect ? (
              <QuizEmptyStateActions
                onOpenHistory={onOpenHistory}
                onOpenConfig={onToggleConfig}
                onSettleAndStartNextRound={onSettleAndStartNextRound}
                onOpenPalaceRangeConfig={onOpenPalaceRangeConfig}
              />
            ) : null}
          </div>
        ) : (
          <PwaQuizSwipeStage
            question={current}
            state={currentState}
            index={index}
            questionCount={questions.length}
            direction={direction}
            palaceTitle={currentPalaceTitle}
            fontScalePercent={fontScalePercent}
            interactionRef={interactionRef}
            editingQuestion={editingQuestion}
            savingEdit={savingEdit}
            comboScopeKey={comboScopeKey}
            ratingBadge={ratingBadge}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            onStateChange={onStateChange}
            onChoiceResolve={onChoiceResolve}
            onShortAnswerSubmit={onShortAnswerSubmit}
            getDurationMs={getDurationMs}
            onToggleMark={onToggleMark}
            onSwipeNext={() => moveBy(1)}
            onSwipePrev={() => moveBy(-1)}
            onFinish={onFinish ?? onClose}
            latestReceipt={activeReceipt}
            onGoToRemediation={onToggleTrack}
          />
        )}

        {/* Bottom stage footer: next card preview + #index + thumb arrows */}
        {!showConfig && activeTrack === 'main' && current ? (
          <div
            data-testid="pwa-quiz-stage-footer"
            className="mt-2 flex h-8 shrink-0 items-center justify-between gap-2 px-0.5"
          >
            <div className="flex min-w-0 items-center gap-2 text-[12px]">
              <span className="shrink-0 text-[var(--color-qf-faint)]">接下来</span>
              {nextQuestion ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="qf-chip h-5 shrink-0 px-2 text-[10.5px] font-semibold"
                    style={{ '--qf-chip-color': nextAccent } as CSSProperties}
                  >
                    {getQuestionTypeLabel(nextQuestion.question_type)}
                  </span>
                  <span className="truncate text-[var(--color-qf-muted)]">
                    {compactPreviewText(nextQuestion)}
                  </span>
                </span>
              ) : (
                <span className="truncate text-[var(--color-qf-muted)]">本轮最后一题</span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label="打开题目导航"
                onClick={() => setJumpSheetOpen(true)}
                className="mr-0.5 rounded-full px-2 py-1 font-mono text-[11.5px] tabular-nums text-[var(--color-qf-muted)] active:bg-[var(--color-qf-glass-hover)]"
              >
                #{index + 1}/{questions.length}
              </button>
              <button
                type="button"
                aria-label="上一题"
                disabled={index <= 0 || editingQuestion}
                onClick={() => moveBy(-1)}
                className="qf-icon-btn size-8"
              >
                <ChevronUp className="size-4" />
              </button>
              <button
                type="button"
                aria-label="下一题"
                disabled={index >= questions.length - 1 || editingQuestion}
                onClick={() => moveBy(1)}
                className="qf-icon-btn size-8"
              >
                <ChevronDown className="size-4" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {palaceSkipDialogSlot}

      <PwaQuizJumpSheet
        open={jumpSheetOpen}
        onClose={() => setJumpSheetOpen(false)}
        questions={questions}
        questionStates={questionStates}
        currentIndex={index}
        answeredCount={answeredCount}
        disabled={editingQuestion}
        onSelect={jumpTo}
      />

      <PwaQuizMoreSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        isDirect={isDirect}
        actionsDisabled={historyMode || editingQuestion || showConfig}
        historyLabel={historyLabel}
        canEditCurrent={canEditCurrent}
        editingQuestion={editingQuestion}
        prioritizeWrong={prioritizeWrong}
        onPrioritizeWrongChange={onPrioritizeWrongChange}
        hasSyncRatings={hasSyncRatings}
        canSyncRatings={canSyncRatings}
        autoSyncRatings={autoSyncRatings}
        autoSyncingRatings={autoSyncingRatings}
        onAutoSyncRatingsChange={onAutoSyncRatingsChange}
        onOpenSyncRatings={onOpenSyncRatings}
        lookupPalaceId={lookupPalaceId}
        copyPalaceId={copyPalaceId}
        copyingOutline={copyingOutline}
        onOpenPalace={onOpenPalace}
        onCopyOutline={onCopyOutline}
        onToggleEdit={onToggleEdit}
        onOpenPalaceSkip={onOpenPalaceSkip}
        onOpenClearProgress={onOpenClearProgress}
        onOpenDeleteConfirm={onOpenDeleteConfirm}
        onOpenStatusSheet={!isDirect ? () => setStatusSheetOpen(true) : undefined}
        onOpenReceipt={!isDirect ? onOpenReceipt : undefined}
        onOpenClearAi={!isDirect ? onOpenClearAi : undefined}
        pendingArchiveCount={pendingArchiveCount}
        onOpenHistory={!isDirect ? onOpenHistory : undefined}
        questions={questions}
        currentQuestion={current}
        wrongQuestions={wrongQuestions}
        questionStates={questionStates}
        presentation={presentation}
      />

      {!isDirect && telemetry ? (
        <PwaPalaceStatusSheet
          open={statusSheetOpen}
          onClose={() => setStatusSheetOpen(false)}
          telemetry={telemetry}
          recentEvents={recentEvents}
          remediationRound={remediationRound}
          onCopyAttackPack={onCopyAttackPack ?? (() => undefined)}
          onOpenRemediation={() => {
            if (activeTrack !== 'remediation') onToggleTrack?.()
          }}
          onOpenReceipt={onOpenReceipt ?? (() => undefined)}
          onOpenClearAi={onOpenClearAi ?? (() => undefined)}
          onSetUnitDisposition={onSetUnitDisposition}
        />
      ) : null}
    </div>
  )
}
