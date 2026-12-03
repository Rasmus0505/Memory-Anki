import { useEffect, useState } from 'react'
import { Check, ClipboardPaste, Copy, Sparkles } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { RemediationDoc } from './remediationModel'
import { RemediationOptionFields, useRemediationOptions, type RemediationOptionKey } from './RemediationSettings'

export type RemediationMethod = 'manual' | 'ai'
export type RemediationRun = 'copy' | 'paste' | 'ai'

const FIELDS: Record<RemediationMethod, readonly RemediationOptionKey[]> = {
  manual: ['batch', 'placement'],
  ai: ['batch', 'placement', 'trigger', 'continuation'],
}

function MethodTab({ active, icon, title, hint, badge, onClick }: {
  active: boolean
  icon: React.ReactNode
  title: string
  hint: string
  badge?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'relative flex min-h-[76px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition',
        active
          ? 'border-qf-amber bg-qf-amber text-qf-ink-on-accent shadow-[0_14px_30px_-16px_var(--color-qf-cta-shade)]'
          : 'border-qf-border bg-qf-glass text-qf-ink hover:border-qf-amber/50 hover:bg-qf-glass-hover',
      )}
    >
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', active ? 'bg-black/15' : 'bg-qf-amber/15 text-qf-amber')}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[15px] font-semibold leading-tight">{title}</span>
          {badge ? <span className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', active ? 'bg-black/15' : 'bg-qf-amber/20 text-qf-amber')}>{badge}</span> : null}
        </span>
        <span className={cn('mt-0.5 block text-[12px] leading-snug', active ? 'opacity-80' : 'text-qf-muted')}>{hint}</span>
      </span>
    </button>
  )
}

/**
 * 补漏页的主操作区：上面两个大按钮选出题方式，选中哪个，下面就直接摊开它自己的设置和操作按钮——
 * 不用再点一次、也不弹窗。设置只是草稿，点下面的操作按钮时一起生效。
 */
export function RemediationActions({ doc, batchText, pendingCount, copied, onRun }: {
  doc: RemediationDoc
  /** 「第 1 批 · 」之类；不分批时为空 */
  batchText: string
  pendingCount: number
  /** 这一批的提示词已经复制，正等着导入 */
  copied: boolean
  onRun: (run: RemediationRun, patch: Partial<RemediationDoc>) => void
}) {
  const [method, setMethod] = useState<RemediationMethod>(doc.mode === 'ai' ? 'ai' : 'manual')
  useEffect(() => setMethod(doc.mode === 'ai' ? 'ai' : 'manual'), [doc.mode])
  const options = useRemediationOptions(doc)
  const fields = FIELDS[method]
  // 只把这种方式露出的几项算进改动（AI 的「什么时候出」不会在复制时被偷偷改掉）。
  const patch = (): Partial<RemediationDoc> => {
    const keys = fields.flatMap((field) => (field === 'batch' ? ['batch_mode', 'batch_value'] as const : [field] as const))
    const changed = Object.fromEntries(keys.filter((key) => options.draft[key] !== doc[key]).map((key) => [key, options.draft[key]]))
    return options.toPatch(changed)
  }
  const dirty = fields.some((field) => (field === 'batch'
    ? options.draft.batch_mode !== doc.batch_mode || options.draft.batch_value !== doc.batch_value
    : options.draft[field] !== doc[field]))
  const switching = (method === 'ai') !== (doc.mode === 'ai')
  const run = (kind: RemediationRun) => onRun(kind, patch())

  return (
    <section data-testid="remediation-actions" className="rounded-3xl border border-qf-border bg-qf-sheet/60 p-2">
      <div role="tablist" aria-label="出题方式" className="grid gap-2 sm:grid-cols-2">
        <MethodTab
          active={method === 'manual'}
          icon={<Copy className="size-5" />}
          title="复制 / 导入"
          badge={doc.mode !== 'ai' ? (copied ? '已复制，等你导入' : '当前方式') : undefined}
          hint="复制提示词给外部 AI，再粘贴它的回复"
          onClick={() => setMethod('manual')}
        />
        <MethodTab
          active={method === 'ai'}
          icon={<Sparkles className="size-5" />}
          title="一键 AI 出补漏题"
          badge={doc.mode === 'ai' ? '当前方式' : undefined}
          hint="AI 直接出题，出题前确认模型"
          onClick={() => setMethod('ai')}
        />
      </div>

      <div role="tabpanel" className="mt-2 rounded-2xl border border-qf-border/70 bg-qf-glass px-4 py-3">
        <RemediationOptionFields keys={fields} draft={options.draft} edit={options.edit} />
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-qf-border/60 pt-3">
          {method === 'manual' ? (
            <>
              <button type="button" onClick={() => run('copy')} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">
                {copied && !dirty ? <Check className="size-4" /> : <Copy className="size-4" />} {copied && !dirty ? '再复制一次提示词' : '复制出题提示词'}
              </button>
              <button type="button" onClick={() => run('paste')} className="flex items-center gap-1.5 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink hover:bg-qf-glass-hover">
                <ClipboardPaste className="size-4" /> 粘贴回复导入
              </button>
            </>
          ) : (
            <button type="button" onClick={() => run('ai')} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">
              <Sparkles className="size-4" /> 选模型并出题{pendingCount ? `（${pendingCount} 道）` : ''}
            </button>
          )}
          <span className="min-w-0 flex-1 text-right text-[11.5px] leading-snug text-qf-faint">
            {dirty || switching
              ? '设置有改动，点左边按钮时一起生效'
              : method === 'manual'
                ? `${batchText}${pendingCount ? `${pendingCount} 道错题待出题` : '复制后去外部 AI，回来粘贴即可'}`
                : `${batchText}之后答错也会按这里的设置自动出题`}
          </span>
        </div>
      </div>
    </section>
  )
}
