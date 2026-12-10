import { Brain, Flame, Layers, Sparkles, Sprout } from 'lucide-react'
import type { ReactNode } from 'react'
import type { EngineTodayCard } from '../model/types'
import './engine.css'

const LINE_ICON: Record<EngineTodayCard['lines'][number]['kind'], ReactNode> = {
  memory: <Brain />,
  depth: <Layers />,
  cured: <Flame />,
  new: <Sprout />,
}

/**
 * 「今日达标」卡的内容（白皮书 6.3）：最多四行变化、今天巩固的区域、一句教练点评、两个按钮。
 * 外壳（电脑居中卡 / 手机底部抽屉）由调用方决定。
 */
export function TodayCardView({
  card,
  onContinue,
  onFinish,
}: {
  card: EngineTodayCard | null
  onContinue: () => void
  onFinish: () => void
}) {
  const maxPoints = Math.max(1, ...(card?.regions.map((r) => r.points) ?? [1]))
  return (
    <div className="le-today flex flex-col gap-4">
      <header className="flex items-center gap-2.5">
        <span className="le-today-badge grid size-10 place-items-center rounded-2xl bg-qf-gold/20 text-qf-gold-deep">
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-tight">今日达标</h2>
          <p className="text-xs text-qf-muted tabular-nums">
            {card ? `答了 ${card.answers} 题，对 ${card.correct} 题` : '正在汇总今天的变化…'}
          </p>
        </div>
      </header>

      {card?.lines.length ? (
        <ul className="flex flex-col gap-2">
          {card.lines.map((line, i) => (
            <li
              key={line.kind}
              className="le-today-line flex items-start gap-2.5 text-sm leading-snug"
              style={{ animationDelay: `${120 + i * 90}ms` }}
            >
              <span className="mt-0.5 shrink-0 text-qf-gold-deep [&_svg]:size-4">{LINE_ICON[line.kind]}</span>
              <span className="min-w-0">{line.text}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {card?.regions.length ? (
        <section aria-label="今天巩固的区域" className="flex flex-col gap-1.5">
          <h3 className="text-xs text-qf-muted">今天巩固的区域</h3>
          {card.regions.map((region) => (
            <div key={region.palace_id} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate" title={region.title}>{region.title}</span>
              <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-qf-glass">
                <span className="block h-full rounded-full bg-qf-ok" style={{ width: `${(region.points / maxPoints) * 100}%` }} />
              </span>
              <span className="w-10 shrink-0 text-right tabular-nums text-qf-muted">{region.points} 点</span>
            </div>
          ))}
        </section>
      ) : null}

      {card ? <p className="rounded-xl bg-qf-glass px-3 py-2 text-sm leading-relaxed text-qf-ink-soft">{card.coach}</p> : null}

      <footer className="flex gap-2">
        <button
          type="button"
          onClick={onFinish}
          className="h-10 flex-1 rounded-xl border border-qf-border text-sm font-medium text-qf-ink transition-colors hover:bg-qf-glass-hover"
        >
          收工
        </button>
        <button
          type="button"
          autoFocus
          onClick={onContinue}
          className="h-10 flex-1 rounded-xl bg-qf-amber text-sm font-semibold text-qf-ink-on-accent transition-transform active:scale-[0.98]"
        >
          继续刷
        </button>
      </footer>
    </div>
  )
}
