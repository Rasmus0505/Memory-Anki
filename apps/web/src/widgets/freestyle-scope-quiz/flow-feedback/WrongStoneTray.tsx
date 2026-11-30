import type { ActiveStoneVisual } from '../pwa-feed/PwaWrongStoneRail'
import { ClayStone } from './ClayStone'
import { stoneTierLabel } from './stoneTiming'

const MAX_VISIBLE = 10

/**
 * 电脑端错题石槽：每道答错的题是一块泥石，R 级越高越硬（陶土 → 烧砖 → 玄武岩）。
 * 正在做它的 R 级补漏题时，那块石头会抬起来轻颤；答对后在答题区中央被敲碎。
 */
export function WrongStoneTray({ stones }: { stones: readonly ActiveStoneVisual[] }) {
  const alive = stones.filter((stone) => stone.phase !== 'shattering')
  if (alive.length === 0) return null

  const priority = alive.filter((s) => s.isTarget || s.phase !== 'resting')
  const rest = alive.filter((s) => !priority.includes(s))
  const visible = [...priority, ...rest].slice(0, MAX_VISIBLE)
  const visibleIds = new Set(visible.map((s) => s.id))
  const ordered = alive.filter((s) => visibleIds.has(s.id))
  const overflow = alive.length - visible.length
  const hardest = alive.reduce((max, s) => Math.max(max, s.tier), 1)

  return (
    <div
      data-testid="wrong-stone-tray"
      className="qf-stone-tray shrink-0"
      title={`待击碎的错题 ${alive.length} 块 · 最硬 ${stoneTierLabel(hardest)}`}
      aria-label={`待击碎的错题 ${alive.length} 块`}
      role="img"
    >
      {ordered.map((stone) => {
        const lifted = stone.isTarget || stone.phase === 'cracking'
        const motion = stone.phase === 'birthing'
          ? 'qf-clay-bean-drop'
          : stone.phase === 'hardening'
            ? 'qf-stone-harden-shake'
            : stone.phase === 'cracking'
              ? 'qf-stone-crack-tremor'
              : stone.isTarget
                ? 'qf-stone-target-tremor'
                : ''
        return (
          <span
            key={stone.id}
            data-testid={`wrong-stone-${stone.id}`}
            data-stone-tier={stone.tier}
            data-stone-target={stone.isTarget ? 'true' : 'false'}
            className="relative inline-flex transition-transform duration-300"
            style={{
              transform: lifted
                ? 'translateY(-3px) scale(1.18)'
                : `rotate(${((stone.variant - 1.5) * 8).toFixed(1)}deg)`,
              zIndex: lifted ? 2 : 1,
            }}
          >
            <span className={motion}>
              <ClayStone
                variant={stone.variant}
                tier={stone.tier}
                active={stone.isTarget}
                cracks={stone.phase === 'cracking' ? 2 : stone.isTarget ? 1 : 0}
                size={24}
                showTier={stone.tier >= 2}
              />
            </span>
          </span>
        )
      })}
      {overflow > 0 ? (
        <span className="ml-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-qf-stone-badge-ink)]">
          +{overflow}
        </span>
      ) : null}
    </div>
  )
}
