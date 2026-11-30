import { cn } from '@/shared/lib/utils'
import type { RatingPreview } from './cardFlowApi'

function when(preview: RatingPreview) {
  if (preview.again_in_minutes != null) {
    const m = preview.again_in_minutes
    return m >= 60 ? `${Math.round(m / 60)} 小时后` : `${m} 分钟后`
  }
  if (preview.days <= 0) return '今天'
  if (preview.days === 1) return '明天'
  return `${preview.days} 天后`
}

const TONE: Record<number, string> = {
  1: 'border-qf-bad/50 text-qf-bad hover:bg-qf-bad/10',
  2: 'border-qf-amber/50 text-qf-amber hover:bg-qf-amber/10',
  3: 'border-qf-ok/50 text-qf-ok hover:bg-qf-ok/10',
  4: 'border-qf-sky/50 text-qf-sky hover:bg-qf-sky/10',
}

const SOLID: Record<number, string> = {
  1: 'bg-qf-bad text-qf-ink-on-accent border-qf-bad',
  2: 'bg-qf-amber text-qf-ink-on-accent border-qf-amber',
  3: 'bg-qf-ok text-qf-ink-on-accent border-qf-ok',
  4: 'bg-qf-sky text-qf-ink-on-accent border-qf-sky',
}

/** 四个评分按钮：每个都写清「选它之后什么时候再见到这张卡」。已评的高亮，再点别的就改评分。 */
export function CardRatingBar({
  previews,
  current,
  disabled,
  onRate,
}: {
  previews: RatingPreview[] | undefined
  current: number | null
  disabled: boolean
  onRate: (rating: number) => void
}) {
  const buttons = previews?.length
    ? previews
    : [1, 2, 3, 4].map((rating) => ({ rating, label: ['忘记', '困难', '记得', '轻松'][rating - 1], days: 0, due_date: '', again_in_minutes: null, again_kind: null }))
  return (
    <div className="grid grid-cols-4 gap-2" role="group" aria-label="评分">
      {buttons.map((preview) => (
        <button
          key={preview.rating}
          type="button"
          disabled={disabled}
          onClick={() => onRate(preview.rating)}
          aria-pressed={current === preview.rating}
          className={cn(
            'flex flex-col items-center gap-0.5 rounded-2xl border px-2 py-2.5 transition hover:-translate-y-px disabled:opacity-40',
            current === preview.rating ? SOLID[preview.rating] : TONE[preview.rating],
          )}
        >
          <span className="text-sm font-semibold">
            <kbd className="mr-1 hidden text-[10px] opacity-60 sm:inline">{preview.rating}</kbd>
            {preview.label}
          </span>
          <span className={cn('text-[11px]', current === preview.rating ? 'opacity-80' : 'text-qf-muted')}>
            {previews?.length ? when(preview as RatingPreview) : ''}
          </span>
        </button>
      ))}
    </div>
  )
}
