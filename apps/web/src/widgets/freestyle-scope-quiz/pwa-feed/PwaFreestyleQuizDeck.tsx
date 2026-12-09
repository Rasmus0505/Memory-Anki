import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BookOpen, LoaderCircle, MoreHorizontal, PanelRightOpen, X } from 'lucide-react'
import { resolveQuizFinishAction } from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { toast } from '@/shared/feedback/toast'
import { PwaQuizChargeBar } from './PwaQuizChargeBar'
import { QuizEmptyStateActions } from '../QuizEmptyStateActions'
import { playPwaSwipeTick } from './pwaQuizJellyAudio'
import { useQuizFlowCharge } from '../flow-feedback/useQuizFlowCharge'
import { StoneShatterHero } from '../flow-feedback/StoneShatterHero'
import { PwaPalaceStatusSheet } from './PwaPalaceStatusSheet'
import { PwaQuizJumpSheet, PwaQuizMoreSheet } from './PwaQuizSheets'
import { PwaQuizSwipeStage, resolvePwaQuestionAccent } from './PwaQuizSwipeStage'
import {
  PwaPreviewSwipePanel,
  PwaRemediationSwipePanel,
  type PwaFreestyleQuizDeckProps,
  type PwaPreviewDeckProps,
  type PwaRemediationDeckProps,
} from './PwaStagePanels'
import { PwaBatchCompleteBanner, PwaBatchEmptyState, PwaTrackSwitcherBar } from './PwaTrackSwitcherBar'
import { PwaWrongStoneRail } from './PwaWrongStoneRail'
import { usePwaWrongStones } from './usePwaWrongStones'

export type { PwaFreestyleQuizDeckProps, PwaPreviewDeckProps, PwaRemediationDeckProps }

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
  isBatchActive = false,
  isBatchComplete = false,
  weakUnitCount,
  nextUnfinishedBatchLabel = null,
  onSelectNextBatch,
  onClearBatchSelection,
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
  scopeNoticeSlot,
  setupPanelSlot,
  mainStageSlot,
  mainNoticeSlot,
  afterAnswerSlot,
  palaceSkipDialogSlot,
  onClose,
  onToggleConfig,
  onReload,
  onGoToIndex,
  onSaveEdit,
  onCancelEdit,
  onToggleEdit,
  onStateChange,
  onResetAnswer,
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
  activeReceipt = null,
  remediationRound = 1,
  diagnosisEntries = [],
  onUpdateDiagnosis,
  onRemoveDiagnosis,
  previewSlot,
  previewDeck,
  remediationSlot,
  remediationDeck,
  onCopyAttackPack,
  onOpenEndRound,
  onOpenClearAi,
  pendingArchiveCount = 0,
  onOpenHistory,
  onFinish,
  onSettleAndStartNextRound,
  onOpenPalaceRangeConfig,
  onSetUnitDisposition,
  onJumpToUnit,
  onPassUnit,
  onUndoUnit,
  onSkipNoQuestionUnit,
  ledgerRailSlot = null,
  onOpenLedgerRail,
  onCloseLedgerRail,
}: PwaFreestyleQuizDeckProps) {
  // 抽屉打开时让开右上角的悬浮录制按钮，免得盖住抽屉的收起键。
  const drawerOpen = Boolean(ledgerRailSlot)
  useEffect(() => {
    if (!drawerOpen || typeof document === 'undefined') return
    document.documentElement.dataset.quizDrawerOpen = 'true'
    return () => {
      delete document.documentElement.dataset.quizDrawerOpen
    }
  }, [drawerOpen])
  // 右边缘向左划打开本轮面板；面板上向右划关闭。
  const edgeSwipeRef = useRef<{ x: number; y: number; edge: boolean } | null>(null)
  const handleEdgeTouchStart = (event: React.TouchEvent) => {
    const t = event.touches[0]
    if (!t) return
    const edge = typeof window !== 'undefined' && t.clientX > window.innerWidth - 22
    edgeSwipeRef.current = { x: t.clientX, y: t.clientY, edge }
  }
  const handleEdgeTouchEnd = (event: React.TouchEvent) => {
    const start = edgeSwipeRef.current
    edgeSwipeRef.current = null
    const t = event.changedTouches[0]
    if (!start || !t) return
    const dx = t.clientX - start.x
    const dy = Math.abs(t.clientY - start.y)
    if (dy > 60) return
    if (start.edge && !ledgerRailSlot && dx < -56) onOpenLedgerRail?.()
  }
  const handleDrawerTouchEnd = (event: React.TouchEvent) => {
    const start = edgeSwipeRef.current
    edgeSwipeRef.current = null
    const t = event.changedTouches[0]
    if (!start || !t) return
    if (t.clientX - start.x > 70 && Math.abs(t.clientY - start.y) < 60) onCloseLedgerRail?.()
  }

  const [direction, setDirection] = useState<1 | -1 | 0>(0)
  const [jumpSheetOpen, setJumpSheetOpen] = useState(false)
  const [moreSheetOpen, setMoreSheetOpen] = useState(false)
  const [statusSheetOpen, setStatusSheetOpen] = useState(false)

  const remediationItems = remediationDeck?.currentRound?.items ?? []
  const remediationStates = remediationDeck?.currentRound?.states ?? {}
  const remediationIndex = remediationDeck?.activeIndex ?? 0
  const remediationCurrentItem = remediationItems[remediationIndex] ?? null
  const remediationCurrentState = remediationCurrentItem
    ? remediationStates[remediationCurrentItem.id] ?? {}
    : {}
  const remediationAnsweredCount = remediationItems.filter(
    (item) => remediationStates[item.id]?.resolved,
  ).length
  const remediationWrongCount = remediationItems.filter(
    (item) => remediationStates[item.id]?.resolved && remediationStates[item.id]?.correct === false,
  ).length
  const remediationRoundFinished =
    remediationItems.length > 0 && remediationAnsweredCount === remediationItems.length
  const remediationImportVisible = Boolean(
    activeTrack === 'remediation' && (remediationDeck?.importOpen || !remediationCurrentItem),
  )
  const isRemediationAnswering =
    activeTrack === 'remediation' && !remediationImportVisible && Boolean(remediationCurrentItem)

  const previewItems = previewDeck?.items ?? []
  const previewStates = previewDeck?.states ?? {}
  const previewIndex = previewDeck?.activeIndex ?? 0
  const previewCurrentItem = previewItems[previewIndex] ?? null
  const previewCurrentState = previewCurrentItem
    ? previewStates[previewCurrentItem.id] ?? {}
    : {}
  const previewAnsweredCount = previewItems.filter(
    (item) => previewStates[item.id]?.resolved,
  ).length
  const previewImportVisible = Boolean(
    activeTrack === 'preview' && (previewDeck?.importOpen || !previewCurrentItem),
  )
  const isPreviewAnswering =
    activeTrack === 'preview' && !previewImportVisible && Boolean(previewCurrentItem)

  const activeCurrent = isRemediationAnswering
    ? remediationCurrentItem
    : isPreviewAnswering
      ? previewCurrentItem
      : current
  const activeCurrentState = isRemediationAnswering
    ? remediationCurrentState
    : isPreviewAnswering
      ? previewCurrentState
      : currentState
  const activeQuestions = isRemediationAnswering
    ? remediationItems
    : isPreviewAnswering
      ? previewItems
      : questions
  const activeStates = isRemediationAnswering
    ? remediationStates
    : isPreviewAnswering
      ? previewStates
      : questionStates
  const activeIdx = isRemediationAnswering
    ? remediationIndex
    : isPreviewAnswering
      ? previewIndex
      : index
  const activeAnswered = isRemediationAnswering
    ? remediationAnsweredCount
    : isPreviewAnswering
      ? previewAnsweredCount
      : answeredCount
  const activeWrongQuestions = isRemediationAnswering
    ? remediationItems.filter((item) => {
        const st = remediationStates[item.id]
        return st?.resolved === true && st.correct === false
      })
    : isPreviewAnswering
      ? previewItems.filter((item) => {
          const st = previewStates[item.id]
          return st?.resolved === true && st.correct === false
        })
      : wrongQuestions

  const { charge, burst, burstPhase } = useQuizFlowCharge({
    activeId: activeCurrent?.id ?? null,
    activeState: activeCurrentState,
    seedLists: [
      { items: questions, states: questionStates, resetKey: 'main' },
      { items: remediationItems, states: remediationStates, resetKey: `r${remediationDeck?.activeRoundNumber ?? 0}` },
      { items: previewItems, states: previewStates, resetKey: 'preview' },
    ],
  })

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

  const moveRemediationBy = useCallback((delta: 1 | -1) => {
    if (!remediationDeck || remediationItems.length <= 1) return
    const target = Math.max(0, Math.min(remediationItems.length - 1, remediationIndex + delta))
    if (target === remediationIndex) return
    setDirection(delta)
    playPwaSwipeTick()
    remediationDeck.onSelectIndex(target)
  }, [remediationDeck, remediationIndex, remediationItems.length])

  const jumpRemediationTo = useCallback((target: number) => {
    if (!remediationDeck) return
    const clamped = Math.max(0, Math.min(remediationItems.length - 1, target))
    if (clamped === remediationIndex) return
    setDirection(clamped > remediationIndex ? 1 : -1)
    playPwaSwipeTick()
    remediationDeck.onSelectIndex(clamped)
  }, [remediationDeck, remediationIndex, remediationItems.length])

  const movePreviewBy = useCallback((delta: 1 | -1) => {
    if (!previewDeck || previewItems.length <= 1) return
    const target = Math.max(0, Math.min(previewItems.length - 1, previewIndex + delta))
    if (target === previewIndex) return
    setDirection(delta)
    playPwaSwipeTick()
    previewDeck.onSelectIndex(target)
  }, [previewDeck, previewIndex, previewItems.length])

  const jumpPreviewTo = useCallback((target: number) => {
    if (!previewDeck) return
    const clamped = Math.max(0, Math.min(previewItems.length - 1, target))
    if (clamped === previewIndex) return
    setDirection(clamped > previewIndex ? 1 : -1)
    playPwaSwipeTick()
    previewDeck.onSelectIndex(clamped)
  }, [previewDeck, previewIndex, previewItems.length])

  const accent = isRemediationAnswering && !activeCurrentState.resolved
    ? 'var(--color-qf-variant)'
    : isPreviewAnswering && !activeCurrentState.resolved
      ? 'var(--color-qf-amber)'
      : resolvePwaQuestionAccent(activeCurrent, activeCurrentState)
  const topTitle = isRemediationAnswering
    ? `R${remediationDeck?.activeRoundNumber ?? 1} 补漏`
    : isPreviewAnswering
      ? '章节预习'
      : currentPalaceTitle || scopeLabel || '刷题流'

  const weakCount = weakUnitCount ?? telemetry?.weakUnits.length ?? 0
  const remediationBadgeCount = weakCount > 0 ? weakCount : wrongQuestions.length
  const remediationRounds = remediationDeck?.rounds ?? []
  const { stones: wrongStones, heroShatter } = usePwaWrongStones({
    enabled: !showConfig && !isDirect && !historyMode && activeTrack !== 'preview' && !remediationImportVisible,
    mainQuestions: questions,
    mainStates: questionStates,
    remediationRounds,
    activeRemediationItem: isRemediationAnswering ? remediationCurrentItem : null,
    telemetry,
  })
  const hasProtrudingStone = isRemediationAnswering && wrongStones.some(
    (s) => s.isTarget || s.phase === 'cracking' || s.phase === 'shattering' || s.phase === 'hardening',
  )
  // Decision A3: hide top stage switcher during normal main-track answering until
  // there are wrongs, active remediation/preview items, or the learner switches stage.
  const showTrackBar = !showConfig && !isDirect && (
    historyMode
    || remediationBadgeCount > 0
    || remediationRounds.length > 0
    || previewItems.length > 0
    || activeTrack === 'remediation'
    || activeTrack === 'preview'
  )

  const handleSelectPreviewTrack = () => {
    remediationDeck?.onImportOpenChange(false)
    remediationDeck?.onSelectTrack('preview')
    if (previewItems.length === 0) previewDeck?.onImportOpenChange(true)
  }

  const handleSelectMainTrack = () => {
    remediationDeck?.onImportOpenChange(false)
    previewDeck?.onImportOpenChange(false)
    if (remediationDeck) {
      remediationDeck.onSelectTrack('main')
    } else if (activeTrack !== 'main') {
      onToggleTrack?.()
    }
  }

  const handleSelectRemediationRound = (roundNumber: number) => {
    if (!remediationDeck) {
      if (activeTrack !== 'remediation') onToggleTrack?.()
      return
    }
    remediationDeck.onSelectRound(roundNumber)
    remediationDeck.onImportOpenChange(false)
    remediationDeck.onSelectTrack('remediation')
  }

  const handleOpenNewRemediation = () => {
    if (!remediationDeck) {
      if (activeTrack !== 'remediation') onToggleTrack?.()
      return
    }
    if (activeTrack === 'remediation' && remediationImportVisible && remediationRounds.length > 0) {
      remediationDeck.onImportOpenChange(false)
      return
    }
    remediationDeck.onSelectTrack('remediation')
    remediationDeck.onImportOpenChange(true)
  }

  return (
    <div
      data-testid="pwa-freestyle-quiz-deck"
      data-ui-sound="off"
      data-charge-burst={burstPhase === 'burst' ? (burst?.perfect ? 'perfect' : 'full') : undefined}
      className="qf-shell"
      style={{ '--qf-accent': accent } as CSSProperties}
      onTouchStart={handleEdgeTouchStart}
      onTouchEnd={handleEdgeTouchEnd}
    >
      <div className="qf-ambient-glow" aria-hidden="true" />
      <div className="qf-dots" aria-hidden="true" />
      <PwaWrongStoneRail stones={wrongStones} inRemediation={isRemediationAnswering} />
      <StoneShatterHero event={heroShatter} />

      <div className={`relative z-10 mx-auto flex h-full min-h-0 w-full max-w-[472px] flex-col pb-[max(env(safe-area-inset-bottom,0px),0.5rem)] pt-[max(env(safe-area-inset-top,0px),0.45rem)] transition-[padding] duration-200 ${hasProtrudingStone ? 'pl-8 pr-2' : 'px-2'}`}>
        {/* Minimal top bar */}
        <div className="mb-1.5 flex shrink-0 items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {presentation === 'page' ? (
              <Link
                to="/freestyle"
                aria-label="返回思维导图"
                className="qf-icon-btn size-8 shrink-0"
              >
                <ArrowLeft className="size-4" />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setJumpSheetOpen(true)}
              disabled={showConfig || remediationImportVisible || previewImportVisible || activeQuestions.length === 0}
              className="qf-top-pill flex h-8 min-w-0 items-center gap-2 rounded-full pl-3 pr-2.5 text-[12.5px] font-medium disabled:opacity-50"
            >
              <span className="truncate">{topTitle}</span>
              {activeQuestions.length > 0 && !remediationImportVisible && !previewImportVisible ? (
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--color-qf-muted)]">
                  {activeAnswered}/{activeQuestions.length}
                </span>
              ) : null}
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onOpenLedgerRail ? (
              <button
                type="button"
                aria-label="本轮面板"
                title="本轮面板"
                disabled={showConfig}
                onClick={onOpenLedgerRail}
                className="qf-icon-btn size-8"
              >
                <PanelRightOpen className="size-4" />
              </button>
            ) : null}
            <button
              type="button"
              aria-label="查看宫殿"
              disabled={lookupPalaceId == null || editingQuestion || showConfig}
              onClick={onOpenPalace}
              className="qf-icon-btn size-8"
            >
              <BookOpen className="size-4" />
            </button>
            <button
              type="button"
              aria-label="更多操作"
              onClick={() => setMoreSheetOpen(true)}
              className="qf-icon-btn size-8"
            >
              <MoreHorizontal className="size-4" />
            </button>
            {presentation === 'dialog' ? (
              <button
                type="button"
                aria-label="关闭做题"
                onClick={onClose}
                className="qf-icon-btn size-8"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Unified single-row 3-stage switcher: 预习 | 真题 | R1 | R2 | + 新题 */}
        {showTrackBar ? (
          <PwaTrackSwitcherBar
            activeTrack={activeTrack}
            historyMode={historyMode}
            hasPreview={Boolean(previewDeck)}
            previewAnsweredCount={previewAnsweredCount}
            previewTotal={previewItems.length}
            previewImportVisible={previewImportVisible}
            remediationRounds={remediationRounds}
            activeRemediationRoundNumber={remediationDeck?.activeRoundNumber}
            remediationImportVisible={remediationImportVisible}
            remediationBadgeCount={remediationBadgeCount}
            onSelectPreview={handleSelectPreviewTrack}
            onSelectMain={handleSelectMainTrack}
            onSelectRemediationRound={handleSelectRemediationRound}
            onTogglePreviewImport={() => previewDeck?.onImportOpenChange(!previewImportVisible)}
            onOpenNewRemediation={handleOpenNewRemediation}
          />
        ) : null}

        {/* Slim VR 4-6 Charge Bar */}
        {!showConfig && activeQuestions.length > 0 && !remediationImportVisible && !previewImportVisible ? (
          <div className="mb-1.5 shrink-0">
            <PwaQuizChargeBar charge={charge} burst={burst} burstPhase={burstPhase} />
          </div>
        ) : null}

        {scopeNoticeSlot}
        {limitReachedText ? (
          <p className="mb-1 shrink-0 px-1 text-[11px] text-[var(--color-qf-amber)]">
            {limitReachedText}
          </p>
        ) : null}

        {activeTrack === 'main' && !showConfig ? mainNoticeSlot : null}

        {activeTrack === 'main' && !showConfig && !isDirect && !historyMode && isBatchComplete ? (
          <PwaBatchCompleteBanner
            answeredCount={answeredCount}
            totalCount={questions.length}
            weakCount={weakCount}
            nextBatchLabel={nextUnfinishedBatchLabel}
            onOpenRemediation={handleOpenNewRemediation}
            onSelectNextBatch={onSelectNextBatch}
            onClearBatch={onClearBatchSelection}
          />
        ) : null}

        {/* Main stage */}
        {activeTrack === 'main' && !showConfig && mainStageSlot ? (
          <div className="qf-card-surface qf-answer-theme min-h-0 flex-1 overflow-y-auto p-3">
            {mainStageSlot}
          </div>
        ) : activeTrack === 'preview' && previewImportVisible && previewSlot ? (
          <div data-testid="pwa-preview-import-surface" className="qf-card-surface qf-answer-theme min-h-0 flex-1">
            <div className="qf-scroll-panel min-h-0 flex-1 p-3">
              {previewSlot}
            </div>
          </div>
        ) : isPreviewAnswering && previewCurrentItem && previewDeck ? (
          <PwaPreviewSwipePanel
            previewDeck={previewDeck}
            currentItem={previewCurrentItem}
            currentState={previewCurrentState}
            answeredCount={previewAnsweredCount}
            direction={direction}
            telemetry={telemetry}
            fontScalePercent={fontScalePercent}
            fallbackInteractionRef={interactionRef}
            comboScopeKey={comboScopeKey}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            getDurationMs={getDurationMs}
            onMoveBy={movePreviewBy}
            onSelectMain={handleSelectMainTrack}
          />
        ) : activeTrack === 'remediation' && remediationImportVisible && remediationSlot ? (
          <div data-testid="pwa-remediation-import-surface" className="qf-card-surface qf-answer-theme min-h-0 flex-1">
            <div className="qf-scroll-panel min-h-0 flex-1 p-3">
              {remediationSlot}
            </div>
          </div>
        ) : isRemediationAnswering && remediationCurrentItem && remediationDeck ? (
          <PwaRemediationSwipePanel
            remediationDeck={remediationDeck}
            items={remediationItems}
            states={remediationStates}
            currentItem={remediationCurrentItem}
            currentState={remediationCurrentState}
            wrongCount={remediationWrongCount}
            roundFinished={remediationRoundFinished}
            direction={direction}
            telemetry={telemetry}
            fontScalePercent={fontScalePercent}
            fallbackInteractionRef={interactionRef}
            comboScopeKey={comboScopeKey}
            activeReceipt={activeReceipt}
            diagnosisEntries={diagnosisEntries}
            onUpdateDiagnosis={onUpdateDiagnosis}
            onRemoveDiagnosis={onRemoveDiagnosis}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            getDurationMs={getDurationMs}
            onMoveBy={moveRemediationBy}
            onSelectMain={handleSelectMainTrack}
          />
        ) : showConfig ? (
          <div data-testid="pwa-quiz-config-surface" className="qf-card-surface min-h-0 flex-1">
            <div
              data-testid="pwa-quiz-config-scroller"
              className="qf-scroll-panel min-h-0 flex-1 p-3 text-foreground"
            >
              <div className="rounded-2xl bg-background p-3.5 text-foreground">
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
        ) : isBatchActive && questions.length === 0 ? (
          <PwaBatchEmptyState onClearBatch={onClearBatchSelection} />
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
        ) : (() => {
          const mainFinish = resolveQuizFinishAction({
            count: questions.length, currentIndex: index, bypass: historyMode, completeLabel: '完成',
            stateAt: (idx) => (questions[idx] ? questionStates[questions[idx].id] : undefined),
            onComplete: onFinish ?? onClose, onJump: jumpTo, onNotify: (msg) => toast.info(msg),
          })
          return (
          <PwaQuizSwipeStage
            question={current}
            state={currentState}
            prevQuestion={questions[index - 1] ?? null}
            prevState={questions[index - 1] ? questionStates[questions[index - 1].id] : undefined}
            nextQuestion={questions[index + 1] ?? null}
            nextState={questions[index + 1] ? questionStates[questions[index + 1].id] : undefined}
            index={index}
            questionCount={questions.length}
            direction={direction}
            palaceTitle={currentPalaceTitle}
            fontScalePercent={fontScalePercent}
            interactionRef={interactionRef}
            editingQuestion={editingQuestion}
            savingEdit={savingEdit}
            comboScopeKey={comboScopeKey}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            onStateChange={onStateChange}
            onResetAnswer={historyMode ? undefined : onResetAnswer}
            onChoiceResolve={onChoiceResolve}
            onShortAnswerSubmit={onShortAnswerSubmit}
            getDurationMs={getDurationMs}
            onToggleMark={onToggleMark}
            onDeleteQuestion={historyMode ? undefined : onOpenDeleteConfirm}
            onSwipeNext={() => moveBy(1)}
            onSwipePrev={() => moveBy(-1)}
            onFinish={mainFinish.onClick}
            finishLabel={mainFinish.label}
            latestReceipt={activeReceipt}
            afterAnswerSlot={afterAnswerSlot}
            onGoToRemediation={handleOpenNewRemediation}
          />
          )
        })()}
      </div>

      {palaceSkipDialogSlot}

      <PwaQuizJumpSheet
        open={jumpSheetOpen}
        onClose={() => setJumpSheetOpen(false)}
        questions={activeQuestions}
        questionStates={activeStates}
        currentIndex={activeIdx}
        answeredCount={activeAnswered}
        disabled={editingQuestion}
        onSelect={isRemediationAnswering ? jumpRemediationTo : isPreviewAnswering ? jumpPreviewTo : jumpTo}
      />

      <PwaQuizMoreSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        isDirect={isDirect}
        actionsDisabled={historyMode || editingQuestion || showConfig}
        historyLabel={historyLabel}
        canEditCurrent={canEditCurrent && !mainStageSlot && activeTrack === 'main' && !remediationImportVisible && !previewImportVisible}
        canDeleteCurrent={!mainStageSlot && activeTrack === 'main' && !remediationImportVisible && !previewImportVisible && Boolean(current)}
        editingQuestion={editingQuestion}
        showConfig={showConfig}
        configDisabled={historyMode || (!setupDone && showConfig)}
        onToggleConfig={onToggleConfig}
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
        onOpenStatusSheet={!isDirect ? (onOpenLedgerRail ?? (() => setStatusSheetOpen(true))) : undefined}
        onPreviewCurrentUnit={!isDirect && !historyMode && previewDeck ? previewDeck.onPreviewCurrentUnit : undefined}
        onOpenClearAi={!isDirect ? onOpenClearAi : undefined}
        pendingArchiveCount={pendingArchiveCount}
        onOpenHistory={!isDirect ? onOpenHistory : undefined}
        questions={activeQuestions}
        currentQuestion={activeCurrent}
        wrongQuestions={activeWrongQuestions}
        questionStates={activeStates}
        presentation={presentation}
      />

      {ledgerRailSlot ? (
        <div
          data-testid="pwa-ledger-drawer"
          className="dark qf-answer-theme qf-clay-desk contents"
          onTouchStart={handleEdgeTouchStart}
          onTouchEnd={handleDrawerTouchEnd}
        >
          <button
            type="button"
            aria-label="关闭本轮面板"
            className="qf-sheet-scrim qf-ledger-scrim fixed inset-0 z-[59] cursor-default"
            onClick={onCloseLedgerRail}
          />
          {ledgerRailSlot}
        </div>
      ) : null}

      {!isDirect && telemetry && !onOpenLedgerRail ? (
        <PwaPalaceStatusSheet
          open={statusSheetOpen}
          onClose={() => setStatusSheetOpen(false)}
          telemetry={telemetry}
          hasScheduleTracking={!historyMode && hasSyncRatings}
          remediationRound={remediationRound}
          onCopyAttackPack={onCopyAttackPack ?? (() => undefined)}
          onOpenRemediation={handleOpenNewRemediation}
          onOpenEndRound={onOpenEndRound}
          onOpenClearAi={onOpenClearAi ?? (() => undefined)}
          onSetUnitDisposition={onSetUnitDisposition}
          onJumpToUnit={onJumpToUnit}
          onPassUnit={onPassUnit}
          onUndoUnit={onUndoUnit}
          onSkipNoQuestionUnit={onSkipNoQuestionUnit}
          previewCoverageByUnit={previewDeck?.previewCoverageByUnit}
          onPreviewCurrentUnit={previewDeck?.onPreviewCurrentUnit}
        />
      ) : null}
    </div>
  )
}
