import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ListChecks, Undo2 } from 'lucide-react'
import { cn } from '@/shared/lib/utils'

const ICON_BUTTON = 'qf-press flex size-10 items-center justify-center rounded-xl text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink disabled:opacity-30'

/**
 * 底栏：左边是本段充能条（答题反馈的落点），右边只有一个主按钮「下一题」；
 * 撤销、上一题退成小图标，悬停显示快捷键。
 */
export function QuizFlowFooter({
  lead,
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
  lead: ReactNode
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
    <footer className="flex items-center gap-2">
      <div className="min-w-0 max-w-[420px] flex-1">{lead}</div>
      <span className="flex-1" />
      {extra}
      <button type="button" onClick={onUndo} disabled={!canUndo} aria-label="撤销本题作答" title="撤销作答，重新做这道题（Ctrl+Z）" className={ICON_BUTTON}>
        <Undo2 className="size-[18px]" />
      </button>
      <button type="button" onClick={onPrev} disabled={!canPrev} aria-label="上一题" title="上一题（←）" className={ICON_BUTTON}>
        <ArrowLeft className="size-[18px]" />
      </button>
      {!canNext && finish ? (
        <button type="button" onClick={finish.onClick} className="qf-press ml-1 flex h-11 items-center gap-1.5 rounded-xl bg-qf-ok pl-5 pr-4 text-sm font-semibold text-qf-ink-on-accent">
          <ListChecks className="size-4" /> {finish.label}
        </button>
      ) : (
        <button
          key={answered ? `ready-${readyKey}` : 'idle'}
          type="button"
          onClick={onNext}
          disabled={!canNext}
          title="下一题（空格 / →）"
          className={cn(
            'qf-press ml-1 flex h-11 items-center gap-1.5 rounded-xl bg-qf-amber pl-6 pr-4 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-10px_var(--color-qf-cta-shade)] disabled:opacity-40',
            answered && canNext && 'qf-m-cta-ready',
          )}
        >
          下一题 <ArrowRight className="size-4" />
          <kbd className="qf-kbd ml-0.5">空格</kbd>
        </button>
      )}
    </footer>
  )
}
