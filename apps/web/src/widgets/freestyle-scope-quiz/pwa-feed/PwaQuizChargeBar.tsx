import type { CSSProperties } from 'react'
import { Flame, Sparkles, Zap } from 'lucide-react'
import type { PwaQuizBurstEvent, PwaQuizChargeState } from './pwaQuizChargeModel'

const SPARK_TOKENS = [
  'var(--color-qf-sky)',
  'var(--color-qf-violet)',
  'var(--color-qf-amber)',
  'var(--color-qf-ok)',
  'var(--color-qf-variant)',
  'var(--color-qf-bad)',
] as const

export function PwaQuizChargeBar({
  charge,
  burst,
}: {
  charge: PwaQuizChargeState
  burst: PwaQuizBurstEvent | null
}) {
  const celebrating = burst !== null
  const target = celebrating ? burst.target : charge.target
  const current = celebrating ? burst.target : charge.current

  return (
    <div
      data-testid="pwa-quiz-charge-bar"
      className="relative flex h-7 shrink-0 items-center gap-2.5"
    >
      <div className="flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--color-qf-muted)]">
        <Zap
          className="size-3.5 transition-colors duration-300"
          style={{
            color: celebrating
              ? 'var(--color-qf-amber)'
              : current > 0
                ? 'var(--color-qf-sky)'
                : 'var(--color-qf-faint)',
            fill: celebrating ? 'var(--color-qf-amber)' : 'none',
          }}
        />
        <span>充能</span>
      </div>

      <div className="relative flex flex-1 items-center gap-1.5">
        {Array.from({ length: target }, (_, segIndex) => {
          const filled = segIndex < current
          const pos = target > 1 ? (segIndex / (target - 1)) * 100 : 0
          return (
            <div
              key={segIndex}
              className="qf-charge-track relative h-2 flex-1 overflow-hidden rounded-full"
            >
              <div
                className="qf-charge-fill absolute inset-0 origin-left rounded-full transition-[transform,opacity] duration-300 ease-out"
                style={{
                  backgroundSize: `${target * 100}% 100%`,
                  backgroundPosition: `${pos}% 0`,
                  transform: `scaleX(${filled ? 1 : 0})`,
                  opacity: filled ? 1 : 0,
                }}
              />
            </div>
          )
        })}

        {celebrating ? (
          <div
            key={burst.key}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-1 -inset-y-1.5 rounded-full"
          >
            <div className="qf-charge-burst-glow absolute inset-0 overflow-hidden rounded-full">
              <div
                className="qf-shimmer-sweep absolute inset-y-0 w-1/3"
                style={{
                  background: 'linear-gradient(90deg, transparent, var(--color-qf-shimmer), transparent)',
                }}
              />
            </div>
            {Array.from({ length: 10 }, (_, idx) => {
              const angle = (idx / 10) * Math.PI * 2
              const rx = Math.round(Math.cos(angle) * (42 + (idx % 2) * 20))
              const ry = Math.round(Math.sin(angle) * (14 + (idx % 3) * 6))
              const style = {
                backgroundColor: SPARK_TOKENS[idx % SPARK_TOKENS.length],
                '--qf-sx': `${rx}px`,
                '--qf-sy': `${ry}px`,
              } as CSSProperties
              return (
                <span
                  key={idx}
                  className="qf-spark absolute left-1/2 top-1/2 size-1.5 rounded-full"
                  style={style}
                />
              )
            })}
          </div>
        ) : null}
      </div>

      {celebrating ? (
        <span
          key={`burst-${burst.key}`}
          data-testid="pwa-quiz-charge-burst"
          className="qf-pill-pop qf-chip h-6 shrink-0 px-2.5 text-[11px] font-semibold"
          style={{ '--qf-chip-color': 'var(--color-qf-amber)' } as CSSProperties}
        >
          <Sparkles className="size-3" />
          满格 ×{burst.count}
        </span>
      ) : (
        <span className="w-7 shrink-0 text-right font-mono text-[11.5px] font-semibold tabular-nums text-[var(--color-qf-muted)]">
          {current}/{target}
        </span>
      )}

      {charge.combo >= 2 && !celebrating ? (
        <span
          key={`combo-${charge.combo}`}
          data-testid="pwa-quiz-combo-pill"
          className="qf-pill-pop qf-chip h-6 shrink-0 px-2 text-[11px] font-semibold"
          style={{ '--qf-chip-color': 'var(--color-qf-amber)' } as CSSProperties}
        >
          <Flame className="size-3" style={{ fill: 'var(--color-qf-amber)' }} />
          <span className="tabular-nums">{charge.combo}</span>
        </span>
      ) : null}
    </div>
  )
}
