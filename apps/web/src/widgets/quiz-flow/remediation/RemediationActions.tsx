import { useState } from 'react'
import { Check, ClipboardPaste, Copy, LoaderCircle, Sparkles } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { RemediationDoc } from './remediationModel'
import { RemediationOptionFields, type RemediationOptionKey } from './RemediationSettings'

export type RemediationMethod = 'manual' | 'ai'
export type RemediationRun = 'copy' | 'paste' | 'ai'

const FIELDS: Record<RemediationMethod, readonly RemediationOptionKey[]> = {
  manual: ['batch', 'count', 'placement'],
  ai: ['batch', 'count', 'trigger', 'placement', 'continuation'],
}

function MethodTab({ active, busy, icon, title, hint, onClick }: {
  active: boolean
  busy?: boolean
  icon: React.ReactNode
  title: string
  hint: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'relative flex min-h-[68px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition',
        active
          ? 'border-qf-amber bg-qf-amber text-qf-ink-on-accent shadow-[0_14px_30px_-16px_var(--color-qf-cta-shade)]'
          : 'border-qf-border bg-qf-glass text-qf-ink hover:border-qf-amber/50 hover:bg-qf-glass-hover',
      )}
    >
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', active ? 'bg-black/15' : 'bg-qf-amber/15 text-qf-amber')}>
        {busy ? <LoaderCircle className="size-5 animate-spin" /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[15px] font-semibold leading-tight">{title}</span>
          {active ? <Check className="size-4" aria-hidden /> : null}
        </span>
        <span className={cn('mt-0.5 block text-[12px] leading-snug', active ? 'opacity-80' : 'text-qf-muted')}>{hint}</span>
      </span>
    </button>
  )
}

/**
 * 补漏页的主操作区：上面两个大按钮就是出题方式本身——点哪个，立刻就是哪种方式（不是预览）。
 * 下面摊开这种方式的设置（改了立即生效，下一轮、别的设备也沿用）和操作按钮。
 * - 复制 / 导入：不会自动出题，也不会弹模型选择。
 * - AI 自动出题：第一次切过来时选一次模型，之后答错按设置自动出题，不再弹窗；模型随时可以换。
 */
export function RemediationActions({ doc, batchText, pendingCount, copied, modelText, onRun, onSwitchMode, onChange, onChangeModel }: {
  doc: RemediationDoc
  /** 「第 1 批 · 」之类；不分批时为空 */
  batchText: string
  pendingCount: number
  /** 这一批的提示词已经复制，正等着导入 */
  copied: boolean
  /** 自动出题会用的模型；还没确认过时为 null */
  modelText: string | null
  onRun: (run: RemediationRun) => void
  onSwitchMode: (mode: RemediationMethod) => Promise<boolean>
  onChange: (patch: Partial<RemediationDoc>) => void
  onChangeModel: () => void
}) {
  const [switching, setSwitching] = useState<RemediationMethod | null>(null)
  const method: RemediationMethod = doc.mode === 'ai' ? 'ai' : 'manual'
  const pick = (next: RemediationMethod) => {
    if (next === method || switching) return
    setSwitching(next)
    void onSwitchMode(next).finally(() => setSwitching(null))
  }
  const values = {
    placement: doc.placement, trigger: doc.trigger, continuation: doc.continuation,
    batch_mode: doc.batch_mode, batch_value: doc.batch_value,
  }
  const triggerText = doc.trigger === 'after_main' ? '真题做完后一起出题' : doc.trigger === 'inline' ? '答错当场出题，出好就接着做' : '答错就在后台出题，不打断你'

  return (
    <section data-testid="remediation-actions" className="rounded-3xl border border-qf-border bg-qf-sheet/60 p-2">
      <div role="radiogroup" aria-label="出题方式" className="grid gap-2 sm:grid-cols-2">
        <MethodTab
          active={method === 'manual'}
          busy={switching === 'manual'}
          icon={<Copy className="size-5" />}
          title="复制 / 导入"
          hint="自己用外部 AI 出题，不自动出、不弹窗"
          onClick={() => pick('manual')}
        />
        <MethodTab
          active={method === 'ai'}
          busy={switching === 'ai'}
          icon={<Sparkles className="size-5" />}
          title="AI 自动出题"
          hint={modelText ? `答错自动出 · ${modelText}` : '答错自动出，第一次选一下模型'}
          onClick={() => pick('ai')}
        />
      </div>

      <div className="mt-2 rounded-2xl border border-qf-border/70 bg-qf-glass px-4 py-3">
        <RemediationOptionFields keys={FIELDS[method]} draft={values} edit={onChange} />
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-qf-border/60 pt-3">
          {method === 'manual' ? (
            <>
              <button type="button" onClick={() => onRun('copy')} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? '再复制一次提示词' : '复制出题提示词'}
              </button>
              <button type="button" onClick={() => onRun('paste')} className="flex items-center gap-1.5 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink hover:bg-qf-glass-hover">
                <ClipboardPaste className="size-4" /> 粘贴回复导入
              </button>
            </>
          ) : pendingCount ? (
            <button type="button" onClick={() => onRun('ai')} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">
              <Sparkles className="size-4" /> 现在就出（{pendingCount} 道）
            </button>
          ) : null}
          {method === 'ai' ? (
            <button type="button" onClick={onChangeModel} className="rounded-xl px-3 py-2 text-xs text-qf-sky hover:bg-qf-glass-hover">
              {modelText ? '换模型' : '选模型'}
            </button>
          ) : null}
          <span className="min-w-0 flex-1 text-right text-[11.5px] leading-snug text-qf-faint">
            {method === 'manual'
              ? `${batchText}${pendingCount ? `${pendingCount} 道错题待出题 · ` : ''}复制后去外部 AI，回来粘贴即可`
              : `${batchText}${triggerText}`}
          </span>
        </div>
      </div>
    </section>
  )
}
