import { Settings2, Sparkles } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import {
  type AiRemediationEscalation,
  type AiRemediationMode,
  type AiRemediationPlacement,
  type AiRemediationPrefs,
  type AiRemediationTriggerTiming,
} from '@/shared/preferences/aiRemediationPrefs'
import { cn } from '@/shared/lib/utils'

const MODE_OPTIONS: ReadonlyArray<{ value: AiRemediationMode; label: string }> = [
  { value: 'manual', label: '手动攻坚包' },
  { value: 'automatic', label: 'AI 自动生成' },
]

const TRIGGER_OPTIONS: ReadonlyArray<{ value: AiRemediationTriggerTiming; label: string }> = [
  { value: 'background', label: '错题后台生' },
  { value: 'blocking', label: '错题原地等' },
  { value: 'after_round', label: '做完统一生' },
]

const PLACEMENT_OPTIONS: ReadonlyArray<{ value: AiRemediationPlacement; label: string }> = [
  { value: 'random_interleave', label: '随机插入' },
  { value: 'remediation_block', label: '补漏区整块' },
]

const ESCALATION_OPTIONS: ReadonlyArray<{ value: AiRemediationEscalation; label: string }> = [
  { value: 'confirm', label: '错题手动确认' },
  { value: 'until_all_correct', label: '自动直到全对' },
]

function SegmentedRow<T extends string>({
  label,
  options,
  value,
  disabled = false,
  onChange,
}: {
  label: string
  options: ReadonlyArray<{ value: T; label: string }>
  value: T
  disabled?: boolean
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-16 shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map((option) => {
          const active = option.value === value
          return (
            <Button
              key={option.value}
              type="button"
              size="sm"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              variant={active ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

export function AiRemediationPrefsPanel({
  prefs,
  onChange,
  modelLabel,
  onOpenAiSettings,
  disabled = false,
  showPlacement = true,
  compact = false,
  className,
}: {
  prefs: AiRemediationPrefs
  onChange: (patch: Partial<AiRemediationPrefs>) => void
  modelLabel?: string | null
  onOpenAiSettings?: () => void
  disabled?: boolean
  showPlacement?: boolean
  compact?: boolean
  className?: string
}) {
  return (
    <div
      data-testid="ai-remediation-prefs-panel"
      className={cn(
        'space-y-2.5',
        !compact && 'rounded-xl border border-border/60 bg-muted/15 p-3',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="补漏方式">
          {MODE_OPTIONS.map((option) => {
            const active = prefs.mode === option.value
            return (
              <Button
                key={option.value}
                type="button"
                size="sm"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                variant={active ? 'default' : 'outline'}
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => onChange({ mode: option.value })}
              >
                {option.value === 'automatic' ? <Sparkles className="size-3.5" /> : null}
                {option.label}
              </Button>
            )
          })}
        </div>

        {prefs.mode === 'automatic' && onOpenAiSettings ? (
          <Button
            type="button"
            size="sm"
            variant={modelLabel ? 'ghost' : 'outline'}
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            disabled={disabled}
            onClick={onOpenAiSettings}
          >
            <Settings2 className="size-3.5" />
            {modelLabel || '配置 AI'}
          </Button>
        ) : null}
      </div>

      {prefs.mode === 'automatic' ? (
        <div className="space-y-2 border-t border-border/50 pt-2.5">
          <SegmentedRow
            label="触发时机"
            options={TRIGGER_OPTIONS}
            value={prefs.triggerTiming}
            disabled={disabled}
            onChange={(triggerTiming) => onChange({ triggerTiming })}
          />
          {showPlacement && prefs.triggerTiming === 'background' ? (
            <SegmentedRow
              label="新题落位"
              options={PLACEMENT_OPTIONS}
              value={prefs.placement}
              disabled={disabled}
              onChange={(placement) => onChange({ placement })}
            />
          ) : null}
          {/* Escalation remains live so a waiting confirmation can switch modes immediately. */}
          <SegmentedRow
            label="R 级续生"
            options={ESCALATION_OPTIONS}
            value={prefs.escalation}
            onChange={(escalation) => onChange({ escalation })}
          />
        </div>
      ) : null}
    </div>
  )
}
