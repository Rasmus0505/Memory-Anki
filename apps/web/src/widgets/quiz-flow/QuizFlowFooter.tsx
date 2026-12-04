import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ListChecks, Undo2 } from 'lucide-react'
import { cn } from '@/shared/lib/utils'

/**
 * 电脑端做题页底栏：真题和补漏共用同一条（撤销 · 上一题 · 下一题），只有左边的进度说明、
 * 额外按钮（真题的「接着做」）和最后一题的去向（补漏的「做完了，看下一步」）不同。
 */
export function QuizFlowFooter({
  status,
  extra,
  canUndo,
  onUndo,
  canPrev,
  onPrev,
  canNext,
  onNext,
  answered,
  readyKey,
  finish,
}: {
  status: ReactNode
  extra?: ReactNode
  canUndo: boolean
  onUndo: () => void
  canPrev: boolean
  onPrev: () => void
  canNext: boolean
  onNext: () => void
  /** 当前题已作答：「下一题」亮一下提示该走了 */
  answered: boolean
  /** 每道题答完都重播一次提示动画 */
  readyKey: string | number | null | undefined
  /** 已经是最后一题时换成这个按钮（不传就是禁用的「下一题」） */
  finish?: { label: string; onClick: () => void } | null
}) {
  return (
    <footer className="flex items-center justify-between gap-3">
      <span className="min-w-0 truncate text-xs tabular-nums text-qf-faint">{status}</span>
      <div className="flex shrink-0 gap-2">
        {extra}
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="撤销本题作答"
          title="撤销作答，重新做这道题（Ctrl+Z）"
          className="qf-press flex items-center gap-1 rounded-xl border border-qf-border px-3.5 py-2 text-sm text-qf-ink-soft disabled:opacity-40"
        >
          <Undo2 className="size-4" /> 撤销
        </button>
        <button type="button" onClick={onPrev} disabled={!canPrev} className="qf-press flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft disabled:opacity-40">
          <ArrowLeft className="size-4" /> 上一题
        </button>
        {!canNext && finish ? (
          <button type="button" onClick={finish.onClick} className="qf-press flex items-center gap-1.5 rounded-xl bg-qf-ok py-2 pl-4 pr-3 text-sm font-semibold text-qf-ink-on-accent">
            <ListChecks className="size-4" /> {finish.label}
          </button>
        ) : (
          <button
            key={answered ? `ready-${readyKey}` : 'idle'}
            type="button"
            onClick={onNext}
            disabled={!canNext}
            title="下一题（空格）"
            className={cn(
              'qf-press flex items-center gap-1.5 rounded-xl bg-qf-amber py-2 pl-5 pr-3 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-10px_var(--color-qf-cta-shade)] disabled:opacity-40',
              answered && canNext && 'qf-m-cta-ready',
            )}
          >
            下一题 <ArrowRight className="size-4" />
            <kbd className="qf-kbd ml-0.5">空格</kbd>
          </button>
        )}
      </div>
    </footer>
  )
}
