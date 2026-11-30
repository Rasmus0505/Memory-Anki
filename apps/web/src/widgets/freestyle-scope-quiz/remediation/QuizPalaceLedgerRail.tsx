import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpToLine,
  Check,
  ChevronRight,
  Flag,
  History,
  LoaderCircle,
  PanelRightClose,
  PanelRightOpen,
  Trash2,
  Zap,
} from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { UnitPreviewCoverage } from './previewModel'
import { getSelectableLedgerUnitIds, LedgerSelectionCheckbox, QuizLedgerPalaceSection } from './QuizLedgerPalaceSection'
import { isQuizMapUnitPassed, quizMapPassedCount } from './unitStatusModel'
import type {
  LiveQuizTelemetry,
  PalaceLiveSnapshot,
  UnitLiveSnapshot,
} from './unitStatusModel'
import type { QuizFlowTrack } from './useRemediationSession'

interface LedgerChapterGroup {
  key: string
  name: string
  palaces: PalaceLiveSnapshot[]
}

interface LedgerSubjectGroup {
  key: string
  name: string
  color?: string | null
  chapters: LedgerChapterGroup[]
  palaces: PalaceLiveSnapshot[]
}

function groupPalacesByHierarchy(palaces: readonly PalaceLiveSnapshot[]): {
  hasHierarchy: boolean
  subjects: LedgerSubjectGroup[]
} {
  const hasHierarchy = palaces.some((p) => Boolean(p.subjectName || p.chapterName))
  if (!hasHierarchy) {
    return { hasHierarchy: false, subjects: [] }
  }

  const subjectMap = new Map<string, LedgerSubjectGroup & { chapterMap: Map<string, LedgerChapterGroup> }>()
  for (const palace of palaces) {
    const subjectKey = palace.subjectId != null
      ? `s:${palace.subjectId}`
      : palace.subjectName
        ? `sn:${palace.subjectName}`
        : 's:none'
    const subjectName = palace.subjectName || '未分类学科'
    let subjectGroup = subjectMap.get(subjectKey)
    if (!subjectGroup) {
      subjectGroup = {
        key: subjectKey,
        name: subjectName,
        color: palace.subjectColor ?? null,
        chapters: [],
        palaces: [],
        chapterMap: new Map(),
      }
      subjectMap.set(subjectKey, subjectGroup)
    }
    subjectGroup.palaces.push(palace)

    const chapterKey = palace.chapterId != null
      ? `${subjectKey}|c:${palace.chapterId}`
      : palace.chapterName
        ? `${subjectKey}|cn:${palace.chapterName}`
        : `${subjectKey}|c:none`
    const chapterName = palace.chapterName || '未分章节'
    let chapterGroup = subjectGroup.chapterMap.get(chapterKey)
    if (!chapterGroup) {
      chapterGroup = {
        key: chapterKey,
        name: chapterName,
        palaces: [],
      }
      subjectGroup.chapterMap.set(chapterKey, chapterGroup)
      subjectGroup.chapters.push(chapterGroup)
    }
    chapterGroup.palaces.push(palace)
  }

  return {
    hasHierarchy: true,
    subjects: [...subjectMap.values()].map(({ chapterMap: _, ...rest }) => rest),
  }
}

export function QuizPalaceLedgerRail({
  telemetry,
  activeTrack = 'main',
  isHistory = false,
  mainAnswered = 0,
  batchLocked = false,
  batchPendingCount = 0,
  activeUnitId,
  flashedUnitIds,
  hasSyncRatings = false,
  autoSync = false,
  autoSyncing = false,
  onAutoSyncChange,
  onOpenSyncRatings,
  onRetryUnsavedRatings,
  prioritizeWrong = false,
  onPrioritizeWrongChange,
  onOpenEndRound,
  onOpenClearAi,
  pendingArchiveCount = 0,
  onOpenHistory,
  historyLabel,
  selectionMode = 'none',
  selectedUnitIds,
  batchQuestionCount,
  onClearBatchSelection,
  previewCoverageByUnit,
  onToggleUnitSelect,
  onTogglePalaceSelect,
  onPreviewPalace,
  onSupplementPalace,
  onJumpToUnit,
  onPassUnit,
  onUndoUnit,
  onDeferUnit,
  onSkipNoQuestionUnit,
  onPassPalace,
  onSkipPalaceQuiz,
  collapsed: controlledCollapsed,
  onCollapsedChange,
  mobileOpen = false,
  onMobileClose,
  disabled = false,
}: {
  telemetry: LiveQuizTelemetry
  activeTrack?: QuizFlowTrack
  isHistory?: boolean
  mainAnswered?: number
  batchLocked?: boolean
  batchPendingCount?: number
  activeUnitId?: string | null
  flashedUnitIds?: ReadonlySet<string>
  hasSyncRatings?: boolean
  autoSync?: boolean
  autoSyncing?: boolean
  onAutoSyncChange?: (next: boolean) => void
  onOpenSyncRatings?: () => void
  onRetryUnsavedRatings?: () => void
  prioritizeWrong?: boolean
  onPrioritizeWrongChange?: (enabled: boolean) => void
  onOpenEndRound?: () => void
  onOpenClearAi: () => void
  pendingArchiveCount?: number
  onOpenHistory?: () => void
  historyLabel?: string
  selectionMode?: 'none' | 'batch' | 'preview' | 'remediation'
  selectedUnitIds?: ReadonlySet<string>
  batchQuestionCount?: number
  onClearBatchSelection?: () => void
  previewCoverageByUnit?: ReadonlyMap<string, UnitPreviewCoverage>
  onToggleUnitSelect?: (unitId: string) => void
  onTogglePalaceSelect?: (unitIds: readonly string[]) => void
  onPreviewPalace?: (palace: PalaceLiveSnapshot) => void
  onSupplementPalace?: (palace: PalaceLiveSnapshot) => void
  onJumpToUnit?: (unit: UnitLiveSnapshot) => void
  onPassUnit?: (unit: UnitLiveSnapshot) => void
  onUndoUnit?: (unit: UnitLiveSnapshot) => void
  onDeferUnit?: (unit: UnitLiveSnapshot, deferred: boolean) => void
  onSkipNoQuestionUnit?: (unit: UnitLiveSnapshot) => void
  onPassPalace?: (palace: PalaceLiveSnapshot) => void
  onSkipPalaceQuiz?: (palace: PalaceLiveSnapshot) => void
  collapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  mobileOpen?: boolean
  onMobileClose?: () => void
  disabled?: boolean
}) {
  const [localCollapsed, setLocalCollapsed] = useState(false)
  const collapsed = controlledCollapsed ?? localCollapsed
  const setCollapsed = onCollapsedChange ?? setLocalCollapsed
  const [closedPalaces, setClosedPalaces] = useState<Set<number>>(() => new Set())
  const [closedSubjects, setClosedSubjects] = useState<Set<string>>(() => new Set())
  const [closedChapters, setClosedChapters] = useState<Set<string>>(() => new Set())
  const [localSelectedUnitIds, setLocalSelectedUnitIds] = useState<Set<string>>(() => new Set())
  const [showClearedGroup, setShowClearedGroup] = useState(false)

  const activePalaceId = telemetry.unitById.get(activeUnitId ?? '')?.palaceId
  useEffect(() => {
    if (activePalaceId == null) return
    setClosedPalaces((previous) => new Set([...previous].filter((id) => id !== activePalaceId)))
    setClosedSubjects(new Set())
    setClosedChapters(new Set())
    setShowClearedGroup(true)
  }, [activeUnitId, activePalaceId])

  const isControlledSelection = selectionMode !== 'none'
  const effectiveSelectedUnitIds = isControlledSelection ? selectedUnitIds : localSelectedUnitIds

  const handleToggleUnitSelect = (unitId: string) => {
    if (isControlledSelection) {
      onToggleUnitSelect?.(unitId)
      return
    }
    setLocalSelectedUnitIds((prev) => {
      const next = new Set(prev)
      if (next.has(unitId)) next.delete(unitId)
      else next.add(unitId)
      return next
    })
  }

  const handleToggleGroupSelect = (unitIds: readonly string[]) => {
    if (unitIds.length === 0) return
    if (isControlledSelection) {
      onTogglePalaceSelect?.(unitIds)
      return
    }
    setLocalSelectedUnitIds((prev) => {
      const allSelected = unitIds.every((id) => prev.has(id))
      const next = new Set(prev)
      if (allSelected) {
        for (const id of unitIds) next.delete(id)
      } else {
        for (const id of unitIds) next.add(id)
      }
      return next
    })
  }

  const toggleSubjectOpen = (key: string) => {
    setClosedSubjects((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleChapterOpen = (key: string) => {
    setClosedChapters((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const hasScheduleTracking = !isHistory && hasSyncRatings
  const summary = telemetry.roundSummary

  const { activePalaces, clearedPalaces, clearedUnitCount } = useMemo(() => {
    const active: PalaceLiveSnapshot[] = []
    const cleared: PalaceLiveSnapshot[] = []
    for (const palace of telemetry.palaces) {
      const done = quizMapPassedCount(palace, hasScheduleTracking) === palace.totalUnitCount
      if (done) cleared.push(palace)
      else active.push(palace)
    }
    return {
      activePalaces: active,
      clearedPalaces: cleared,
      clearedUnitCount: cleared.reduce((acc, p) => acc + p.totalUnitCount, 0),
    }
  }, [hasScheduleTracking, telemetry.palaces])

  // A subject/chapter has one selection scope, even when its palaces have different progress.
  const hierarchy = useMemo(() => groupPalacesByHierarchy(telemetry.palaces), [telemetry.palaces])
  const clearedPalaceIds = new Set(clearedPalaces.map((palace) => palace.palaceId))
  const showClearedPalaces = activePalaces.length === 0 || showClearedGroup
  const isVisiblePalace = (palace: PalaceLiveSnapshot) => showClearedPalaces || !clearedPalaceIds.has(palace.palaceId)

  const hasRoundContext = telemetry.units.length > 0 || Boolean(onOpenHistory) || Boolean(onOpenEndRound)
  if (!hasRoundContext) return null

  const passedTotal = telemetry.units.filter((unit) => isQuizMapUnitPassed(unit, hasScheduleTracking)).length
  const totalUnits = summary.totalUnits
  const denom = Math.max(1, totalUnits)
  const passedPct = Math.round((passedTotal / denom) * 100)
  const weakPct = Math.round(((hasScheduleTracking ? summary.syncedWeakUnits : summary.weakUnits) / denom) * 100)
  const draftPct = hasScheduleTracking ? Math.round((summary.unsyncedReadyUnits / denom) * 100) : 0

  const togglePalaceOpen = (palaceId: number) => {
    setClosedPalaces((prev) => {
      const next = new Set(prev)
      if (next.has(palaceId)) next.delete(palaceId)
      else next.add(palaceId)
      return next
    })
  }

  if (collapsed && !mobileOpen) {
    return (
      <aside
        data-testid="quiz-palace-ledger-rail"
        className="hidden lg:flex w-11 shrink-0 flex-col items-center justify-between border-l border-border/70 bg-card/45 py-2.5 px-1"
      >
        <div className="flex flex-col items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label="展开本轮面板"
            title="展开本轮面板"
            onClick={() => setCollapsed(false)}
          >
            <PanelRightOpen className="size-4" />
          </Button>
          {totalUnits > 0 ? (
            <span className="font-mono text-[10.5px] font-medium tabular-nums text-muted-foreground">
              {passedTotal}/{totalUnits}
            </span>
          ) : null}
          {summary.weakUnits > 0 ? (
            <span
              className="inline-flex size-5 items-center justify-center rounded-full bg-mark-soft font-mono text-[10px] font-semibold text-mark"
              title={`待攻坚 ${summary.weakUnits}`}
            >
              {summary.weakUnits}
            </span>
          ) : null}
        </div>
        {!isHistory && onOpenEndRound ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 text-muted-foreground hover:text-foreground"
            aria-label="结束本轮"
            title="结束本轮"
            disabled={disabled}
            onClick={onOpenEndRound}
          >
            <Flag className="size-4" />
          </Button>
        ) : null}
      </aside>
    )
  }

  const railTitle = isHistory
    ? '历史章节'
    : selectionMode === 'preview'
      ? '圈选预习范围'
      : selectionMode === 'remediation'
        ? '圈选补漏单元'
        : '章节地图'

  const historyButtonText = historyLabel
    ?? (pendingArchiveCount > 0 ? `历史 · ${pendingArchiveCount}` : '历史')

  const renderPalaceSection = (palace: PalaceLiveSnapshot) => (
    <QuizLedgerPalaceSection
      key={palace.palaceId}
      palace={palace}
      isOpen={!closedPalaces.has(palace.palaceId)}
      onToggleOpen={() => togglePalaceOpen(palace.palaceId)}
      activeUnitId={activeUnitId}
      flashedUnitIds={flashedUnitIds}
      hasScheduleTracking={hasScheduleTracking}
      isHistory={isHistory}
      disabled={disabled}
      selectionMode={selectionMode}
      selectedUnitIds={effectiveSelectedUnitIds}
      previewCoverageByUnit={previewCoverageByUnit}
      onToggleUnitSelect={!isControlledSelection || onToggleUnitSelect ? handleToggleUnitSelect : undefined}
      onTogglePalaceSelect={!isControlledSelection || onTogglePalaceSelect ? handleToggleGroupSelect : undefined}
      onPreviewPalace={onPreviewPalace}
      onSupplementPalace={onSupplementPalace}
      onJumpToUnit={onJumpToUnit}
      onPassUnit={onPassUnit}
      onUndoUnit={onUndoUnit}
      onDeferUnit={onDeferUnit}
      onSkipNoQuestionUnit={onSkipNoQuestionUnit}
      onPassPalace={onPassPalace}
      onSkipPalaceQuiz={onSkipPalaceQuiz}
    />
  )

  const renderHierarchy = () => hierarchy.subjects.filter((subject) => subject.palaces.some(isVisiblePalace)).map((subject) => {
    const subjectOpen = !closedSubjects.has(subject.key)
    const subjectSelectableIds = getSelectableLedgerUnitIds(subject.palaces.flatMap((palace) => palace.units), selectionMode)
    const subjectPassed = subject.palaces.reduce(
      (acc, p) => acc + quizMapPassedCount(p, hasScheduleTracking),
      0,
    )
    const subjectTotal = subject.palaces.reduce((acc, p) => acc + p.totalUnitCount, 0)

    return (
      <div key={subject.key} className="border-b border-border/70 py-1.5 last:border-b-0">
        <div className="flex items-center gap-1">
          {!isHistory && (!isControlledSelection || onTogglePalaceSelect) ? (
            <LedgerSelectionCheckbox
              label={`选择学科 ${subject.name}`}
              unitIds={subjectSelectableIds}
              selectedUnitIds={effectiveSelectedUnitIds}
              disabled={disabled}
              onToggle={handleToggleGroupSelect}
            />
          ) : null}
          <button
            type="button"
            aria-expanded={subjectOpen}
            onClick={() => toggleSubjectOpen(subject.key)}
            className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md px-1 py-1 text-left text-xs font-semibold text-foreground hover:bg-muted/50"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <ChevronRight
                className={cn(
                  'size-3.5 shrink-0 text-muted-foreground transition-transform',
                  subjectOpen && 'rotate-90',
                )}
              />
              {subject.color ? (
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: subject.color }}
                  aria-hidden="true"
                />
              ) : null}
              <span className="truncate" title={subject.name}>
                {subject.name}
              </span>
            </span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {subjectPassed}/{subjectTotal}
            </span>
          </button>
        </div>

        {subjectOpen ? (
          <div className="mt-0.5 ml-2 border-l border-border/60 pl-2">
            {subject.chapters.filter((chapter) => chapter.palaces.some(isVisiblePalace)).map((chapter) => {
              const chapterOpen = !closedChapters.has(chapter.key)
              const chapterSelectableIds = getSelectableLedgerUnitIds(chapter.palaces.flatMap((palace) => palace.units), selectionMode)
              const chapterPassed = chapter.palaces.reduce(
                (acc, p) => acc + quizMapPassedCount(p, hasScheduleTracking),
                0,
              )
              const chapterTotal = chapter.palaces.reduce((acc, p) => acc + p.totalUnitCount, 0)

              return (
                <div key={chapter.key} className="py-1">
                  <div className="flex items-center gap-1">
                    {!isHistory && (!isControlledSelection || onTogglePalaceSelect) ? (
                      <LedgerSelectionCheckbox
                        label={`选择章节 ${chapter.name}`}
                        unitIds={chapterSelectableIds}
                        selectedUnitIds={effectiveSelectedUnitIds}
                        disabled={disabled}
                        onToggle={handleToggleGroupSelect}
                      />
                    ) : null}
                    <button
                      type="button"
                      aria-expanded={chapterOpen}
                      onClick={() => toggleChapterOpen(chapter.key)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md px-1 py-0.5 text-left text-[11.5px] font-medium text-muted-foreground hover:bg-muted/45 hover:text-foreground"
                    >
                      <span className="flex min-w-0 items-center gap-1">
                        <ChevronRight
                          className={cn(
                            'size-3 shrink-0 text-muted-foreground transition-transform',
                            chapterOpen && 'rotate-90',
                          )}
                        />
                        <span className="truncate" title={chapter.name}>
                          {chapter.name}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                        {chapterPassed}/{chapterTotal}
                      </span>
                    </button>
                  </div>

                  {chapterOpen ? (
                    <div className="ml-2 border-l border-border/50 pl-1.5">
                      {chapter.palaces.filter(isVisiblePalace).map(renderPalaceSection)}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : null}
      </div>
    )
  })

  return (
    <aside
      data-testid="quiz-palace-ledger-rail"
      className={cn(
        'w-[312px] shrink-0 flex-col overflow-hidden border-l border-border/70 bg-card/95 lg:bg-card/45',
        mobileOpen
          ? 'fixed inset-y-0 right-0 z-40 flex shadow-xl lg:static lg:z-auto lg:shadow-none'
          : 'hidden lg:flex',
      )}
    >
      {/* Band 1 · 本轮账本总览 */}
      <div className="shrink-0 space-y-2.5 border-b border-border/70 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className={cn(
            'text-xs font-semibold',
            selectionMode === 'preview'
              ? 'text-preview-accent'
              : selectionMode === 'remediation'
                ? 'text-ai-accent'
                : 'text-foreground',
          )}>
            {railTitle}
          </span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 shrink-0 text-muted-foreground"
            aria-label="收起本轮面板"
            title="收起本轮面板"
            onClick={() => {
              if (mobileOpen && onMobileClose) onMobileClose()
              else setCollapsed(true)
            }}
          >
            <PanelRightClose className="size-3.5" />
          </Button>
        </div>

        {totalUnits > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-end justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <span className="ma-figure text-2xl font-semibold text-foreground">
                  {passedTotal}
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  / {totalUnits} 单元
                </span>
              </div>
              <div className="text-right">
                {summary.weakUnits > 0 ? (
                  <div className="flex items-baseline gap-1">
                    <span className="text-[11px] text-muted-foreground">待补</span>
                    <span className="ma-figure text-xl font-semibold text-mark">
                      {summary.weakUnits}
                    </span>
                  </div>
                ) : hasScheduleTracking && summary.unsyncedReadyUnits > 0 ? (
                  <div className="flex items-baseline gap-1">
                    <span className="text-[11px] text-muted-foreground">待入期</span>
                    <span className="ma-figure text-xl font-semibold text-warning-strong">
                      {summary.unsyncedReadyUnits}
                    </span>
                  </div>
                ) : passedTotal === totalUnits ? (
                  <div className="flex items-center gap-1 text-xs font-semibold text-success-strong">
                    <Check className="size-3.5" />
                    全部过关
                  </div>
                ) : (
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    余 {Math.max(0, totalUnits - passedTotal)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {passedPct > 0 ? (
                <div className="h-full bg-success transition-all" style={{ width: `${passedPct}%` }} />
              ) : null}
              {weakPct > 0 ? (
                <div className="h-full bg-mark transition-all" style={{ width: `${weakPct}%` }} />
              ) : null}
              {draftPct > 0 ? (
                <div className="h-full bg-primary/45 transition-all" style={{ width: `${draftPct}%` }} />
              ) : null}
            </div>
          </div>
        ) : null}

        {!isHistory && activeTrack !== 'preview' && (hasScheduleTracking || onPrioritizeWrongChange) ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {hasScheduleTracking && onAutoSyncChange ? (
              <button
                type="button"
                aria-label="自动评分"
                aria-pressed={autoSync}
                disabled={disabled}
                onClick={() => onAutoSyncChange(!autoSync)}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium transition-colors disabled:opacity-50',
                  autoSync
                    ? 'border-primary/40 bg-primary-soft text-primary'
                    : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {autoSyncing ? <LoaderCircle className="size-3 animate-spin" /> : <Zap className="size-3" />}
                自动入排期
              </button>
            ) : null}
            {onPrioritizeWrongChange ? (
              <button
                type="button"
                aria-label="错题优先"
                aria-pressed={prioritizeWrong}
                disabled={disabled}
                onClick={() => onPrioritizeWrongChange(!prioritizeWrong)}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium transition-colors disabled:opacity-50',
                  prioritizeWrong
                    ? 'border-primary/40 bg-primary-soft text-primary'
                    : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                <ArrowUpToLine className="size-3" />
                错题优先
              </button>
            ) : null}
            {hasScheduleTracking && summary.failedSyncUnits > 0 && onRetryUnsavedRatings ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onRetryUnsavedRatings}
                className="ml-auto inline-flex h-7 items-center rounded-md border border-mark/40 bg-mark-soft px-2 text-[11.5px] font-medium text-mark hover:bg-mark-soft/80"
              >
                重试保存 ({summary.failedSyncUnits})
              </button>
            ) : hasScheduleTracking && onOpenSyncRatings && (summary.unsyncedReadyUnits > 0 || mainAnswered > 0) ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onOpenSyncRatings}
                className={cn(
                  'ml-auto inline-flex h-7 items-center rounded-md border px-2 text-[11.5px] font-medium disabled:opacity-50',
                  summary.unsyncedReadyUnits > 0
                    ? 'border-primary/40 bg-primary text-primary-foreground hover:opacity-90'
                    : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {summary.unsyncedReadyUnits > 0 ? `写入排期 (${summary.unsyncedReadyUnits})` : '调整评分'}
              </button>
            ) : null}
          </div>
        ) : null}

        {!isHistory && selectionMode === 'batch' && (effectiveSelectedUnitIds?.size ?? 0) > 0 ? (
          <div
            data-testid="ledger-batch-scope-bar"
            className="flex items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary-soft/60 px-2.5 py-1 text-[11.5px]"
          >
            <span className="min-w-0 truncate font-medium text-primary tabular-nums">
              {batchQuestionCount != null
                ? `本批 ${batchQuestionCount} 题`
                : `已选 ${effectiveSelectedUnitIds?.size ?? 0} 单元`}
            </span>
            {onClearBatchSelection ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onClearBatchSelection}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/15 disabled:opacity-40"
              >
                全部题目
              </button>
            ) : null}
          </div>
        ) : null}

        {!isHistory && activeTrack === 'remediation' && batchLocked && batchPendingCount > 0 ? (
          <div className="rounded-md border border-warning/35 bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning-strong">
            当前批次锁定 · 剩 {batchPendingCount} 原题
          </div>
        ) : null}
      </div>

      {/* Band 2 · 宫殿与单元地图（进度 + 选区合一） */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-1">
        {hierarchy.hasHierarchy ? renderHierarchy() : activePalaces.map(renderPalaceSection)}

        {clearedPalaces.length > 0 ? (
          <div className={cn(activePalaces.length > 0 && 'mt-1')}>
            {activePalaces.length > 0 ? (
              <button
                type="button"
                aria-expanded={showClearedGroup}
                onClick={() => setShowClearedGroup((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-2 text-left text-[11.5px] font-medium text-success-strong hover:bg-muted/40"
              >
                <span className="flex items-center gap-1">
                  <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', showClearedGroup && 'rotate-90')} />
                  <span>已全部通关</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {clearedPalaces.length} 宫殿 · {clearedUnitCount} 单元
                </span>
              </button>
            ) : null}

            {!hierarchy.hasHierarchy && showClearedPalaces ? clearedPalaces.map(renderPalaceSection) : null}
          </div>
        ) : null}
      </div>

      {/* Band 3 · 本轮闭环底栏（唯一收口主动作 + 低频工具行） */}
      <div className="shrink-0 space-y-2 border-t border-border/70 bg-card/75 px-3 py-2.5">
        {isHistory ? (
          onOpenHistory ? (
            <Button type="button" size="sm" variant="outline" className="h-8 w-full text-xs" onClick={onOpenHistory}>
              {historyLabel ?? '切换历史'}
            </Button>
          ) : null
        ) : (
          <>
            {onOpenEndRound ? (
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                className="h-8 w-full gap-1.5 text-xs"
                onClick={onOpenEndRound}
              >
                <Flag className="size-3.5" />
                结束本轮
              </Button>
            ) : null}

            <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
              {onOpenHistory ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onOpenHistory}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
                >
                  <History className="size-3" />
                  {historyButtonText}
                </button>
              ) : null}
              <button
                type="button"
                disabled={disabled}
                onClick={onOpenClearAi}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
              >
                <Trash2 className="size-3" />
                清 AI 题
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}
