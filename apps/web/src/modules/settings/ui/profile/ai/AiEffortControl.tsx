import type { AiEffort } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'

export const AI_EFFORT_OPTIONS: ReadonlyArray<{ id: AiEffort; label: string; hint: string }> = [
  { id: 'off', label: '关', hint: '最快，不额外思考' },
  { id: 'low', label: '低', hint: '稍微想一下' },
  { id: 'medium', label: '中', hint: '均衡' },
  { id: 'high', label: '高', hint: '想得最深，也最慢' },
]

export function effortLabel(effort: AiEffort) {
  return AI_EFFORT_OPTIONS.find((o) => o.id === effort)?.label ?? '关'
}

/** 思考程度四档分段按钮。 */
export function AiEffortControl({
  value,
  onChange,
  size = 'md',
}: {
  value: AiEffort
  onChange: (next: AiEffort) => void
  size?: 'sm' | 'md'
}) {
  return (
    <div role="radiogroup" aria-label="思考程度" className="inline-flex rounded-lg bg-muted p-0.5 shadow-[inset_0_0_0_1px_var(--color-border)]">
      {AI_EFFORT_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          title={option.hint}
          onClick={() => onChange(option.id)}
          className={cn(
            'rounded-md font-medium text-muted-foreground transition-colors hover:text-foreground',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
            value === option.id && 'bg-card text-foreground shadow-[0_0_0_1px_var(--color-border),0_1px_3px_rgb(0_0_0/0.08)]',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
