import { useEffect, useState } from 'react'
import { cn } from '@/shared/lib/utils'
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

/** 每批几道：输入时只改框里的数，离开输入框或按回车才生效（不然删掉重打的中途就被改成 1）。 */
function BatchValueInput({ value, max, onCommit }: { value: number; max: number; onCommit: (value: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const next = Math.min(max, Math.max(1, Math.round(Number(text)) || value))
    setText(String(next))
    if (next !== value) onCommit(next)
  }
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={max}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') commit() }}
      className="w-16 rounded-lg border border-qf-border bg-qf-sheet px-2 py-1 text-qf-ink"
    />
  )
}

/** 补漏的几项选择；每种出题方式只露出自己需要的那几项。改了立即生效（并记住，下一轮沿用）。 */
export type RemediationOptionKey = 'placement' | 'batch' | 'trigger' | 'continuation'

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
              <BatchValueInput
                value={draft.batch_value}
                max={draft.batch_mode === 'percent' ? 100 : 200}
                onCommit={(batch_value) => edit({ batch_value })}
              />
              {draft.batch_mode === 'percent' ? '%' : '道'}
            </label>
          ) : null}
        </div>
      ) : null}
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
