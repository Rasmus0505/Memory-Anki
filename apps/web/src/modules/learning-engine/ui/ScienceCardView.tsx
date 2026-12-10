import { cn } from '@/shared/lib/utils'
import type { ScienceCard } from '../model/science'

/** 一张科普卡：大白话在前，原理三句、出处、它在系统里体现在哪。 */
export function ScienceCardView({ card, className, variant = 'quiz' }: { card: ScienceCard; className?: string; variant?: 'quiz' | 'page' }) {
  const page = variant === 'page'
  return (
    <section
      className={cn('rounded-xl p-3 text-[13px] leading-relaxed', page ? 'le-sci-page bg-muted/60' : 'bg-qf-glass', className)}
      aria-label={`科普：${card.title}`}
    >
      <header className="flex items-baseline gap-2">
        <h4 className="font-semibold text-qf-ink">{card.title}</h4>
        <span className="truncate text-xs text-qf-faint">{card.term}</span>
        {card.exam ? <span className="ml-auto shrink-0 rounded-full bg-qf-amber/15 px-1.5 text-[11px] font-semibold text-qf-amber" title="教育心理学常见考点">★ 考点</span> : null}
      </header>
      <p className="mt-1 text-qf-ink">{card.plain}</p>
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-qf-muted">
        {card.principle.map((line) => <li key={line}>{line}</li>)}
      </ol>
      <p className="mt-1.5 text-xs text-qf-muted">在这里：{card.where}</p>
      <p className="mt-0.5 text-[11px] text-qf-faint">出处：{card.source}</p>
    </section>
  )
}
