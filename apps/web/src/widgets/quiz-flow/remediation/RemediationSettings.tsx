import { cn } from '@/shared/lib/utils'
import { useConfirmedDraft } from '@/shared/ui/ConfirmedSettings'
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
            onClick={() => onChange(option.value)}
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

/** 补漏的几项选择；每种出题方式只在自己的弹窗里露出需要的那几项，不再有单独的「补漏方式」板块。 */
export type RemediationOptionKey = 'placement' | 'batch' | 'trigger' | 'continuation'

export type RemediationOptionValues = Pick<RemediationDoc, 'placement' | 'trigger' | 'continuation' | 'batch_mode' | 'batch_value'>

/** 草稿：选项只改草稿；`toPatch` 给出真正要写进补漏记录的改动（分批一变，进度从第 1 批重来）。 */
export function useRemediationOptions(doc: RemediationDoc, commit?: (patch: Partial<RemediationDoc>) => void) {
  const applied: RemediationOptionValues = {
    placement: doc.placement, trigger: doc.trigger, continuation: doc.continuation,
    batch_mode: doc.batch_mode, batch_value: doc.batch_value,
  }
  const toPatch = (patch: Partial<RemediationOptionValues>): Partial<RemediationDoc> => (
    patch.batch_mode != null || patch.batch_value != null ? { ...patch, batch_roots: [], batch_number: 1 } : patch
  )
  const state = useConfirmedDraft(applied, (patch) => commit?.(toPatch(patch)))
  const batchChanged = state.draft.batch_mode !== doc.batch_mode || state.draft.batch_value !== doc.batch_value
  return { ...state, toPatch, batchChanged }
}

export function RemediationOptionFields({ draft, edit, keys }: {
  draft: RemediationOptionValues
  edit: (patch: Partial<RemediationOptionValues>) => void
  keys: readonly RemediationOptionKey[]
}) {
  return (
    <div className="space-y-2">
      {keys.includes('placement') ? (
        <Pick label="新题放哪" value={draft.placement} onChange={(placement) => edit({ placement })} options={[
          { value: 'insert', label: '穿插进真题' },
          { value: 'block', label: '集中在补漏页' },
        ]} />
      ) : null}
      {keys.includes('trigger') ? (
        <Pick label="什么时候出" value={draft.trigger} onChange={(trigger) => edit({ trigger })} options={[
          { value: 'background', label: '答错就在后台出' },
          { value: 'inline', label: '答错当场等它出' },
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
              <input
                type="number"
                min={1}
                max={draft.batch_mode === 'percent' ? 100 : 200}
                value={draft.batch_value}
                onChange={(event) => edit({ batch_value: Math.max(1, Number(event.target.value) || 1) })}
                className="w-16 rounded-lg border border-qf-border bg-qf-sheet px-2 py-1 text-qf-ink"
              />
              {draft.batch_mode === 'percent' ? '%' : '道'}
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
