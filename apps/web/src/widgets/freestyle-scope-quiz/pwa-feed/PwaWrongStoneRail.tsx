import type { CSSProperties } from 'react'
import type { WrongStone } from './pwaWrongStoneModel'
import { ClayStone } from '../flow-feedback/ClayStone'

export type StoneVisualPhase = 'resting' | 'birthing' | 'hardening' | 'cracking' | 'shattering'

export interface ActiveStoneVisual extends WrongStone {
  phase: StoneVisualPhase
}

const MAX_VISIBLE_STONES = 8

const SHARD_VECTORS: readonly { dx: number; dy: number; rot: number; size: number }[] = [
  { dx: 36, dy: -22, rot: 48, size: 7 },
  { dx: 48, dy: -6, rot: -65, size: 6 },
  { dx: 42, dy: 14, rot: 82, size: 7 },
  { dx: 28, dy: 28, rot: -42, size: 5 },
  { dx: 18, dy: -30, rot: 110, size: 5 },
  { dx: 54, dy: 6, rot: -95, size: 4 },
  { dx: 32, dy: -12, rot: 35, size: 6 },
  { dx: 24, dy: 20, rot: -120, size: 5 },
]

function resolveStonePalette(tier: number, isTarget: boolean) {
  if (tier >= 3) {
    return {
      fill: isTarget ? 'var(--color-qf-stone-r3-fill-active)' : 'var(--color-qf-stone-r3-fill)',
      facet: isTarget ? 'var(--color-qf-stone-r3-facet-active)' : 'var(--color-qf-stone-r3-facet)',
      stroke: isTarget ? 'var(--color-qf-stone-r3-stroke-active)' : 'var(--color-qf-stone-r3-stroke)',
      crack: 'var(--color-qf-stone-r3-crack)',
    }
  }
  if (tier === 2) {
    return {
      fill: isTarget ? 'var(--color-qf-stone-r2-fill-active)' : 'var(--color-qf-stone-r2-fill)',
      facet: isTarget ? 'var(--color-qf-stone-r2-facet-active)' : 'var(--color-qf-stone-r2-facet)',
      stroke: isTarget ? 'var(--color-qf-stone-r2-stroke-active)' : 'var(--color-qf-stone-r2-stroke)',
      crack: 'var(--color-qf-stone-r2-crack)',
    }
  }
  return {
    fill: isTarget ? 'var(--color-qf-stone-r1-fill-active)' : 'var(--color-qf-stone-r1-fill)',
    facet: isTarget ? 'var(--color-qf-stone-r1-facet-active)' : 'var(--color-qf-stone-r1-facet)',
    stroke: isTarget ? 'var(--color-qf-stone-r1-stroke-active)' : 'var(--color-qf-stone-r1-stroke)',
    crack: 'var(--color-qf-stone-r1-crack)',
  }
}

export function PwaWrongStoneRail({
  stones,
  inRemediation,
}: {
  stones: readonly ActiveStoneVisual[]
  inRemediation: boolean
}) {
  if (stones.length === 0) return null

  // Always keep target / cracking / shattering / hardening stones visible inside the 8-stone slice
  const priorityStones = stones.filter(
    (s) => s.isTarget || s.phase === 'cracking' || s.phase === 'shattering' || s.phase === 'hardening',
  )
  const restStones = stones.filter((s) => !priorityStones.includes(s))
  const ordered = [...stones]
  let visible = ordered.slice(0, MAX_VISIBLE_STONES)
  const hiddenPriority = priorityStones.filter((p) => !visible.includes(p))
  if (hiddenPriority.length > 0) {
    const keepCount = Math.max(0, MAX_VISIBLE_STONES - hiddenPriority.length)
    visible = [...restStones.slice(0, keepCount), ...hiddenPriority]
  }
  const overflowCount = Math.max(0, stones.filter((s) => s.phase !== 'shattering').length - MAX_VISIBLE_STONES)

  return (
    <div
      data-testid="pwa-wrong-stone-rail"
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-start"
    >
      <div className="flex flex-col items-start">
        {visible.map((stone, idx) => {
          const palette = resolveStonePalette(stone.tier, stone.isTarget)
          const isProtruding =
            stone.isTarget ||
            stone.phase === 'cracking' ||
            stone.phase === 'shattering' ||
            stone.phase === 'hardening'
          const dimmed = inRemediation && !isProtruding
          const shardCount = stone.tier >= 2 ? 8 : 6

          return (
            <div
              key={stone.id}
              data-testid={`pwa-wrong-stone-${stone.id}`}
              data-stone-phase={stone.phase}
              data-stone-tier={stone.tier}
              data-stone-target={stone.isTarget ? 'true' : 'false'}
              className="relative transition-[transform,opacity] duration-300 ease-out"
              style={{
                marginTop: idx === 0 ? 0 : '-6px',
                zIndex: isProtruding ? 20 : 10 - (idx % 10),
                transform: isProtruding
                  ? 'translateX(4px) scale(1.12)'
                  : `translateX(-48%) rotate(${((stone.variant - 1.5) * 7).toFixed(1)}deg)`,
                opacity: dimmed ? 0.44 : 1,
              }}
            >
              {/* Main rock body */}
              {stone.phase !== 'shattering' ? (
                <div
                  className={
                    stone.phase === 'birthing'
                      ? 'qf-stone-fly-in'
                      : stone.phase === 'cracking'
                        ? stone.tier >= 2
                          ? 'qf-stone-crack-tremor-heavy'
                          : 'qf-stone-crack-tremor'
                        : stone.phase === 'hardening'
                          ? 'qf-stone-harden-shake'
                          : stone.isTarget
                            ? 'qf-stone-target-tremor'
                            : ''
                  }
                >
                  <ClayStone
                    variant={stone.variant}
                    tier={stone.tier}
                    active={stone.isTarget}
                    cracks={stone.phase === 'cracking' ? 2 : stone.isTarget || stone.tier >= 2 ? 1 : 0}
                    size={30}
                    showTier={stone.tier >= 2 || stone.isTarget}
                  />

                  {/* Tiny sand grains shaking off during crack-tremor */}
                  {stone.phase === 'cracking' ? (
                    <div className="pointer-events-none absolute inset-0">
                      <span
                        className="qf-stone-grit absolute left-4 top-5 size-1 rounded-full"
                        style={{ backgroundColor: palette.facet, '--qf-gx': '6px', '--qf-gy': '12px' } as CSSProperties}
                      />
                      <span
                        className="qf-stone-grit absolute left-2 top-6 size-1 rounded-full"
                        style={{ backgroundColor: palette.crack, '--qf-gx': '10px', '--qf-gy': '16px', animationDelay: '55ms' } as CSSProperties}
                      />
                      <span
                        className="qf-stone-grit absolute left-5 top-3 size-1 rounded-full"
                        style={{ backgroundColor: palette.fill, '--qf-gx': '12px', '--qf-gy': '8px', animationDelay: '105ms' } as CSSProperties}
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
                /* Shattering burst: rough clay shards + soft matte dust puffs */
                <div className="relative h-7 w-7">
                  {/* Brief clay dust puffs */}
                  <span
                    className="qf-stone-dust absolute left-1/2 top-1/2 h-5 w-5 rounded-full"
                    style={{ backgroundColor: 'var(--color-qf-stone-dust)' }}
                  />
                  <span
                    className="qf-stone-dust absolute left-1/2 top-1/2 h-7 w-7 rounded-full"
                    style={{ backgroundColor: 'var(--color-qf-stone-dust-soft)', animationDelay: '45ms' }}
                  />
                  {/* Jagged clay shards flying outward */}
                  {SHARD_VECTORS.slice(0, shardCount).map((vec, shardIdx) => (
                    <span
                      key={shardIdx}
                      className="qf-stone-shard absolute left-1/2 top-1/2 block"
                      style={{
                        width: `${vec.size}px`,
                        height: `${Math.max(4, vec.size - 1)}px`,
                        backgroundColor: shardIdx % 2 === 0 ? palette.fill : palette.facet,
                        border: `1px solid ${palette.stroke}`,
                        clipPath: shardIdx % 2 === 0
                          ? 'polygon(12% 0%, 100% 18%, 78% 100%, 0% 76%)'
                          : 'polygon(0% 24%, 76% 0%, 100% 82%, 20% 100%)',
                        '--qf-sx': `${vec.dx}px`,
                        '--qf-sy': `${vec.dy}px`,
                        '--qf-sr': `${vec.rot}deg`,
                      } as CSSProperties}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {overflowCount > 0 ? (
          <span
            data-testid="pwa-wrong-stone-overflow"
            className="mt-1 ml-0.5 rounded-r-md px-1 py-0.5 font-mono text-[9.5px] font-semibold tabular-nums"
            style={{
              backgroundColor: 'var(--color-qf-stone-badge-bg)',
              color: 'var(--color-qf-stone-badge-ink)',
            }}
          >
            +{overflowCount}
          </span>
        ) : null}
      </div>
    </div>
  )
}
