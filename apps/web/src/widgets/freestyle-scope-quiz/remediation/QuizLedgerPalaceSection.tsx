import { ChevronRight, LoaderCircle, MoreHorizontal } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/components/ui/dropdown-menu'
import { cn } from '@/shared/lib/utils'
import type { UnitPreviewCoverage } from './previewModel'
import {
  formatAckedScheduleLabel,
  ratingShortLabel,
  quizMapPassedCount,
  type PalaceLiveSnapshot,
  type UnitLiveSnapshot,
} from './unitStatusModel'

export function unitLedgerStatusLabel(
  unit: UnitLiveSnapshot,
  hasScheduleTracking: boolean,
): { text: string; toneClass: string } {
  if (unit.syncState === 'saving') {
    return { text: '写入中…', toneClass: 'text-muted-foreground' }
  }
  if (unit.syncState === 'failed') {
    return { text: '未保存', toneClass: 'text-mark font-medium' }
  }
  const interval = formatAckedScheduleLabel(unit.ackedSchedule)
  const suffix = interval ? ` · ${interval}` : ''

  if (unit.syncState === 'synced' && unit.syncedRating != null) {
    const grade = ratingShortLabel(unit.syncedRating)
    if (unit.syncedRating === 3 || unit.syncedRating === 4) {
      if (unit.finalizedBy === 'remediated') {
        return { text: `R${unit.finalizedRound}翻盘·${grade}${suffix}`, toneClass: 'text-success-strong' }
      }
      if (unit.syncedSource === 'flip') {
        return { text: `翻卡·${grade}${suffix}`, toneClass: 'text-success-strong' }
      }
      return { text: `${grade}${suffix || ' · 已入排期'}`, toneClass: 'text-success-strong' }
    }
    if (unit.phase === 'remediating') {
      return {
        text: `R${unit.remediationRound} ${unit.remediationAnswered}/${unit.remediationTotal}`,
        toneClass: 'text-warning-strong',
      }
    }
    if (unit.disposition === 'deferred_later') {
      return { text: `${grade} · 留后`, toneClass: 'text-warning-strong' }
    }
    if (unit.syncedSource === 'flip') {
      return { text: `翻卡·${grade}`, toneClass: unit.syncedRating === 2 ? 'text-warning-strong' : 'text-mark' }
    }
    return {
      text: `${grade} · 已入排期`,
      toneClass: unit.syncedRating === 2 ? 'text-warning-strong' : 'text-mark',
    }
  }

  hasScheduleTracking = hasScheduleTracking && Boolean(unit.cardId)
  if (unit.phase === 'final_passed') {
    if (!hasScheduleTracking) {
      return {
        text: unit.finalizedBy === 'remediated' ? `R${unit.finalizedRound}翻盘·记得` : '记得',
        toneClass: 'text-success-strong',
      }
    }
    return { text: '全对 · 未入排期', toneClass: 'text-success-strong' }
  }
  if (unit.disposition === 'deferred_later') {
    return { text: '留后待补', toneClass: 'text-warning-strong' }
  }
  if (unit.phase === 'remediating') {
    return {
      text: `R${unit.remediationRound} ${unit.remediationAnswered}/${unit.remediationTotal}`,
      toneClass: 'text-warning-strong',
    }
  }
  if (unit.phase === 'weak_pending') {
    const grade = unit.effectiveRating === 2 ? '困难' : '忘记'
    return {
      text: hasScheduleTracking ? `${grade} · 未入排期` : grade,
      toneClass: unit.effectiveRating === 2 ? 'text-warning-strong' : 'text-mark',
    }
  }
  if (unit.phase === 'in_progress') {
    const left = Math.max(1, unit.mainTotal - unit.mainAnswered)
    return { text: `差 ${left} 题`, toneClass: 'text-muted-foreground' }
  }
  if (unit.phase === 'no_questions') {
    return { text: '无题', toneClass: 'text-muted-foreground' }
  }
  return { text: `${unit.mainTotal} 题`, toneClass: 'text-muted-foreground' }
}

export function UnitScheduleDot({ unit }: { unit: UnitLiveSnapshot }) {
  if (unit.syncState === 'saving') {
    return <LoaderCircle className="size-2.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
  }
  if (unit.syncState === 'failed') {
    return <span className="size-2 shrink-0 rounded-full bg-mark" title="排期未保存" aria-hidden="true" />
  }
  if (unit.syncState === 'synced' && unit.syncedRating != null) {
    const passed = unit.syncedRating === 3 || unit.syncedRating === 4
    const tone = passed ? 'bg-success' : unit.syncedRating === 2 ? 'bg-warning' : 'bg-mark'
    return <span className={cn('size-2 shrink-0 rounded-full', tone)} title="已写入宫殿排期" aria-hidden="true" />
  }
  const ringTone =
    unit.phase === 'final_passed'
      ? 'border-success'
      : unit.phase === 'weak_pending' || unit.phase === 'remediating'
        ? 'border-mark'
        : 'border-muted-foreground/50'
  return (
    <span
      className={cn('size-2 shrink-0 rounded-full border-[1.5px] bg-transparent', ringTone)}
      title="尚未改动宫殿排期"
      aria-hidden="true"
    />
  )
}

function UnitQuestionMeta({ unit }: { unit: UnitLiveSnapshot }) {
  if (!unit.hasQuestions) return null
  if (unit.mainWrong > 0) {
    return (
      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-mark/85">
        {unit.mainTotal}题·错{unit.mainWrong}
      </span>
    )
  }
  if (unit.mainAnswered > 0 && unit.mainAnswered < unit.mainTotal) {
    return (
      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-muted-foreground">
        {unit.mainAnswered}/{unit.mainTotal}
      </span>
    )
  }
  return null
}

export function getSelectableLedgerUnitIds(
  units: readonly UnitLiveSnapshot[],
  selectionMode: 'none' | 'batch' | 'preview' | 'remediation',
): string[] {
  return units
    .filter((unit) => selectionMode !== 'remediation' || unit.phase === 'weak_pending' || unit.phase === 'remediating')
    .map((unit) => unit.unitId)
}

export function LedgerSelectionCheckbox({
  label, unitIds, selectedUnitIds, disabled, onToggle,
}: {
  label: string
  unitIds: readonly string[]
  selectedUnitIds?: ReadonlySet<string>
  disabled: boolean
  onToggle: (unitIds: readonly string[]) => void
}) {
  if (unitIds.length === 0) return null
  const allSelected = unitIds.every((id) => selectedUnitIds?.has(id))
  const someSelected = unitIds.some((id) => selectedUnitIds?.has(id))
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={allSelected}
      ref={(element) => {
        if (element) element.indeterminate = !allSelected && someSelected
      }}
      disabled={disabled}
      onChange={() => onToggle(unitIds)}
      className="ml-0.5 size-3.5 shrink-0 cursor-pointer accent-primary"
    />
  )
}

export function QuizLedgerPalaceSection({
  palace,
  isOpen,
  onToggleOpen,
  activeUnitId,
  flashedUnitIds,
  hasScheduleTracking,
  isHistory,
  disabled,
  selectionMode = 'none',
  selectedUnitIds,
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
}: {
  palace: PalaceLiveSnapshot
  isOpen: boolean
  onToggleOpen: () => void
  activeUnitId?: string | null
  flashedUnitIds?: ReadonlySet<string>
  hasScheduleTracking: boolean
  isHistory: boolean
  disabled: boolean
  selectionMode?: 'none' | 'batch' | 'preview' | 'remediation'
  selectedUnitIds?: ReadonlySet<string>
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
}) {
  const passedCount = quizMapPassedCount(palace, hasScheduleTracking)
  const canPassPalace = !isHistory && Boolean(onPassPalace) && palace.units.some((unit) => Boolean(unit.cardId)) && !palace.scheduleCleared
  const canSkipPalace = !isHistory && Boolean(onSkipPalaceQuiz) && palace.units.some((u) => u.hasQuestions)
  const canPreviewPalace = !isHistory && Boolean(onPreviewPalace) && palace.units.length > 0
  const canSupplementPalace = !isHistory && Boolean(onSupplementPalace) && palace.palaceId > 0
  const hasPalaceMenu = canPreviewPalace || canSupplementPalace || canPassPalace || canSkipPalace

  const palaceMenu = hasPalaceMenu ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${palace.title} 宫殿操作`}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {canPreviewPalace ? (
          <DropdownMenuItem onSelect={() => onPreviewPalace?.(palace)}>
            先预习本章
          </DropdownMenuItem>
        ) : null}
        {canSupplementPalace ? (
          <DropdownMenuItem onSelect={() => onSupplementPalace?.(palace)}>
            补充题目
          </DropdownMenuItem>
        ) : null}
        {canPassPalace ? (
          <DropdownMenuItem onSelect={() => onPassPalace?.(palace)}>
            本宫全标掌握（改排期）
          </DropdownMenuItem>
        ) : null}
        {canSkipPalace ? (
          <DropdownMenuItem onSelect={() => onSkipPalaceQuiz?.(palace)}>
            移出本轮做题（不改排期）
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null

  const singleUnit = palace.units.length === 1

  const isDedicatedSelection = selectionMode === 'preview' || selectionMode === 'remediation'
  const palaceSelectableIds = getSelectableLedgerUnitIds(palace.units, selectionMode)
  const renderUnit = (unit: UnitLiveSnapshot) => {
    const displayTitle = singleUnit && unit.title && unit.title !== palace.title
      ? `${palace.title} · ${unit.title}`
      : singleUnit ? palace.title : unit.title
    const status = unitLedgerStatusLabel(unit, hasScheduleTracking)
    const active = unit.unitId === activeUnitId
    const flashed = flashedUnitIds?.has(unit.unitId)
    const isWeak = unit.phase === 'weak_pending' || unit.phase === 'remediating'
    const isNoQuestions = unit.phase === 'no_questions'
    const isDeferred = unit.disposition === 'deferred_later'
    const isManualSkipped = unit.finalizedBy === 'skipped'
    const canJump = unit.hasQuestions && Boolean(onJumpToUnit) && !disabled
    const cov = previewCoverageByUnit?.get(unit.unitId)
    const showUnitCheckbox =
      !isHistory && Boolean(onToggleUnitSelect) && (
        selectionMode === 'none'
        || selectionMode === 'batch'
        || selectionMode === 'preview'
        || (selectionMode === 'remediation' && isWeak)
      )
    const unitChecked = Boolean(selectedUnitIds?.has(unit.unitId))

    const showActions =
      !isHistory && (selectionMode === 'none' || selectionMode === 'batch') && (
        (isWeak && (Boolean(onPassUnit) || Boolean(onDeferUnit)))
        || (isNoQuestions && (Boolean(onPassUnit) || Boolean(onSkipNoQuestionUnit)))
        || (isManualSkipped && Boolean(onUndoUnit))
      )

    return (
      <div
        key={unit.unitId}
        className={cn(
          'rounded-md border-l-2 border-l-transparent transition-colors',
          singleUnit ? 'px-1.5 py-1' : 'px-2 py-1.5',
          active && 'border-l-primary bg-primary-soft/55',
          !active && showUnitCheckbox && unitChecked && (
            selectionMode === 'preview'
              ? 'border-l-preview-accent bg-preview-surface/75'
              : selectionMode === 'remediation'
                ? 'border-l-ai-accent bg-ai-surface/65'
                : 'border-l-primary/70 bg-primary-soft/35'
          ),
          !active && !unitChecked && canJump && 'hover:bg-muted/45',
          flashed && 'ma-ledger-flash',
        )}
      >
        <div className="flex items-center gap-1.5">
          {showUnitCheckbox ? (
            <input
              type="checkbox"
              aria-label={singleUnit ? `选择 ${palace.title}` : `选择单元 ${unit.title}`}
              checked={unitChecked}
              disabled={disabled}
              onChange={() => onToggleUnitSelect?.(unit.unitId)}
              className="size-3.5 shrink-0 cursor-pointer accent-primary"
            />
          ) : null}
          <button
            type="button"
            disabled={isDedicatedSelection && showUnitCheckbox ? disabled : !canJump}
            onClick={() => {
              if (isDedicatedSelection && showUnitCheckbox) {
                onToggleUnitSelect?.(unit.unitId)
              } else if (canJump) {
                onJumpToUnit?.(unit)
              }
            }}
            className={cn(
              'flex min-w-0 flex-1 items-center justify-between gap-2 text-left',
              (isDedicatedSelection && showUnitCheckbox) || canJump ? 'cursor-pointer' : 'cursor-default',
            )}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              <UnitScheduleDot unit={unit} />
              <span className={cn('truncate text-xs text-foreground', singleUnit ? 'font-semibold' : 'font-medium')} title={displayTitle}>
                {displayTitle}
              </span>
              <UnitQuestionMeta unit={unit} />
            </span>
            <span className={cn('shrink-0 text-[11px] tabular-nums', status.toneClass)}>
              {selectionMode === 'preview' && cov && (cov.totalNodes > 0 || cov.questionCount > 0)
                ? (
                  <span className="font-mono text-preview-accent">
                    {cov.totalNodes > 0 ? `${cov.percent}%` : `${cov.questionCount}题`}
                  </span>
                )
                : status.text}
            </span>
          </button>
          {singleUnit ? palaceMenu : null}
        </div>

        {cov && cov.totalNodes > 0 && cov.coveredNodes > 0 ? (
          <div className="mt-1 flex items-center gap-1.5 pl-3.5">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-preview-accent-soft">
              <div
                className="h-full bg-preview-accent transition-all"
                style={{ width: `${cov.percent}%` }}
              />
            </div>
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-preview-accent">
              预习 {cov.coveredNodes}/{cov.totalNodes}
            </span>
          </div>
        ) : null}

        {showActions ? (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-3.5">
            {isManualSkipped && onUndoUnit ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onUndoUnit(unit)}
                className="rounded border border-border/70 bg-background px-2 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                撤销
              </button>
            ) : null}
            {(isWeak || isNoQuestions) && onPassUnit ? (
              <button
                type="button"
                disabled={disabled || unit.syncState === 'saving'}
                onClick={() => onPassUnit(unit)}
                className="rounded border border-border/70 bg-background px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:border-success/50 hover:text-success-strong disabled:opacity-40"
              >
                标掌握
              </button>
            ) : null}
            {isNoQuestions && onSkipNoQuestionUnit ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onSkipNoQuestionUnit(unit)}
                className="rounded border border-border/70 bg-background px-2 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                跳过本轮
              </button>
            ) : null}
            {isWeak && onDeferUnit ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onDeferUnit(unit, !isDeferred)}
                className="rounded border border-border/70 bg-background px-2 py-0.5 text-[10.5px] text-muted-foreground hover:border-warning/50 hover:text-warning-strong disabled:opacity-40"
              >
                {isDeferred ? '恢复补漏' : '留后补'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  if (singleUnit) {
    return (
      <div className="border-b border-border/60 py-1.5 last:border-b-0">
        {renderUnit(palace.units[0])}
      </div>
    )
  }

  return (
    <div className="border-b border-border/60 py-2 last:border-b-0">
      <div className="flex items-center justify-between gap-1">
        {!isHistory && onTogglePalaceSelect ? (
          <LedgerSelectionCheckbox
            label={`选择 ${palace.title}`}
            unitIds={palaceSelectableIds}
            selectedUnitIds={selectedUnitIds}
            disabled={disabled}
            onToggle={onTogglePalaceSelect}
          />
        ) : null}
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md px-1 py-1 text-left text-xs font-semibold text-foreground hover:bg-muted/50"
          aria-expanded={isOpen}
          onClick={onToggleOpen}
        >
          <span className="flex min-w-0 items-center gap-1">
            <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')} />
            <span className="truncate" title={palace.title}>{palace.title}</span>
          </span>
          <span className={cn(
            'shrink-0 font-mono text-[11px] tabular-nums',
            passedCount === palace.totalUnitCount ? 'text-success-strong' : 'text-muted-foreground',
          )}
          >
            {passedCount}/{palace.totalUnitCount}
          </span>
        </button>

        {palaceMenu}
      </div>

      {isOpen ? (
        <div className="mt-1 space-y-0.5 pl-1">
          {palace.units.map(renderUnit)}
        </div>
      ) : null}
    </div>
  )
}
