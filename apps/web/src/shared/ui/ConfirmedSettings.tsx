import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Undo2 } from 'lucide-react'
import { cn } from '@/shared/lib/utils'

/**
 * 「先选、再确定」的设置草稿：选项只改草稿，点「确定应用」才一次性交给 `commit`（真正生效）。
 * `value` 是当前已生效的值；外面改了它（比如别处同步过来），草稿跟着更新。
 */
export function useConfirmedDraft<T extends object>(value: T, commit: (patch: Partial<T>) => void) {
  const [draft, setDraft] = useState<T>(value)
  const signature = JSON.stringify(value)
  const lastSignature = useRef(signature)
  useEffect(() => {
    if (lastSignature.current === signature) return
    lastSignature.current = signature
    setDraft(value)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在已生效的值真的变了才同步
  }, [signature])

  const changedKeys = (Object.keys(draft) as (keyof T)[]).filter((key) => JSON.stringify(draft[key]) !== JSON.stringify(value[key]))
  const dirty = changedKeys.length > 0

  const edit = useCallback((patch: Partial<T>) => setDraft((current) => ({ ...current, ...patch })), [])
  const reset = useCallback(() => setDraft(value), [value])
  const apply = useCallback(() => {
    if (!changedKeys.length) return
    commit(Object.fromEntries(changedKeys.map((key) => [key, draft[key]])) as Partial<T>)
  }, [changedKeys, commit, draft])

  return { draft, edit, dirty, reset, apply }
}

/** 草稿有改动时出现的「还原 / 确定应用」条；没改动就不占地方。 */
export function ConfirmBar({ dirty, onApply, onReset, className, tone = 'default' }: {
  dirty: boolean
  /** 刷题流（qf）界面用琥珀色按钮，其余用主题色 */
  tone?: 'default' | 'qf'
  onApply: () => void
  onReset: () => void
  className?: string
}) {
  if (!dirty) return null
  return (
    <div
      data-testid="settings-confirm-bar"
      className={cn('flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.07] px-3 py-2', className)}
    >
      <span className="text-xs text-muted-foreground">改动还没生效</span>
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={onReset} className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent">
          <Undo2 className="size-3.5" />还原
        </button>
        <button type="button" onClick={onApply} className={cn('flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold', tone === 'qf' ? 'bg-qf-amber text-qf-ink-on-accent' : 'bg-primary text-primary-foreground')}>
          <Check className="size-3.5" />确定应用
        </button>
      </div>
    </div>
  )
}
