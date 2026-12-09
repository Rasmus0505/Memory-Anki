import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, MoreHorizontal } from 'lucide-react'
import type {
  FreestyleRatingScope,
  UnitRating,
  UnitRatingEffectDto,
} from '@/modules/memory/public'
import {
  palaceRatingEffectLine,
  palaceRatingPreviewLabel,
} from '@/modules/memory/ui/freestyle/model/freestylePalaceRating'
import {
  ratingEffectLabel,
  ratingEffectLines,
  type RatingEffectLines,
} from '@/modules/memory/ui/freestyle/model/ratingEffectLabels'
import { isFreestyleShortcutBlocked } from '@/modules/memory/ui/freestyle/model/freestyleKeyboard'
import { SUPERSEDED_RATING_COPY } from '@/modules/memory/ui/freestyle/model/freestyleRatingCopy'
export type RatingSaveFailure = 'timeout' | 'network' | 'conflict' | 'identity' | 'stale' | 'no_result' | 'prepare' | 'superseded'
import {
  getFreestyleRatingShortcut,
  isFreestyleRemoveFromQueueShortcut,
} from '@/modules/memory/ui/freestyle/model/freestyleRatingShortcut'
import { cn } from '@/shared/lib/utils'
import { showRatingBubble } from './ratingBubble'
import { FreestyleComboChip } from './LazyFreestyleMotion'

export type FreestyleRatingTone = 'again' | 'hard' | 'good' | 'easy'

type RemoveIntent = 'round' | 'permanent'

function scheduleDateLabel(value: string | null | undefined) {
  if (!value) return '未排期'
  const [year, month, day] = value.split('-').map(Number)
  return year && month && day ? `${month}月${day}日` : value
}

export const FREESTYLE_RATINGS: Array<{
  value: UnitRating
  label: string
  tone: FreestyleRatingTone
}> = [
  { value: 1, label: '忘记', tone: 'again' },
  { value: 2, label: '困难', tone: 'hard' },
  { value: 3, label: '记得', tone: 'good' },
  { value: 4, label: '轻松', tone: 'easy' },
]

export function FreestyleRatingBar({
  ratingEffects,
  selectedRating,
  currentIntervalDays = null,
  levelPreview = null,
  manuallyAdjusted = null,
  recordedRating = null,
  busy,
  pendingRating = null,
  pendingClear = false,
  failedRating = null,
  failedFailure = null,
  locked,
  reviewReady,
  hasEncounter,
  canRateWithoutPlan = false,
  actionError,
  assistantCopy = null,
  blockedHint,
  disabledReason = null,
  shortcutsActive,
  ratingScope = 'unit',
  palaceDueCount = 1,
  hintMode = false,
  onRatingScopeChange,
  onRate,
  getRatingDurationMs,
  onRemoveFromQueue,
  onRemovePermanently,
  onDismissError,
}: {
  ratingEffects: UnitRatingEffectDto[]
  selectedRating: UnitRating | null
  /** The unit's booked gap, so a button reads "7天 → 17天". Null hides the arrow. */
  currentIntervalDays?: number | null
  /**
   * Live tier target while the learner drags the memory bar. The button's
   * left-hand gap follows it, so the consequence reads against the real
   * schedule the learner is choosing.
   */
  levelPreview?: { level: number; intervalDays: number; dueDate: string } | null
  /** The tier was set by hand: this occurrence is already scored for the round. */
  manuallyAdjusted?: { level: number; intervalDays: number | null; dueDate: string | null } | null
  /** This-round last rating while the amend glance is still empty. */
  recordedRating?: UnitRating | null
  /** Disables only 移除本队列 and the scope tabs. A pending save never freezes the ratings. */
  busy: boolean
  /** The rating being saved right now. Only a subtle 保存中 hint; never lit as chosen. */
  pendingRating?: UnitRating | null
  /** A clear (re-tap of the chosen grade) is on the wire. */
  pendingClear?: boolean
  /** The rating whose save failed. Shown as 未保存, never as chosen; tapping it retries. */
  failedRating?: UnitRating | null
  /** Why it failed. An attempt superseded by later practice can never be saved. */
  failedFailure?: RatingSaveFailure | null
  locked: boolean
  reviewReady: boolean
  hasEncounter: boolean
  /** The learner can score before the glance plan arrives. Save follows the tap. */
  canRateWithoutPlan?: boolean
  actionError: string | null
  /** Technical detail kept off the card. Shown only as 复制给助手. */
  assistantCopy?: string | null
  /** Why every rating button is unavailable. Without it a disabled bar is silent. */
  disabledReason?: string | null
  /** Why 「下一组」 is unavailable — inline so touch users see it without a toast. */
  blockedHint?: string | null
  /** Only the card under the viewport owns the 1-4 shortcuts. */
  shortcutsActive: boolean
  ratingScope?: FreestyleRatingScope
  palaceDueCount?: number
  /** Yellow hint card: buttons only advance, so never show schedule copy. */
  hintMode?: boolean
  onRatingScopeChange?: (scope: FreestyleRatingScope) => void
  onRate: (rating: UnitRating) => void
  /** Milliseconds since this card became the visible review unit. */
  getRatingDurationMs?: () => number | null
  /**
   * Drop this card from the current round only. First press arms it; the second
   * press calls this. No schedule write.
   */
  onRemoveFromQueue?: () => void
  /** Stop scheduling this unit for good. Two presses, like 移除本队列. */
  onRemovePermanently?: () => void
  onDismissError?: () => void
}) {
  // Confirmed fill only. In-flight uses 正在保存 so a failed POST cannot look like
  // a kept score, and a late response cannot light the wrong button.
  const [removeArmed, setRemoveArmed] = useState<RemoveIntent | null>(null)
  /** Phones keep the low-frequency remove actions behind a tray so the four
   *  grades keep real 44px+ targets; desktop shows them inline as before. */
  const [removeTrayOpen, setRemoveTrayOpen] = useState(false)
  const removeArmedRef = useRef<RemoveIntent | null>(null)
  const disarmRemove = useCallback(() => {
    removeArmedRef.current = null
    setRemoveArmed(null)
  }, [])
  const requestRemove = useCallback((intent: RemoveIntent) => {
    const handler = intent === 'round' ? onRemoveFromQueue : onRemovePermanently
    if (!handler || busy) return
    if (removeArmedRef.current !== intent) {
      removeArmedRef.current = intent
      setRemoveArmed(intent)
      setRemoveTrayOpen(true)
      return
    }
    disarmRemove()
    handler()
  }, [busy, disarmRemove, onRemoveFromQueue, onRemovePermanently])
  const shownRating = removeArmed ? null : (selectedRating ?? recordedRating)
  const showingRecorded = !removeArmed && pendingRating == null && selectedRating == null && recordedRating != null
  const removeColumns = (onRemoveFromQueue ? 1 : 0) + (onRemovePermanently ? 1 : 0)
  const selectedEffect = ratingEffects.find((effect) => effect.rating === shownRating)
  const palaceMode = ratingScope === 'palace'
  // A dragged tier is the schedule the buttons should predict against.
  const baselineDays = levelPreview ? levelPreview.intervalDays : currentIntervalDays
  const manuallyHandled = manuallyAdjusted != null

  const ratingBarRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (pendingRating != null) disarmRemove()
  }, [disarmRemove, pendingRating])

  // Only a modal (isFreestyleShortcutBlocked) suspends 1-4. A save on the wire does not.
  useEffect(() => {
    if (!shortcutsActive) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || isFreestyleShortcutBlocked(event.target)) return
      if (onRemoveFromQueue && isFreestyleRemoveFromQueueShortcut(event.key)) {
        event.preventDefault()
        requestRemove('round')
        return
      }
      if (locked || manuallyHandled) return
      const rating = getFreestyleRatingShortcut(event.key)
      if (rating == null) return
      event.preventDefault()
      disarmRemove()
      const durationMs = getRatingDurationMs?.() ?? null
      const anchor = ratingBarRef.current?.querySelector(
        `[data-testid="freestyle-rating-button-${rating}"]`,
      ) ?? null
      if (!(shownRating === rating && !showingRecorded)) {
        showRatingBubble(anchor, {
          rating,
          durationMs,
          effect: ratingEffects.find((value) => value.rating === rating) ?? null,
          currentIntervalDays: baselineDays,
          palaceMode,
          palaceDueCount,
          hintMode,
        })
      }
      onRate(rating)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [
    baselineDays,
    busy,
    disarmRemove,
    getRatingDurationMs,
    hintMode,
    locked,
    manuallyHandled,
    onRate,
    onRemoveFromQueue,
    palaceDueCount,
    palaceMode,
    ratingEffects,
    requestRemove,
    shortcutsActive,
    showingRecorded,
    shownRating,
  ])

  return (
    <footer
      ref={ratingBarRef}
      data-testid="freestyle-rating-bar"
      className={cn(
        // Phone: float over map bottom so the map keeps full height.
        // Desktop: still overlay but roomier hit targets.
        'pointer-events-none absolute inset-x-0 bottom-0 z-10 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] sm:p-2.5 sm:pb-2.5',
      )}
    >
      <div className="freestyle-rating-dock pointer-events-auto relative rounded-[1.35rem] border border-stage-line-strong p-1.5 sm:rounded-[1.4rem] sm:p-2">
        <FreestyleComboChip />
        {actionError ? (
          <div
            className="mb-1.5 whitespace-pre-wrap rounded-lg border border-rate-again/30 bg-rate-again/12 px-2.5 py-1.5 text-[11px] text-stage-ink"
            role="alert"
          >
            <div>{actionError}</div>
            <div className="mt-1 flex gap-3">
              <button
                type="button"
                data-testid="freestyle-copy-for-assistant"
                className="underline underline-offset-2"
                onClick={() => void navigator.clipboard?.writeText(assistantCopy || actionError)}
              >
                复制给助手
              </button>
              {onDismissError ? (
                <button type="button" className="underline underline-offset-2" onClick={onDismissError}>
                  收起
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {removeArmed ? (
          <div
            data-testid="freestyle-rating-effect-line"
            className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-stage-line px-2.5 py-1 text-[11px] font-medium text-stage-ink sm:text-xs"
          >
            <span className="min-w-0 truncate">
              {removeArmed === 'permanent' ? '再点确认永久移除 · 不再安排复习' : '再点确认移除 · 本轮不再安排'}
            </span>
          </div>
        ) : failedRating != null && failedFailure === 'superseded' ? (
          // 终态：服务端已经不接受这次改写了，重试按钮只会把人骗进同一个 400。
          <div
            data-testid="freestyle-rating-superseded-line"
            role="status"
            className="mb-1.5 flex items-center gap-1.5 rounded-lg border border-stage-line bg-stage-line/40 px-2.5 py-1 text-[11px] font-medium text-stage-ink sm:text-xs"
          >
            <span className="min-w-0 truncate">{SUPERSEDED_RATING_COPY}</span>
          </div>
        ) : failedRating != null ? (
          <div
            data-testid="freestyle-rating-unsaved-line"
            role="status"
            className="mb-1.5 flex items-center gap-1.5 rounded-lg border border-rate-again/40 bg-rate-again/12 px-2.5 py-1 text-[11px] font-medium text-stage-ink sm:text-xs"
          >
            <span className="min-w-0 truncate">
              未保存{FREESTYLE_RATINGS.find((item) => item.value === failedRating)?.label ?? ''}
            </span>
            <span className="shrink-0 text-stage-faint">再点一次重试</span>
          </div>
        ) : pendingRating != null || pendingClear ? (
          <div
            data-testid="freestyle-rating-saving-line"
            className="mb-1.5 flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-stage-faint sm:text-xs"
          >
            <LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden />
            <span>保存中…</span>
          </div>
        ) : manuallyAdjusted ? (
          <div
            data-testid="freestyle-rating-manual-line"
            role="status"
            className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-stage-line px-2.5 py-1 text-[11px] font-medium text-stage-ink sm:text-xs"
          >
            <span className="min-w-0 truncate">
              已评分{manuallyAdjusted.dueDate ? ` · 下次 ${scheduleDateLabel(manuallyAdjusted.dueDate)}` : ''}
            </span>
            {manuallyAdjusted.intervalDays != null ? (
              <span className="shrink-0 text-stage-faint">间隔 {manuallyAdjusted.intervalDays}天</span>
            ) : null}
          </div>
        ) : selectedEffect ? (
          <div
            data-testid="freestyle-rating-effect-line"
            className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-stage-line px-2.5 py-1 text-[11px] font-medium text-stage-ink sm:text-xs"
          >
            <span className="min-w-0 truncate">
              {palaceMode
                ? palaceRatingEffectLine(selectedEffect.label, palaceDueCount)
                : `已选${selectedEffect.label} · ${ratingEffectLabel(selectedEffect, baselineDays)}`}
            </span>
            {locked ? (
              <span className="shrink-0 text-stage-faint">已锁定</span>
            ) : showingRecorded ? (
              <span className="shrink-0 text-stage-faint">上次评分</span>
            ) : shownRating != null ? (
              <span className="shrink-0 text-stage-faint">再点取消</span>
            ) : null}
          </div>
        ) : null}
        {blockedHint ? (
          <div
            data-testid="freestyle-sequential-hint"
            /* The gate explanation is two clauses ("还有 N 个单元未评分" + what 忘记 does);
               truncating it at phone width cut the half that says why. */
            className="mb-1.5 line-clamp-2 rounded-lg border border-rate-hard/30 bg-rate-hard/10 px-2.5 py-1 text-[11px] leading-snug text-stage-ink"
          >
            {blockedHint}
          </div>
        ) : null}
        {assistantCopy && !actionError ? (
          <div className="mb-1 flex justify-end">
            <button
              type="button"
              data-testid="freestyle-copy-for-assistant"
              className="text-[11px] text-stage-faint underline underline-offset-2 hover:text-stage-muted"
              onClick={() => void navigator.clipboard?.writeText(assistantCopy)}
            >
              复制给助手
            </button>
          </div>
        ) : null}
        {disabledReason && !blockedHint ? (
          <div
            data-testid="freestyle-rating-disabled-reason"
            /* A disabled button cannot be tapped, so it can never explain itself.
               State the reason above the bar instead of dimming in silence. */
            className="mb-1.5 line-clamp-2 rounded-lg border border-stage-line-strong bg-stage-line px-2.5 py-1 text-[11px] leading-snug text-stage-muted"
          >
            {disabledReason}
          </div>
        ) : null}
        {onRatingScopeChange ? (
          <div
            data-testid="freestyle-rating-scope"
            className="mb-1.5 grid grid-cols-2 gap-1 rounded-xl bg-stage-line p-0.5"
            role="tablist"
            aria-label="评分范围"
          >
            {([
              { value: 'unit' as const, label: '小节' },
              { value: 'palace' as const, label: `宫殿 · 今日 ${Math.max(1, palaceDueCount)}` },
            ]).map((item) => {
              const selected = ratingScope === item.value
              return (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`freestyle-rating-scope-${item.value}`}
                  disabled={busy}
                  className={cn(
                    'rounded-[0.7rem] px-2 py-1 text-[11px] font-semibold transition-colors sm:text-xs',
                    selected
                      ? 'bg-stage-raised text-stage-glow shadow-sm'
                      : 'text-stage-muted hover:bg-stage-line hover:text-stage-ink',
                  )}
                  onClick={() => onRatingScopeChange(item.value)}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        ) : null}
        {removeColumns > 0 ? (
          <div className="mb-1 flex justify-end sm:hidden">
            <button
              type="button"
              data-testid="freestyle-remove-tray-toggle"
              aria-expanded={removeTrayOpen}
              aria-controls="freestyle-remove-tray"
              className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-stage-faint hover:bg-stage-line hover:text-stage-ink"
              onClick={() => setRemoveTrayOpen((open) => !open)}
            >
              <MoreHorizontal className="size-3.5" aria-hidden />
              {removeTrayOpen ? '收起移除' : '移除这张…'}
            </button>
          </div>
        ) : null}
        <div
          id="freestyle-remove-tray"
          className={cn(
            'grid gap-1 sm:gap-1.5',
            // Four grades own the phone row; removals drop to a tray row below.
            'max-sm:grid-cols-4',
            removeColumns === 2 ? 'sm:grid-cols-6' : removeColumns === 1 ? 'sm:grid-cols-5' : 'sm:grid-cols-4',
          )}
        >
          {onRemoveFromQueue ? (
            <button
              data-testid="freestyle-rating-button-remove"
              type="button"
              disabled={busy}
              aria-pressed={removeArmed === 'round'}
              aria-label={
                removeArmed === 'round'
                  ? '移除本队列：本轮不再安排复习，不改复习进度。再点确认移除'
                  : '移除本队列：本轮不再安排复习，不改复习进度'
              }
              title={removeArmed === 'round' ? '再点确认，本轮不再安排，不改复习进度' : '本轮不再安排这张卡，不改复习进度'}
              data-tone="neutral"
              data-selected={removeArmed === 'round' ? 'true' : undefined}
              className={cn(
                'freestyle-rate-button relative flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-0.5 py-1.5 text-center disabled:pointer-events-none disabled:opacity-55 sm:min-h-12 sm:rounded-2xl sm:px-1',
                // Phone tray row: two half-width buttons under the four grades.
                'max-sm:col-span-2 max-sm:col-start-1 max-sm:row-start-2 max-sm:min-h-10 max-sm:flex-row max-sm:gap-1.5',
                !removeTrayOpen && 'max-sm:hidden',
                removeArmed === 'round' && 'disabled:opacity-100',
              )}
              onClick={() => requestRemove('round')}
            >
              <span className="max-w-full text-[10px] font-semibold leading-tight sm:text-xs">移除本队列</span>
              <span className="max-w-full truncate text-[10px] font-normal leading-none opacity-75 sm:text-[11px]">
                {removeArmed === 'round' ? '再点确认' : '本轮结束'}
              </span>
            </button>
          ) : null}
          {onRemovePermanently ? (
            <button
              data-testid="freestyle-rating-button-remove-permanent"
              type="button"
              disabled={busy}
              aria-pressed={removeArmed === 'permanent'}
              aria-label={
                removeArmed === 'permanent'
                  ? '永久移除：以后不再安排复习。再点确认永久移除'
                  : '永久移除：以后不再安排复习'
              }
              title={removeArmed === 'permanent' ? '再点确认，此单元以后不再安排复习' : '此单元以后不再安排复习，历史记录保留'}
              data-tone="neutral"
              data-selected={removeArmed === 'permanent' ? 'true' : undefined}
              className={cn(
                'freestyle-rate-button relative flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-0.5 py-1.5 text-center disabled:pointer-events-none disabled:opacity-55 sm:min-h-12 sm:rounded-2xl sm:px-1',
                'max-sm:col-span-2 max-sm:col-start-3 max-sm:row-start-2 max-sm:min-h-10 max-sm:flex-row max-sm:gap-1.5',
                !removeTrayOpen && 'max-sm:hidden',
                removeArmed === 'permanent' && 'disabled:opacity-100',
              )}
              onClick={() => requestRemove('permanent')}
            >
              <span className="max-w-full text-[10px] font-semibold leading-tight sm:text-xs">永久移除</span>
              <span className="max-w-full truncate text-[10px] font-normal leading-none opacity-75 sm:text-[11px]">
                {removeArmed === 'permanent' ? '再点确认' : '不再复习'}
              </span>
            </button>
          ) : null}
          {FREESTYLE_RATINGS.map((item) => {
            const effect = ratingEffects.find((value) => value.rating === item.value)
            const palaceKind = effect
              ? effect.passed
                ? palaceDueCount <= 1 && effect.schedule_changed === false
                  ? 'locked'
                  : 'pass'
                : 'fail'
              : null
            // No real prediction yet: say the true thing, never a design label.
            const earlyHint = canRateWithoutPlan ? '计算中…' : null
            const fallbackHint = hintMode
              ? '继续'
              : earlyHint ?? (reviewReady ? '计划不可用' : '这张还不能评分')
            const hint = manuallyHandled
              ? '已评分'
              : effect
                ? palaceMode && palaceKind
                  ? palaceRatingEffectLine(effect.label, palaceDueCount)
                  : ratingEffectLabel(effect, baselineDays)
                : fallbackHint
            /**
             * Where this tap books the card: the pending action on one line,
             * the date under it. Stacked rather than truncated — a quarter-width
             * phone button cannot fit "3天后复习 · 10月30日" on one line, and the
             * date is the half the learner actually checks.
             */
            const preview: RatingEffectLines = manuallyHandled
              ? { primary: '已评分', secondary: null }
              : effect
                ? palaceMode && palaceKind
                  ? { primary: palaceRatingPreviewLabel(palaceDueCount, palaceKind), secondary: null }
                  : ratingEffectLines(effect, baselineDays)
                : { primary: fallbackHint, secondary: null }
            const selected = !manuallyHandled && shownRating === item.value
            const pending = pendingRating === item.value
            const failed = failedRating === item.value
            return (
              <button
                data-testid={`freestyle-rating-button-${item.value}`}
                key={item.value}
                type="button"
                disabled={manuallyHandled || locked || (!hasEncounter && !canRateWithoutPlan)}
                aria-pressed={selected}
                aria-busy={pending || undefined}
                data-pending={pending ? 'true' : undefined}
                data-failed={failed ? 'true' : undefined}
                data-handled={manuallyHandled ? 'true' : undefined}
                aria-label={
                  manuallyHandled
                    ? `${item.label}：已评分`
                    : failed
                      ? `${item.label}：未保存。再点一次重试`
                      : selected && !locked && !showingRecorded
                        ? `${item.label}：${hint}。再点取消评分`
                        : selected && showingRecorded
                          ? `${item.label}：${hint}。上次评分`
                          : `${item.label}：${hint}`
                }
                title={actionError || hint}
                data-tone={item.tone}
                data-key={item.value}
                data-selected={selected ? 'true' : undefined}
                className={cn(
                  'freestyle-rate-button relative flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center disabled:pointer-events-none sm:min-h-12 sm:rounded-2xl sm:px-2',
                  // Keep the chosen button legible: the shared 55% dim made the
                  // learner's own selection the faintest thing on the bar.
                  selected ? 'disabled:opacity-100' : 'disabled:opacity-55',
                )}
                onClick={(event) => {
                  disarmRemove()
                  // A second tap on the lit grade clears it; there is no new
                  // interval to announce, so do not float a jump pill.
                  if (!(selected && !locked && !showingRecorded)) {
                    showRatingBubble(event.currentTarget, {
                      rating: item.value,
                      durationMs: getRatingDurationMs?.() ?? null,
                      effect,
                      currentIntervalDays: baselineDays,
                      palaceMode,
                      palaceDueCount,
                      hintMode,
                    })
                  }
                  onRate(item.value)
                }}
              >
                {pending ? (
                  <LoaderCircle
                    data-testid={`freestyle-rating-pending-${item.value}`}
                    className="absolute right-1 top-1 size-3 animate-spin opacity-80"
                    aria-hidden
                  />
                ) : null}
                <span className="freestyle-rate-label inline-flex items-center gap-1 text-xs font-semibold leading-none sm:text-sm">
                  <span className="freestyle-rate-pip" aria-hidden />
                  {item.label}
                </span>
                {/* Touch has no hover: the booked consequence must be readable pre-tap.
                    Two short lines, never one truncated sentence — a phone key holds
                    ~73px of text, and "3天后复习 · 10月30日" is ~96px. The reserved
                    min-height keeps all four labels on one baseline when a grade has
                    no date to show. */}
                <span className="flex min-h-[1.375rem] min-w-0 max-w-full flex-col items-center justify-start gap-0.5 text-[10px] leading-none sm:min-h-[1.5rem] sm:text-[11px]">
                  <span
                    data-testid={`freestyle-rating-preview-${item.value}`}
                    className="max-w-full truncate font-medium tracking-tight"
                  >
                    {preview.primary}
                  </span>
                  {preview.secondary ? (
                    <span
                      data-testid={`freestyle-rating-preview-secondary-${item.value}`}
                      className="max-w-full truncate font-normal opacity-80"
                    >
                      {preview.secondary}
                    </span>
                  ) : null}
                </span>

              </button>
            )
          })}
        </div>
      </div>
    </footer>
  )
}
