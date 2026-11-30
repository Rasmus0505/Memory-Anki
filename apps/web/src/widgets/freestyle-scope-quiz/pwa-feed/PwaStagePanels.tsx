import type { ReactNode, RefObject } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { UnitPreviewCoverage } from '../remediation/previewModel'
import { QuizDiagnosisMemoryStrip } from '../remediation/QuizDiagnosisMemoryStrip'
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

  return (
    <PwaQuizSwipeStage
      question={currentItem}
      state={currentState}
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
      onFinish={handleExitToExam}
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
  return (
    <PwaQuizSwipeStage
      question={currentItem}
      state={currentState}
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
      onFinish={() => {
        if (wrongCount > 0) {
          remediationDeck.onStartNextRound()
          remediationDeck.onImportOpenChange(true)
        } else {
          onSelectMain()
        }
      }}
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
