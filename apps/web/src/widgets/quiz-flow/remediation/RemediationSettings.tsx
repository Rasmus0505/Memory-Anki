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

/** 补漏怎么进行：每一项都是一句人话，改了立即生效。 */
export function RemediationSettings({
  doc,
  aiLabel,
  onChange,
  inline = false,
}: {
  doc: RemediationDoc
  aiLabel: string | null
  onChange: (patch: Partial<RemediationDoc>) => void
  /** 放进题单的做题配置里：直接展开，不再折叠 */
  inline?: boolean
}) {
  const picks = (
    <div className={inline ? 'space-y-2' : 'mt-3 space-y-2 pb-1'}>
      <Pick label="新题放哪" value={doc.placement} onChange={(placement) => onChange({ placement })} options={[
        { value: 'insert', label: '穿插进真题' },
        { value: 'block', label: '集中在补漏页' },
      ]} />
      <Pick label="出题方式" value={doc.mode} onChange={(mode) => onChange({ mode })} options={[{ value: 'ai', label: 'AI 自动出题' }, { value: 'manual', label: '我用外部 AI' }]} />
      {doc.mode === 'ai' ? (
        <>
          <Pick label="什么时候出" value={doc.trigger} onChange={(trigger) => onChange({ trigger })} options={[
            { value: 'background', label: '答错就在后台出' },
            { value: 'inline', label: '答错当场等它出' },
            { value: 'after_main', label: '真题做完再一起出' },
          ]} />
          <Pick label="还没做对" value={doc.continuation} onChange={(continuation) => onChange({ continuation })} options={[
            { value: 'confirm', label: '每一级问我' },
            { value: 'auto', label: '自动出到全对（最多 R5）' },
          ]} />
        </>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Pick label="分批补漏" value={doc.batch_mode} onChange={(batch_mode) => onChange({ batch_mode, batch_value: batch_mode === 'count' ? 5 : 30, batch_roots: [], batch_number: 1 })} options={[
          { value: 'all', label: '全部一起' },
          { value: 'count', label: '每批几道' },
          { value: 'percent', label: '每批百分比' },
        ]} />
        {doc.batch_mode !== 'all' ? (
          <label className="flex items-center gap-1 text-xs text-qf-muted">
            <input
              type="number"
              min={1}
              max={doc.batch_mode === 'percent' ? 100 : 200}
              value={doc.batch_value}
              onChange={(event) => onChange({ batch_value: Math.max(1, Number(event.target.value) || 1), batch_roots: [], batch_number: 1 })}
              className="w-16 rounded-lg border border-qf-border bg-qf-sheet px-2 py-1 text-qf-ink"
            />
            {doc.batch_mode === 'percent' ? '%' : '道'}
          </label>
        ) : null}
      </div>
      {inline ? <p className="text-[11px] leading-snug text-qf-faint">切换「新题放哪」时，已经出好、还没做的补漏题也会立刻挪过去；切回来再挪回去。</p> : null}
    </div>
  )
  if (inline) return picks
  return (
    <details className="group rounded-2xl border border-qf-border bg-qf-glass px-4 py-2.5">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-xs text-qf-muted">
        <span className="font-semibold text-qf-ink-soft">补漏方式</span>
        <span className="truncate">
          {doc.mode === 'ai'
            ? `AI 自动出题${aiLabel ? `（${aiLabel}）` : ''} · ${doc.trigger === 'after_main' ? '真题做完再出' : doc.trigger === 'inline' ? '答错当场等' : '答错就在后台出'} · ${doc.placement === 'insert' ? '穿插进真题' : '集中在这里做'} · ${doc.continuation === 'auto' ? '自动出到全对' : '每一级问我'}`
            : '用外部 AI（复制攻坚包 → 导入回复）'}
          {doc.batch_mode === 'all' ? ' · 全部一起' : doc.batch_mode === 'count' ? ` · 每批 ${doc.batch_value} 道` : ` · 每批 ${doc.batch_value}%`}
        </span>
        <span className="ml-auto text-qf-faint group-open:hidden">修改</span>
      </summary>
      {picks}
    </details>
  )
}
