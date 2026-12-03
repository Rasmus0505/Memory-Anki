import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { MAX_LEVEL, type ChainView } from './remediationModel'

export const STATUS_TEXT: Record<ChainView['status'], string> = {
  needs_generation: '待出题',
  generating: 'AI 出题中',
  answering: '待你作答',
  needs_next: '待出下一级',
  cleared: '已击碎',
  maxed: 'R5 未过',
  failed: '出题失败',
  open: '进行中',
  let_go: '不补了',
  deferred: '先跳过',
  mastered: '已掌握',
}

export function Stone({ state, level }: { state: 'ok' | 'bad' | 'pending' | 'empty' | 'busy'; level: number }) {
  return (
    <span
      title={`R${level}`}
      className={cn(
        'flex size-5 items-center justify-center rounded-full text-[9px] font-bold',
        state === 'ok' && 'bg-qf-ok/80 text-qf-ink-on-accent',
        state === 'bad' && 'bg-qf-bad/80 text-qf-ink-on-accent',
        state === 'pending' && 'border border-qf-amber text-qf-amber',
        state === 'busy' && 'animate-pulse border border-qf-sky text-qf-sky',
        state === 'empty' && 'border border-qf-border text-qf-faint',
      )}
    >
      {level}
    </span>
  )
}

export function stones(chain: ChainView) {
  const result: { level: number; state: 'ok' | 'bad' | 'pending' | 'empty' | 'busy' }[] = []
  for (let level = 1; level <= MAX_LEVEL; level += 1) {
    const found = chain.levels.find((item) => item.level === level)
    if (found) {
      result.push({ level, state: found.answered < found.ids.length ? 'pending' : found.wrongIds.length ? 'bad' : 'ok' })
    } else if (chain.status === 'generating' && level === chain.nextLevel) {
      result.push({ level, state: 'busy' })
    } else {
      result.push({ level, state: 'empty' })
    }
  }
  return result
}

export type ChainAction = 'deferred' | 'let_go' | 'mastered' | 'open' | 'redo' | 'import'

/** 一道错题现在能做的处理（恢复 / 先跳过 / 不补了 / 会了 / 重来 / 导入）。 */
export function chainActions(chain: ChainView): { action: ChainAction; label: string; hint: string; tone?: 'ok' | 'sky' }[] {
  const parked = chain.status === 'deferred' || chain.status === 'let_go' || chain.status === 'mastered'
  const list: { action: ChainAction; label: string; hint: string; tone?: 'ok' | 'sky' }[] = parked
    ? [{ action: 'open', label: '恢复', hint: '回到要补的列表', tone: 'sky' }]
    : [
        { action: 'deferred', label: '先跳过', hint: '挪到最后，稍后再补' },
        { action: 'let_go', label: '不补了', hint: '不再出补漏题，评分保持不变' },
        { action: 'mastered', label: '会了', hint: '记为已掌握，单元记为记得', tone: 'ok' },
      ]
  if (chain.levels.length) list.push({ action: 'redo', label: '重来', hint: '去掉最新一级的题，重出或自己导入' })
  list.push({ action: 'import', label: '导入题目', hint: '粘贴外部 AI 的回复' })
  return list
}

/** 手机上没有悬停：每行一个「⋯」，点开选处理。 */
export function RowMenu({ chain, onAction }: { chain: ChainView; onAction: (action: ChainAction) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div ref={ref} className="relative [@media(hover:hover)]:hidden">
      <button type="button" aria-label="处理这道错题" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex size-8 items-center justify-center rounded-lg text-qf-muted hover:bg-qf-glass">
        <MoreHorizontal className="size-4" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-9 z-30 w-[220px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-1.5 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
          {chainActions(chain).map((item) => (
            <button key={item.action} type="button" role="menuitem" onClick={() => { setOpen(false); onAction(item.action) }} className="block w-full rounded-xl px-3 py-2 text-left hover:bg-qf-glass-hover">
              <span className={cn('block text-[13px] font-semibold', item.tone === 'ok' ? 'text-qf-ok' : item.tone === 'sky' ? 'text-qf-sky' : 'text-qf-ink')}>{item.label}</span>
              <span className="block text-[11px] text-qf-muted">{item.hint}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
