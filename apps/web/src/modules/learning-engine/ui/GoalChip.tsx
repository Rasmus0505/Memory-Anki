import { cn } from '@/shared/lib/utils'
import type { EngineGoal } from '../model/types'
import './engine.css'

/** 顶栏的今日达标小环：今天该照顾的知识点照顾了多少。悬停看“引擎预计 vs 实际”。 */
export function GoalChip({ goal, className, onOpen }: { goal: EngineGoal | null | undefined; className?: string; onOpen?: () => void }) {
  if (!goal || goal.total <= 0) return null
  const ratio = Math.min(1, goal.done / goal.total)
  const r = 7
  const circumference = 2 * Math.PI * r
  const detail = [
    `今日目标：照顾 ${goal.total} 个知识点（到期复习 + 回马枪 + 新点），已完成 ${goal.done}`,
    goal.answers ? `答了 ${goal.answers} 题：引擎预计答对 ${goal.expected}，实际 ${goal.correct}` : null,
    goal.ripple ? `涟漪顺带巩固 ${goal.ripple} 次` : null,
    goal.reached ? '已达标，接下来都是额外练习' : null,
  ].filter(Boolean).join('\n')
  const Tag = onOpen && goal.reached ? 'button' : 'span'
  return (
    <Tag
      {...(Tag === 'button' ? { type: 'button' as const, onClick: onOpen } : {})}
      title={detail}
      aria-label={goal.reached ? '今日已达标' : `今日进度 ${goal.done} / ${goal.total}`}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2 text-xs font-semibold tabular-nums',
        goal.reached ? 'bg-qf-gold/15 text-qf-gold-deep' : 'bg-qf-glass text-qf-ink-soft',
        Tag === 'button' && 'transition-colors hover:bg-qf-gold/25',
        className,
      )}
    >
      <svg viewBox="0 0 18 18" className="size-4 -rotate-90" aria-hidden>
        <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
        <circle
          className="le-goal-ring"
          cx="9"
          cy="9"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
        />
      </svg>
      {goal.reached ? '今日达标' : `${goal.done}/${goal.total}`}
    </Tag>
  )
}
