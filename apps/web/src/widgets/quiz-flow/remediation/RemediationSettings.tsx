import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { useAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import {
  DEFAULT_MAX_TOTAL_COUNT,
  MAX_PER_QUESTION_COUNT,
  MAX_TOTAL_REMEDIATION_COUNT,
  configuredPerQuestionCount,
  patchPerQuestionCount,
} from '@/widgets/quiz-wrong-export/remediationCountLimit'
import type { RemediationDoc } from './remediationModel'

function Pick<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-[72px] shrink-0 text-xs text-qf-muted">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-qf-glass p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => { if (option.value !== value) onChange(option.value) }}
            className={cn(
              'rounded-lg px-2.5 py-1 text-xs transition',
              value === option.value ? 'bg-qf-elevated font-semibold text-qf-ink shadow-[inset_0_1px_0_var(--color-qf-highlight)]' : 'text-qf-muted hover:text-qf-ink',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** 数字输入框：输入时只改框里的数，离开输入框或按回车才生效（不然删掉重打的中途就被改成 1）。 */
function NumericCommitInput({
  value,
  min = 1,
  max,
  ariaLabel,
  className,
  onCommit,
}: {
  value: number
  min?: number
  max: number
  ariaLabel?: string
  className?: string
  onCommit: (value: number) => void
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const next = Math.min(max, Math.max(min, Math.round(Number(text)) || value))
    setText(String(next))
    if (next !== value) onCommit(next)
  }
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={ariaLabel}
      min={min}
      max={max}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') commit() }}
      className={cn(
        'w-14 rounded-lg border border-qf-border bg-qf-sheet px-2 py-1 text-center text-base sm:text-xs tabular-nums text-qf-ink',
        className,
      )}
    />
  )
}

/** 补漏新题数量限制：与「设置 → AI → 出题方案」共用同一份配置，实时同步、跨设备沿用。 */
function RemediationCountField() {
  const [config, patchConfig] = useAttackPackConfig()
  const perQuestion = configuredPerQuestionCount(config)
  const modeValue: 'auto' | 'per_question' | 'fixed_total' = config.countMode === 'fixed_total'
    ? 'fixed_total'
    : perQuestion != null
      ? 'per_question'
      : 'auto'
  const options: ReadonlyArray<{ value: 'auto' | 'per_question' | 'fixed_total'; label: string }> = modeValue === 'fixed_total'
    ? [
        { value: 'auto', label: 'AI 自定' },
        { value: 'per_question', label: '每题指定' },
        { value: 'fixed_total', label: '固定总数' },
      ]
    : [
        { value: 'auto', label: 'AI 自定' },
        { value: 'per_question', label: '每题指定' },
      ]

  const onModeChange = (next: 'auto' | 'per_question' | 'fixed_total') => {
    if (next === 'auto') {
      patchConfig({ countMode: 'auto' })
    } else if (next === 'per_question') {
      patchConfig(patchPerQuestionCount(config.perQuestionCount))
    } else {
      patchConfig({ countMode: 'fixed_total' })
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="remediation-count-field">
      <Pick label="新题数量" value={modeValue} onChange={onModeChange} options={options} />
      {modeValue === 'per_question' ? (
        <label className="flex items-center gap-1 text-xs text-qf-muted">
          <NumericCommitInput
            ariaLabel="每道错题生成新题数"
            value={perQuestion ?? config.perQuestionCount}
            max={MAX_PER_QUESTION_COUNT}
            className="w-12"
            onCommit={(count) => patchConfig(patchPerQuestionCount(count))}
          />
          <span>道/题</span>
        </label>
      ) : null}
      {modeValue === 'fixed_total' ? (
        <label className="flex items-center gap-1 text-xs text-qf-muted">
          <NumericCommitInput
            ariaLabel="固定新题总数"
            value={config.fixedTotalCount}
            max={MAX_TOTAL_REMEDIATION_COUNT}
            onCommit={(fixedTotalCount) => patchConfig({ fixedTotalCount })}
          />
          <span>道</span>
        </label>
      ) : config.maxTotalCount != null ? (
        <span className="inline-flex items-center gap-1 rounded-xl border border-qf-border bg-qf-glass px-2 py-0.5 text-xs text-qf-muted">
          <span>单次最多</span>
          <NumericCommitInput
            ariaLabel="单次新题上限"
            value={config.maxTotalCount}
            max={MAX_TOTAL_REMEDIATION_COUNT}
            className="w-12 py-0.5"
            onCommit={(maxTotalCount) => patchConfig({ maxTotalCount })}
          />
          <span>道</span>
          <button
            type="button"
            aria-label="取消单次上限"
            title="取消单次上限"
            onClick={() => patchConfig({ maxTotalCount: null })}
            className="ml-0.5 flex size-5 items-center justify-center rounded-md text-qf-faint transition hover:bg-qf-glass-hover hover:text-qf-ink"
          >
            <X className="size-3" />
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => patchConfig({ maxTotalCount: DEFAULT_MAX_TOTAL_COUNT })}
          className="rounded-xl border border-dashed border-qf-border px-2.5 py-1 text-xs text-qf-muted transition hover:border-qf-border-strong hover:text-qf-ink"
        >
          + 单次上限
        </button>
      )}
    </div>
  )
}

/** 补漏的几项选择；每种出题方式只露出自己需要的那几项。改了立即生效（并记住，下一轮沿用）。 */
export type RemediationOptionKey = 'placement' | 'batch' | 'count' | 'trigger' | 'continuation'

export type RemediationOptionValues = Pick<RemediationDoc, 'placement' | 'trigger' | 'continuation' | 'batch_mode' | 'batch_value'>

export function RemediationOptionFields({ draft, edit, keys }: {
  draft: RemediationOptionValues
  edit: (patch: Partial<RemediationOptionValues>) => void
  keys: readonly RemediationOptionKey[]
}) {
  return (
    <div className="space-y-2">
      {keys.includes('placement') && !(keys.includes('trigger') && draft.trigger === 'inline') ? (
        <Pick label="新题放哪" value={draft.placement} onChange={(placement) => edit({ placement })} options={[
          { value: 'insert', label: '穿插进真题' },
          { value: 'block', label: '集中在补漏页' },
        ]} />
      ) : null}
      {keys.includes('trigger') ? (
        <Pick label="什么时候出" value={draft.trigger} onChange={(trigger) => edit({ trigger })} options={[
          { value: 'background', label: '答错就在后台出' },
          { value: 'inline', label: '答错当场出' },
          { value: 'after_main', label: '真题做完再一起出' },
        ]} />
      ) : null}
      {keys.includes('continuation') ? (
        <Pick label="还没做对" value={draft.continuation} onChange={(continuation) => edit({ continuation })} options={[
          { value: 'confirm', label: '每一级问我' },
          { value: 'auto', label: '自动出到全对（最多 R5）' },
        ]} />
      ) : null}
      {keys.includes('batch') ? (
        <div className="flex flex-wrap items-center gap-2">
          <Pick label="分批补漏" value={draft.batch_mode} onChange={(batch_mode) => edit({ batch_mode, batch_value: batch_mode === 'count' ? 5 : 30 })} options={[
            { value: 'all', label: '全部一起' },
            { value: 'count', label: '每批几道' },
            { value: 'percent', label: '每批百分比' },
          ]} />
          {draft.batch_mode !== 'all' ? (
            <label className="flex items-center gap-1 text-xs text-qf-muted">
              <NumericCommitInput
                value={draft.batch_value}
                max={draft.batch_mode === 'percent' ? 100 : 200}
                className="w-16"
                onCommit={(batch_value) => edit({ batch_value })}
              />
              {draft.batch_mode === 'percent' ? '%' : '道'}
            </label>
          ) : null}
        </div>
      ) : null}
      {keys.includes('count') ? <RemediationCountField /> : null}
    </div>
  )
}

/**
 * 题单顶部「做题配置」里的补漏一栏：只放出题方式和新题放哪两项；其余（分批、什么时候出）在补漏页。
 */
export function RemediationQuickSettings({ doc, modelText, onSwitchMode, onChange }: {
  doc: RemediationDoc
  modelText: string | null
  onSwitchMode: (mode: RemediationDoc['mode']) => Promise<boolean> | void
  onChange: (patch: Partial<RemediationDoc>) => void
}) {
  return (
    <div className="space-y-2" data-testid="remediation-quick-settings">
      <Pick label="出题方式" value={doc.mode} onChange={(mode) => void onSwitchMode(mode)} options={[
        { value: 'manual', label: '复制 / 导入' },
        { value: 'ai', label: 'AI 自动出题' },
      ]} />
      <RemediationOptionFields keys={['placement']} draft={doc} edit={onChange} />
      <p className="text-[11px] leading-snug text-qf-faint">
        {doc.mode === 'manual'
          ? '不会自动出题，也不会弹模型选择。'
          : `答错后按设置自动出题${modelText ? `，用 ${modelText}` : '，第一次出题时选一下模型'}。`}
        分批、什么时候出等在补漏页设置；下一轮沿用。
      </p>
    </div>
  )
}
