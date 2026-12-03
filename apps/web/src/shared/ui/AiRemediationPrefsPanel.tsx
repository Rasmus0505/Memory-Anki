import { useState } from 'react'
import { Copy, Sparkles } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import {
  type AiRemediationEscalation,
  type AiRemediationPlacement,
  type AiRemediationPrefs,
  type AiRemediationTriggerTiming,
} from '@/shared/preferences/aiRemediationPrefs'
import { cn } from '@/shared/lib/utils'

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

function summaryOf(prefs: AiRemediationPrefs) {
  const trigger = TRIGGER_OPTIONS.find((item) => item.value === prefs.triggerTiming)?.label
  const placement = prefs.triggerTiming === 'background' ? PLACEMENT_OPTIONS.find((item) => item.value === prefs.placement)?.label : null
  const escalation = ESCALATION_OPTIONS.find((item) => item.value === prefs.escalation)?.label
  return [trigger, placement, escalation].filter(Boolean).join(' · ')
}

function SegmentedRow<T extends string>({ label, options, value, onChange }: {
  label: string
  options: ReadonlyArray<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-16 shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <Button
            key={option.value}
            type="button"
            size="sm"
            role="radio"
            aria-checked={option.value === value}
            variant={option.value === value ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

/**
 * 补漏出题方式：不再是一块常驻的设置板，而是两个方式按钮。
 * 点「手动攻坚包」= 自己用外部 AI；点「AI 自动生成」= 弹出这种方式自己的设置（什么时候出、新题放哪、是否自动出到全对），
 * 点「确定」才切换并生效。出题前的模型选择在真正生成时再确认。
 */
export function AiRemediationPrefsPanel({
  prefs,
  onChange,
  disabled = false,
  showPlacement = true,
  className,
}: {
  prefs: AiRemediationPrefs
  onChange: (patch: Partial<AiRemediationPrefs>) => void
  disabled?: boolean
  showPlacement?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Pick<AiRemediationPrefs, 'triggerTiming' | 'placement' | 'escalation'>>(prefs)
  const automatic = prefs.mode === 'automatic'

  const openAi = () => {
    setDraft({ triggerTiming: prefs.triggerTiming, placement: prefs.placement, escalation: prefs.escalation })
    setOpen(true)
  }

  return (
    <div data-testid="ai-remediation-prefs-panel" className={cn('flex flex-wrap items-center gap-2', className)}>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="补漏方式">
        <Button
          type="button"
          size="sm"
          role="radio"
          aria-checked={!automatic}
          disabled={disabled}
          variant={!automatic ? 'default' : 'outline'}
          className="h-7 gap-1 px-2.5 text-xs"
          onClick={() => { if (automatic) onChange({ mode: 'manual' }) }}
        >
          <Copy className="size-3.5" />手动攻坚包
        </Button>
        <Button
          type="button"
          size="sm"
          role="radio"
          aria-checked={automatic}
          disabled={disabled}
          variant={automatic ? 'default' : 'outline'}
          className="h-7 gap-1 px-2.5 text-xs"
          onClick={openAi}
        >
          <Sparkles className="size-3.5" />AI 自动生成
        </Button>
      </div>
      {automatic ? <span className="text-[11px] text-muted-foreground">{summaryOf(prefs)}</span> : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md" data-testid="ai-remediation-options">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" />AI 自动生成补漏题</DialogTitle>
            <DialogDescription>先选好怎么补；真正出题前还会让你确认用哪个模型。</DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 px-1 py-2">
            <SegmentedRow label="触发时机" options={TRIGGER_OPTIONS} value={draft.triggerTiming} onChange={(triggerTiming) => setDraft((d) => ({ ...d, triggerTiming }))} />
            {showPlacement && draft.triggerTiming === 'background' ? (
              <SegmentedRow label="新题落位" options={PLACEMENT_OPTIONS} value={draft.placement} onChange={(placement) => setDraft((d) => ({ ...d, placement }))} />
            ) : null}
            <SegmentedRow label="R 级续生" options={ESCALATION_OPTIONS} value={draft.escalation} onChange={(escalation) => setDraft((d) => ({ ...d, escalation }))} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>取消</Button>
            <Button type="button" onClick={() => { onChange({ ...draft, mode: 'automatic' }); setOpen(false) }}>确定</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
