import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { HeroShatterEvent } from '../pwa-feed/usePwaWrongStones'
import { ClayStone, STONE_PATHS, stonePalette } from './ClayStone'
import { STONE_SHATTER_MS, stoneCrackDurationMs, stoneHitCount, stoneTierLabel } from './stoneTiming'

type HeroPhase = { kind: 'hit'; hit: number } | { kind: 'burst' } | { kind: 'done' }

interface Shard {
  dx: number
  dy: number
  lift: number
  rot: number
  size: number
  clip: string
  tone: 'fill' | 'facet' | 'stroke'
  delay: number
}

const SHARD_CLIPS = [
  'polygon(10% 0%, 100% 20%, 80% 100%, 0% 72%)',
  'polygon(0% 26%, 72% 0%, 100% 78%, 24% 100%)',
  'polygon(18% 6%, 92% 0%, 100% 64%, 40% 100%, 0% 58%)',
  'polygon(0% 0%, 100% 34%, 56% 100%)',
]

/** 伪随机但可复现：同一块石头每次碎法一样，测试也稳定。 */
function seeded(seed: number) {
  let x = (seed * 2654435761) >>> 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return ((x >>> 0) % 10000) / 10000
  }
}

function buildShards(stoneId: number, tier: number): Shard[] {
  const rand = seeded(stoneId + tier * 7919)
  const count = 10 + Math.min(3, tier) * 4
  const reach = 90 + Math.min(3, tier) * 26
  return Array.from({ length: count }, (_, idx) => {
    const angle = (idx / count) * Math.PI * 2 + rand() * 0.6
    const dist = reach * (0.55 + rand() * 0.6)
    return {
      dx: Math.round(Math.cos(angle) * dist),
      dy: Math.round(Math.sin(angle) * dist * 0.7 + 60 + rand() * 50),
      lift: Math.round(-30 - rand() * 46),
      rot: Math.round((rand() - 0.5) * 540),
      size: Math.round(7 + rand() * (8 + tier * 2)),
      clip: SHARD_CLIPS[idx % SHARD_CLIPS.length],
      tone: idx % 3 === 0 ? 'facet' : idx % 3 === 1 ? 'fill' : 'stroke',
      delay: Math.round(rand() * 40),
    }
  })
}

/**
 * 错题被 R 级题答对时，在答题区中央放大重演一次粉碎：
 * 石块弹出 → 按 R 级敲 1–3 下（每下裂一道）→ 碎片带抛物线飞散 + 泥尘 → 印章。
 * 全程不拦截点击，不挡下一题。
 */
export function StoneShatterHero({ event }: { event: HeroShatterEvent | null }) {
  const [phase, setPhase] = useState<HeroPhase>({ kind: 'done' })
  const tier = event?.tier ?? 1

  useEffect(() => {
    if (!event) {
      setPhase({ kind: 'done' })
      return
    }
    const hits = stoneHitCount(event.tier)
    const crackMs = stoneCrackDurationMs(event.tier)
    const timers: number[] = []
    setPhase({ kind: 'hit', hit: 0 })
    for (let hit = 1; hit < hits; hit += 1) {
      timers.push(window.setTimeout(() => setPhase({ kind: 'hit', hit }), (hit / hits) * crackMs))
    }
    timers.push(window.setTimeout(() => setPhase({ kind: 'burst' }), crackMs))
    timers.push(window.setTimeout(() => setPhase({ kind: 'done' }), crackMs + STONE_SHATTER_MS + 480))
    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
  }, [event])

  const shards = useMemo(
    () => (event ? buildShards(event.stoneId, event.tier) : []),
    [event],
  )

  if (!event || phase.kind === 'done') return null
  const palette = stonePalette(tier, true)
  const label = event.allCleared ? '错题清空' : `${stoneTierLabel(tier)} 击碎`

  return (
    <div
      data-testid="stone-shatter-hero"
      data-hero-phase={phase.kind}
      data-hero-tier={tier}
      aria-live="polite"
      className="pointer-events-none absolute inset-0 z-40 flex items-start justify-center overflow-visible pt-[18%]"
    >
      <span className="sr-only">{label}</span>
      <div className="relative" style={{ width: 96, height: 96 }}>
        {phase.kind === 'hit' ? (
          <div key={`hit-${phase.hit}`} className={phase.hit === 0 ? 'qf-hero-stone-in' : 'qf-hero-stone-hit'}>
            <ClayStone variant={event.variant} tier={tier} active cracks={phase.hit + 1} size={96} />
          </div>
        ) : (
          <>
            <span className="qf-hero-dust absolute left-1/2 top-1/2 size-28 rounded-full" style={{ backgroundColor: 'var(--color-qf-stone-dust)' }} />
            <span className="qf-hero-dust absolute left-1/2 top-1/2 size-40 rounded-full" style={{ backgroundColor: 'var(--color-qf-stone-dust-soft)', animationDelay: '60ms' }} />
            <span className="qf-hero-flash absolute left-1/2 top-1/2 size-24 rounded-full" />
            {shards.map((shard, idx) => (
              <span
                key={idx}
                className="qf-hero-shard absolute left-1/2 top-1/2 block"
                style={{
                  width: shard.size,
                  height: Math.max(5, shard.size - 2),
                  clipPath: shard.clip,
                  background: `radial-gradient(circle at 30% 25%, ${palette.facet}, ${palette[shard.tone]} 70%)`,
                  animationDelay: `${shard.delay}ms`,
                  '--qf-hx': `${shard.dx}px`,
                  '--qf-hy': `${shard.dy}px`,
                  '--qf-hl': `${shard.lift}px`,
                  '--qf-hr': `${shard.rot}deg`,
                } as CSSProperties}
              />
            ))}
            {/* 一圈泥块碎屑轮廓残影，像泥块炸开那一瞬的形状 */}
            <svg viewBox="0 0 28 28" width={96} height={96} className="qf-hero-ghost absolute inset-0">
              <path d={STONE_PATHS[event.variant] ?? STONE_PATHS[0]} fill="none" stroke={palette.crack} strokeWidth={0.6} strokeDasharray="2 2.4" />
            </svg>
          </>
        )}
        {phase.kind === 'burst' ? (
          <span
            className="qf-hero-stamp absolute left-1/2 top-[108px] whitespace-nowrap rounded-full px-3.5 py-1 text-[13px] font-semibold"
            style={{
              color: event.allCleared ? 'var(--color-qf-ink-on-accent)' : 'var(--color-qf-ink-strong)',
              backgroundColor: event.allCleared ? 'var(--color-qf-ok)' : palette.fill,
              boxShadow: 'var(--shadow-qf-clay)',
            }}
            aria-hidden="true"
          >
            {label}
          </span>
        ) : null}
      </div>
    </div>
  )
}
