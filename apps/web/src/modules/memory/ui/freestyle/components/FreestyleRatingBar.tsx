import { LoaderCircle } from 'lucide-react'
import type { UnitRating, UnitRatingEffectDto } from '@/modules/memory/ui/review/api/unitReviewApi'
import { ratingEffectLabel, ratingEffectLines } from '../model/ratingEffectLabels'
import { cn } from '@/shared/lib/utils'
import { showRatingBubble } from './ratingBubble'

const FREESTYLE_RATINGS = [
  { value: 1, label: '忘记', tone: 'again' },
  { value: 2, label: '困难', tone: 'hard' },
  { value: 3, label: '记得', tone: 'good' },
  { value: 4, label: '轻松', tone: 'easy' },
] as const

export function FreestyleRatingBar({
  ratingEffects,
  selectedRating,
  currentIntervalDays,
  pendingRating,
  hasEncounter,
  actionError,
  disabledReason,
  onRate,
  getRatingDurationMs,
  onDismissError,
}: {
  ratingEffects: UnitRatingEffectDto[]
  selectedRating: UnitRating | null
  currentIntervalDays: number | null
  pendingRating: UnitRating | null
  hasEncounter: boolean
  actionError: string | null
  disabledReason: string | null
  onRate: (rating: UnitRating) => void
  getRatingDurationMs: () => number | null
  onDismissError: () => void
}) {
  const selectedEffect = ratingEffects.find((effect) => effect.rating === selectedRating)
  const fallbackHint = hasEncounter ? '计划不可用' : '这张还不能评分'

  return (
    <footer
      data-testid="freestyle-rating-bar"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] sm:p-2.5 sm:pb-2.5"
    >
      <div className="freestyle-rating-dock pointer-events-auto relative rounded-[1.35rem] border border-stage-line-strong p-1.5 sm:rounded-[1.4rem] sm:p-2">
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
                onClick={() => void navigator.clipboard?.writeText(actionError)}
              >
                复制给助手
              </button>
              <button type="button" className="underline underline-offset-2" onClick={onDismissError}>收起</button>
            </div>
          </div>
        ) : null}
        {pendingRating != null ? (
          <div
            data-testid="freestyle-rating-saving-line"
            className="mb-1.5 flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-stage-faint sm:text-xs"
          >
            <LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden />
            <span>保存中…</span>
          </div>
        ) : selectedEffect ? (
          <div
            data-testid="freestyle-rating-effect-line"
            className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-stage-line px-2.5 py-1 text-[11px] font-medium text-stage-ink sm:text-xs"
          >
            <span className="min-w-0 truncate">
              {`已选${selectedEffect.label} · ${ratingEffectLabel(selectedEffect, currentIntervalDays)}`}
            </span>
            <span className="shrink-0 text-stage-faint">再点取消</span>
          </div>
        ) : null}
        {disabledReason ? (
          <div
            data-testid="freestyle-rating-disabled-reason"
            className="mb-1.5 line-clamp-2 rounded-lg border border-stage-line-strong bg-stage-line px-2.5 py-1 text-[11px] leading-snug text-stage-muted"
          >
            {disabledReason}
          </div>
        ) : null}
        <div id="freestyle-remove-tray" className="grid gap-1 sm:gap-1.5 max-sm:grid-cols-4 sm:grid-cols-4">
          {FREESTYLE_RATINGS.map((item) => {
            const effect = ratingEffects.find((value) => value.rating === item.value)
            const hint = effect ? ratingEffectLabel(effect, currentIntervalDays) : fallbackHint
            const preview = effect
              ? ratingEffectLines(effect, currentIntervalDays)
              : { primary: fallbackHint, secondary: null }
            const selected = selectedRating === item.value
            const pending = pendingRating === item.value
            return (
              <button
                data-testid={`freestyle-rating-button-${item.value}`}
                key={item.value}
                type="button"
                disabled={!hasEncounter}
                aria-pressed={selected}
                aria-busy={pending || undefined}
                data-pending={pending ? 'true' : undefined}
                aria-label={`${item.label}：${hint}${selected ? '。再点取消评分' : ''}`}
                title={actionError || hint}
                data-tone={item.tone}
                data-key={item.value}
                data-selected={selected ? 'true' : undefined}
                className={cn(
                  'freestyle-rate-button relative flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center disabled:pointer-events-none sm:min-h-12 sm:rounded-2xl sm:px-2',
                  selected ? 'disabled:opacity-100' : 'disabled:opacity-55',
                )}
                onClick={(event) => {
                  if (!selected) {
                    showRatingBubble(event.currentTarget, {
                      rating: item.value,
                      durationMs: getRatingDurationMs() ?? null,
                      effect,
                      currentIntervalDays,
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
