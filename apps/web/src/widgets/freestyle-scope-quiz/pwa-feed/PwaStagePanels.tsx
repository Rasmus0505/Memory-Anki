import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { resolveQuizFinishAction, type QuizRuntimeState } from '@/modules/quiz/public'
import { toast } from '@/shared/feedback/toast'
import type { RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { UnitPreviewCoverage } from '../remediation/previewModel'
import { QuizDiagnosisMemoryStrip } from '../remediation/QuizDiagnosisMemoryStrip'
import { PreviewWrapUpCard, summarizePreviewWrapUp } from '../remediation/PreviewWrapUpCard'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import type {
  CausalEvent,
  LiveQuizTelemetry,
  UnitLiveSnapshot,
  UnitRemediationDisposition,
} from '../remediation/unitStatusModel'
import type { QuizFlowTrack, RemediationRound } from '../remediation/useRemediationSession'
import { PwaQuizSwipeStage } from './PwaQuizSwipeStage'
import { PwaRemediationClosureNotice } from './PwaTrackSwitcherBar'

export interface PwaFreestyleQuizDeckProps {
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
  isBatchActive?: boolean
  isBatchComplete?: boolean
  weakUnitCount?: number
  nextUnfinishedBatchLabel?: string | null
  onSelectNextBatch?: () => void
  onClearBatchSelection?: () => void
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
  ratingBadge?: ReactNode
  scopeNoticeSlot: ReactNode
  setupPanelSlot: ReactNode
  mainStageSlot?: ReactNode
  mainNoticeSlot?: ReactNode
  afterAnswerSlot?: ReactNode
  palaceSkipDialogSlot: ReactNode
  onClose: () => void
  onToggleConfig: () => void
  onReload: () => void
  onGoToIndex: (nextIndex: number) => void
  onSaveEdit: Parameters<typeof PwaQuizSwipeStage>[0]['onSaveEdit']
  onCancelEdit: () => void
  onToggleEdit: () => void
  onStateChange: (updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  /** 撤销当前题作答（手机上对应 PC 的 Ctrl+Z）。 */
  onResetAnswer?: () => void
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
  activeTrack?: QuizFlowTrack
  onToggleTrack?: () => void
  telemetry?: LiveQuizTelemetry
  activeUnit?: UnitLiveSnapshot | null
  activeReceipt?: CausalEvent | null
  recentEvents?: readonly CausalEvent[]
  remediationRound?: number
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  onUpdateDiagnosis?: (
    entryId: string,
    patch: Partial<Pick<RemediationDiagnosisEntry, 'stuckPoints' | 'nextAngle'>>,
  ) => void
  onRemoveDiagnosis?: (entryId: string) => void
  previewSlot?: ReactNode
  previewDeck?: PwaPreviewDeckProps
  remediationSlot?: ReactNode
  remediationDeck?: PwaRemediationDeckProps
  onCopyAttackPack?: () => void
  onOpenEndRound?: () => void
  onOpenClearAi?: () => void
  pendingArchiveCount?: number
  onOpenHistory?: () => void
  onFinish?: () => void
  onSettleAndStartNextRound?: () => void
  onOpenPalaceRangeConfig?: () => void
  onSetUnitDisposition?: (unitId: string, disposition: UnitRemediationDisposition | null) => void
  onJumpToUnit?: (unit: UnitLiveSnapshot) => void
  onPassUnit?: (unit: UnitLiveSnapshot) => void
  onUndoUnit?: (unit: UnitLiveSnapshot) => void
  onSkipNoQuestionUnit?: (unit: UnitLiveSnapshot) => void
  /** 电脑右栏同款「本轮面板」，手机上作为右侧抽屉；打开时才传入。 */
  ledgerRailSlot?: ReactNode
  onOpenLedgerRail?: () => void
  onCloseLedgerRail?: () => void
}

export interface PwaPreviewDeckProps {
  items: readonly RemediationQuestionItem[]
  states: Readonly<Record<number, QuizRuntimeState>>
  activeIndex: number
  collectingId: number | null
  importOpen: boolean
  onImportOpenChange: (open: boolean) => void
  onSelectIndex: (index: number) => void
  onUpdateState: (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onCollectItem: (item: RemediationQuestionItem) => void
  onPreviewCurrentUnit?: () => void
  onReturnToAnchor?: () => void
  onEnterMainExam?: () => void
  previewCoverageByUnit?: ReadonlyMap<string, UnitPreviewCoverage>
  interactionRef?: RefObject<HTMLDivElement | null>
  selectedUnitIds?: readonly string[]
  /** 这次预习是从某道真题跳来的：小结主按钮变成「回到刚才真题」。 */
  returnToAnchor?: boolean
  nextSectionTitle?: string | null
  onPreviewNextSection?: () => void
  unitTitleById?: (unitId: string) => string
}

export interface PwaRemediationDeckProps {
  rounds: readonly RemediationRound[]
  currentRound: RemediationRound | null
  activeRoundNumber: number
  activeIndex: number
  collectingId: number | null
  importOpen: boolean
  onImportOpenChange: (open: boolean) => void
  onSelectTrack: (track: QuizFlowTrack) => void
  onSelectRound: (roundNumber: number) => void
  onSelectIndex: (index: number) => void
  onUpdateState: (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onCollectItem: (item: RemediationQuestionItem) => void
  onStartNextRound: () => void
  batchLocked?: boolean
  activeBatchSummary?: {
    activeTotal: number
    pendingCount: number
    missingImportCount: number
    remainingUnexportedCount: number
  }
  onResolveBatch?: (mode: 'waive' | 'pass' | 'defer', affectedUnitIds: readonly string[]) => void
  onOpenNextBatch?: () => void
  interactionRef?: RefObject<HTMLDivElement | null>
}

export function PwaPreviewSwipePanel({
  previewDeck,
  currentItem,
  currentState,
  answeredCount: _answeredCount,
  direction,
  telemetry,
  fontScalePercent,
  fallbackInteractionRef,
  comboScopeKey,
  onSaveEdit,
  onCancelEdit,
  getDurationMs,
  onMoveBy,
  onSelectMain,
}: {
  previewDeck: PwaPreviewDeckProps
  currentItem: RemediationQuestionItem
  currentState: QuizRuntimeState
  answeredCount: number
  direction: 1 | -1 | 0
  telemetry?: LiveQuizTelemetry
  fontScalePercent: number
  fallbackInteractionRef: RefObject<HTMLDivElement | null>
  comboScopeKey: string
  onSaveEdit: Parameters<typeof PwaQuizSwipeStage>[0]['onSaveEdit']
  onCancelEdit: () => void
  getDurationMs: (questionId: number) => number | null
  onMoveBy: (delta: 1 | -1) => void
  onSelectMain: () => void
}) {
  const handleExitToExam = () => {
    if (previewDeck.onReturnToAnchor) previewDeck.onReturnToAnchor()
    else if (previewDeck.onEnterMainExam) previewDeck.onEnterMainExam()
    else onSelectMain()
  }
  // 最后一题点「完成」不再直接跳真题：先在原地给出预习小结，由你决定去向。
  const [wrapUpOpen, setWrapUpOpen] = useState(false)
  const itemsKey = previewDeck.items.map((item) => item.id).join(',')
  useEffect(() => {
    setWrapUpOpen(false)
  }, [itemsKey])
  const unitIds = previewDeck.selectedUnitIds && previewDeck.selectedUnitIds.length > 0
    ? previewDeck.selectedUnitIds
    : [...new Set(previewDeck.items.map((item) => item.remediationMeta.unitId))]
  const wrapUpTitle = unitIds.length === 1
    ? previewDeck.unitTitleById?.(unitIds[0]) || telemetry?.units.find((u) => u.unitId === unitIds[0])?.title || '本节预习'
    : `${unitIds.length} 节预习`
  const openPrepare = () => {
    setWrapUpOpen(false)
    previewDeck.onImportOpenChange(true)
  }

  const prevPreviewItem = previewDeck.items[previewDeck.activeIndex - 1] ?? null
  const nextPreviewItem = previewDeck.items[previewDeck.activeIndex + 1] ?? null
  const previewFinish = resolveQuizFinishAction({
    count: previewDeck.items.length,
    currentIndex: previewDeck.activeIndex,
    stateAt: (idx) => (previewDeck.items[idx] ? previewDeck.states[previewDeck.items[idx].id] : undefined),
    completeLabel: '完成',
    onComplete: () => setWrapUpOpen(true),
    onJump: previewDeck.onSelectIndex,
    onNotify: (message) => toast.info(message),
  })

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <PwaQuizSwipeStage
      question={currentItem}
      state={currentState}
      prevQuestion={prevPreviewItem}
      prevState={prevPreviewItem ? previewDeck.states[prevPreviewItem.id] : undefined}
      nextQuestion={nextPreviewItem}
      nextState={nextPreviewItem ? previewDeck.states[nextPreviewItem.id] : undefined}
      index={previewDeck.activeIndex}
      questionCount={previewDeck.items.length}
      direction={direction}
      palaceTitle={telemetry?.units.find((u) => u.unitId === currentItem.remediationMeta.unitId)?.title || '章节预习'}
      showPalaceSubtitle
      fontScalePercent={fontScalePercent}
      interactionRef={previewDeck.interactionRef ?? fallbackInteractionRef}
      editingQuestion={false}
      savingEdit={false}
      comboScopeKey={`${comboScopeKey}:preview`}
      onSaveEdit={onSaveEdit}
      onCancelEdit={onCancelEdit}
      onStateChange={(updater) => previewDeck.onUpdateState(currentItem.id, updater)}
      onResetAnswer={() => previewDeck.onUpdateState(currentItem.id, () => ({}))}
      onChoiceResolve={(optionId, isCorrect) => {
        const selectedIds = Array.isArray(optionId) ? optionId : [optionId]
        previewDeck.onUpdateState(currentItem.id, (prev) => ({
          ...prev,
          selectedOptionId: selectedIds[0],
          selectedOptionIds: selectedIds,
          resolved: true,
          correct: isCorrect,
        }))
      }}
      onShortAnswerSubmit={() => {
        previewDeck.onUpdateState(currentItem.id, (prev) => ({
          ...prev,
          shortAnswerSubmitted: true,
          resolved: true,
        }))
      }}
      getDurationMs={getDurationMs}
      onToggleMark={() => undefined}
      onSwipeNext={() => onMoveBy(1)}
      onSwipePrev={() => onMoveBy(-1)}
      onFinish={previewFinish.onClick}
      finishLabel={previewFinish.label}
      isTempAi
      isCollectedAi={currentItem.remediationMeta.savedQuestionId != null}
      collectingAi={previewDeck.collectingId === currentItem.id}
      onCollectAi={() => previewDeck.onCollectItem(currentItem)}
      topNoticeSlot={previewDeck.onReturnToAnchor ? (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={handleExitToExam}
            className="rounded-lg bg-[var(--color-qf-amber)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--color-qf-ink-on-accent)]"
          >
            回刚才真题
          </button>
        </div>
      ) : undefined}
    />
    {wrapUpOpen ? (
      <div className="absolute inset-x-1 bottom-1 z-40">
        <PreviewWrapUpCard
          title={wrapUpTitle}
          stats={summarizePreviewWrapUp(previewDeck.items, previewDeck.states, unitIds, previewDeck.previewCoverageByUnit ?? new Map())}
          returnToAnchor={Boolean(previewDeck.returnToAnchor && previewDeck.onReturnToAnchor)}
          nextSectionTitle={previewDeck.nextSectionTitle}
          onEnterExam={previewDeck.onReturnToAnchor || previewDeck.onEnterMainExam ? handleExitToExam : onSelectMain}
          onRetryWrong={openPrepare}
          onFillGaps={openPrepare}
          onNextSection={previewDeck.onPreviewNextSection
            ? () => {
              setWrapUpOpen(false)
              previewDeck.onPreviewNextSection?.()
            }
            : undefined}
          onStay={() => setWrapUpOpen(false)}
        />
      </div>
    ) : null}
    </div>
  )
}

export function PwaRemediationSwipePanel({
  remediationDeck,
  items,
  states,
  currentItem,
  currentState,
  wrongCount,
  roundFinished,
  direction,
  telemetry,
  fontScalePercent,
  fallbackInteractionRef,
  comboScopeKey,
  activeReceipt,
  diagnosisEntries,
  onUpdateDiagnosis,
  onRemoveDiagnosis,
  onSaveEdit,
  onCancelEdit,
  getDurationMs,
  onMoveBy,
  onSelectMain,
}: {
  remediationDeck: PwaRemediationDeckProps
  items: readonly RemediationQuestionItem[]
  states: Readonly<Record<number, QuizRuntimeState>>
  currentItem: RemediationQuestionItem
  currentState: QuizRuntimeState
  wrongCount: number
  roundFinished: boolean
  direction: 1 | -1 | 0
  telemetry?: LiveQuizTelemetry
  fontScalePercent: number
  fallbackInteractionRef: RefObject<HTMLDivElement | null>
  comboScopeKey: string
  activeReceipt: CausalEvent | null
  diagnosisEntries: readonly RemediationDiagnosisEntry[]
  onUpdateDiagnosis?: (
    entryId: string,
    patch: Partial<Pick<RemediationDiagnosisEntry, 'stuckPoints' | 'nextAngle'>>,
  ) => void
  onRemoveDiagnosis?: (entryId: string) => void
  onSaveEdit: Parameters<typeof PwaQuizSwipeStage>[0]['onSaveEdit']
  onCancelEdit: () => void
  getDurationMs: (questionId: number) => number | null
  onMoveBy: (delta: 1 | -1) => void
  onSelectMain: () => void
}) {
  const prevItem = items[remediationDeck.activeIndex - 1] ?? null
  const nextItem = items[remediationDeck.activeIndex + 1] ?? null
  const remediationFinish = resolveQuizFinishAction({
    count: items.length,
    currentIndex: remediationDeck.activeIndex,
    stateAt: (idx) => (items[idx] ? states[items[idx].id] : undefined),
    completeLabel: '完成',
    onComplete: () => {
      if (wrongCount > 0) {
        remediationDeck.onStartNextRound()
        remediationDeck.onImportOpenChange(true)
      } else {
        onSelectMain()
      }
    },
    onJump: remediationDeck.onSelectIndex,
    onNotify: (message) => toast.info(message),
  })

  return (
    <PwaQuizSwipeStage
      question={currentItem}
      state={currentState}
      prevQuestion={prevItem}
      prevState={prevItem ? states[prevItem.id] : undefined}
      nextQuestion={nextItem}
      nextState={nextItem ? states[nextItem.id] : undefined}
      index={remediationDeck.activeIndex}
      questionCount={items.length}
      direction={direction}
      palaceTitle={telemetry?.units.find((u) => u.unitId === currentItem.remediationMeta.unitId)?.title || ''}
      showPalaceSubtitle={Boolean(telemetry?.units.find((u) => u.unitId === currentItem.remediationMeta.unitId)?.title)}
      fontScalePercent={fontScalePercent}
      interactionRef={remediationDeck.interactionRef ?? fallbackInteractionRef}
      editingQuestion={false}
      savingEdit={false}
      comboScopeKey={comboScopeKey}
      onSaveEdit={onSaveEdit}
      onCancelEdit={onCancelEdit}
      onStateChange={(updater) => remediationDeck.onUpdateState(currentItem.id, updater)}
      onResetAnswer={() => remediationDeck.onUpdateState(currentItem.id, () => ({}))}
      onChoiceResolve={(optionId, isCorrect) => {
        const selectedIds = Array.isArray(optionId) ? optionId : [optionId]
        remediationDeck.onUpdateState(currentItem.id, (prev) => ({
          ...prev,
          selectedOptionId: selectedIds[0],
          selectedOptionIds: selectedIds,
          resolved: true,
          correct: isCorrect,
        }))
      }}
      onShortAnswerSubmit={() => {
        remediationDeck.onUpdateState(currentItem.id, (prev) => ({
          ...prev,
          shortAnswerSubmitted: true,
          resolved: true,
        }))
      }}
      getDurationMs={getDurationMs}
      onToggleMark={() => undefined}
      onSwipeNext={() => onMoveBy(1)}
      onSwipePrev={() => onMoveBy(-1)}
      onFinish={remediationFinish.onClick}
      finishLabel={remediationFinish.label}
      latestReceipt={activeReceipt}
      onStartNextRound={() => {
        remediationDeck.onStartNextRound()
        remediationDeck.onImportOpenChange(true)
      }}
      isTempAi
      isCollectedAi={currentItem.remediationMeta.savedQuestionId != null}
      collectingAi={remediationDeck.collectingId === currentItem.id}
      onCollectAi={() => remediationDeck.onCollectItem(currentItem)}
      topNoticeSlot={
        diagnosisEntries.length > 0 || roundFinished ? (
          <div className="space-y-2">
            {diagnosisEntries.length > 0 ? (
              <QuizDiagnosisMemoryStrip
                entries={diagnosisEntries}
                onUpdateEntry={onUpdateDiagnosis}
                onRemoveEntry={onRemoveDiagnosis}
                compact
              />
            ) : null}
            {roundFinished ? (
              <PwaRemediationClosureNotice
                activeRoundNumber={remediationDeck.activeRoundNumber}
                items={items}
                states={states}
                wrongCount={wrongCount}
                batchLocked={remediationDeck.batchLocked}
                activeBatchSummary={remediationDeck.activeBatchSummary}
                onSelectMain={onSelectMain}
                onStartNextRound={() => {
                  remediationDeck.onStartNextRound()
                  remediationDeck.onImportOpenChange(true)
                }}
                onResolveBatch={remediationDeck.onResolveBatch}
                onOpenNextBatch={remediationDeck.onOpenNextBatch}
              />
            ) : null}
          </div>
        ) : undefined
      }
    />
  )
}
