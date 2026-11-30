import type { CSSProperties } from 'react'
import { Flame, Sparkles, Zap } from 'lucide-react'
import {
  isChargeAnticipating,
  type PwaQuizBurstEvent,
  type PwaQuizChargeState,
} from './pwaQuizChargeModel'

export type PwaQuizBurstPhase = 'idle' | 'tremor' | 'burst'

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
  burstPhase = burst ? 'burst' : 'idle',
}: {
  charge: PwaQuizChargeState
  burst: PwaQuizBurstEvent | null
  burstPhase?: PwaQuizBurstPhase
}) {
  const celebrating = burst !== null && burstPhase !== 'idle'
  const isTremor = burst !== null && burstPhase === 'tremor'
  const isBurst = burst !== null && burstPhase === 'burst'
  const target = celebrating ? burst.target : charge.target
  const current = celebrating ? burst.target : charge.current
  const slots = celebrating ? burst.slots : charge.slots
  const anticipating = !celebrating && isChargeAnticipating(charge)
  const sparkCount = burst?.perfect ? 14 : 10

  return (
    <div
      data-testid="pwa-quiz-charge-bar"
      data-charge-phase={isTremor ? 'tremor' : isBurst ? 'burst' : anticipating ? 'anticipate' : 'idle'}
      className="relative flex h-5 shrink-0 items-center gap-2 px-0.5"
    >
      <Zap
        className={`size-3 shrink-0 transition-all duration-300 ${
          anticipating ? 'qf-charge-icon-anticipate' : ''
        } ${isBurst ? 'scale-125' : ''}`}
        style={{
          color: celebrating || anticipating
            ? 'var(--color-qf-amber)'
            : current > 0
              ? 'var(--color-qf-sky)'
              : 'var(--color-qf-faint)',
          fill: celebrating ? 'var(--color-qf-amber)' : 'none',
        }}
      />

      <div
        className={`relative flex flex-1 items-center gap-1 transition-transform duration-200 ${
          isTremor ? 'qf-charge-tremor' : ''
        }`}
      >
        {Array.from({ length: target }, (_, segIndex) => {
          const filled = segIndex < current
          const slotOutcome = slots[segIndex] ?? 'ok'
          const isAnticipateSlot = anticipating && segIndex === target - 1
          const pos = target > 1 ? (segIndex / (target - 1)) * 100 : 0
          return (
            <div
              key={segIndex}
              data-slot-outcome={filled ? slotOutcome : 'empty'}
              className={`qf-charge-track relative flex-1 overflow-hidden rounded-full transition-[height,box-shadow] duration-200 ${
                isBurst ? 'h-2' : 'h-1.5'
              } ${isAnticipateSlot ? 'qf-charge-slot-anticipate' : ''}`}
            >
              <div
                className={`${
                  slotOutcome === 'bad' ? 'qf-charge-fill-bad' : 'qf-charge-fill'
                } absolute inset-0 origin-left rounded-full transition-[transform,opacity] duration-300 ease-out`}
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

        {isBurst ? (
          <div
            key={burst.key}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-1.5 -inset-y-2 rounded-full"
          >
            <div
              className={`absolute inset-0 overflow-hidden rounded-full ${
                burst.perfect ? 'qf-charge-burst-perfect' : 'qf-charge-burst-glow'
              }`}
            >
              <div
                className="qf-shimmer-sweep absolute inset-y-0 w-1/3"
                style={{
                  background: 'linear-gradient(90deg, transparent, var(--color-qf-shimmer), transparent)',
                }}
              />
            </div>
            {Array.from({ length: sparkCount }, (_, idx) => {
              const angle = (idx / sparkCount) * Math.PI * 2
              const rx = Math.round(Math.cos(angle) * (46 + (idx % 3) * 18))
              const ry = Math.round(Math.sin(angle) * (16 + (idx % 3) * 7))
              const style = {
                backgroundColor: burst.perfect && idx % 2 === 0
                  ? 'var(--color-qf-amber)'
                  : SPARK_TOKENS[idx % SPARK_TOKENS.length],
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

      {isBurst ? (
        <span
          key={`burst-${burst.key}`}
          data-testid="pwa-quiz-charge-burst"
          className="qf-pill-pop qf-chip h-6 shrink-0 px-2.5 text-[11px] font-semibold"
          style={{ '--qf-chip-color': 'var(--color-qf-amber)' } as CSSProperties}
        >
          <Sparkles className="size-3" />
          {burst.perfect ? `全对 ×${burst.count}` : `满格 ×${burst.count}`}
        </span>
      ) : (
        <div className="flex shrink-0 items-center gap-1.5">
          {charge.totalBursts > 0 ? (
            <span
              data-testid="pwa-quiz-burst-tally"
              aria-label={`已完成 ${charge.totalBursts} 轮满格`}
              className="flex items-center gap-0.5"
            >
              {charge.totalBursts <= 4 ? (
                Array.from({ length: charge.totalBursts }, (_, idx) => (
                  <span
                    key={idx}
                    className="size-1.5 rounded-full bg-[var(--color-qf-amber)]/80"
                  />
                ))
              ) : (
                <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--color-qf-amber)]">
                  ×{charge.totalBursts}
                </span>
              )}
            </span>
          ) : null}
          <span
            className={`w-7 text-right font-mono text-[11.5px] font-semibold tabular-nums transition-colors ${
              anticipating ? 'text-[var(--color-qf-amber)]' : 'text-[var(--color-qf-muted)]'
            }`}
          >
            {current}/{target}
          </span>
        </div>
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
