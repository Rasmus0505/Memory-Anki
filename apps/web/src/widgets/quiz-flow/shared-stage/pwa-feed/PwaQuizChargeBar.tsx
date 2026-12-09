import type { CSSProperties } from 'react'
import { Flame } from 'lucide-react'
import {
  isChargeAnticipating,
  type PwaQuizBurstEvent,
  type PwaQuizChargeState,
} from './pwaQuizChargeModel'

export type PwaQuizBurstPhase = 'idle' | 'tremor' | 'burst'

/** 一段里泥豆的颜色从青泥过渡到灯黄：越接近满格越暖。 */
const OK_RAMP = [
  'var(--color-qf-sky)',
  'color-mix(in srgb, var(--color-qf-sky) 55%, var(--color-qf-ok))',
  'var(--color-qf-ok)',
  'color-mix(in srgb, var(--color-qf-ok) 50%, var(--color-qf-amber))',
  'var(--color-qf-amber)',
  'color-mix(in srgb, var(--color-qf-amber) 70%, var(--color-qf-bad))',
] as const

const CRUMB_TOKENS = [
  'var(--color-qf-amber)',
  'var(--color-qf-ok)',
  'var(--color-qf-sky)',
  'var(--color-qf-variant)',
] as const

function okTone(index: number, target: number) {
  const span = Math.max(1, target - 1)
  const pos = Math.round((index / span) * (OK_RAMP.length - 1))
  return OK_RAMP[Math.max(0, Math.min(OK_RAMP.length - 1, pos))]
}

/**
 * 4–6 题一段的粘土进度条：每答一题，一颗泥豆“啪”地落进凹槽；
 * 答错的那颗是陶红色并带一个指印凹坑；差一颗满时最后一个凹槽会呼吸；
 * 满格时泥豆挤成一整条、抖一下、迸出泥屑。
 */
export function PwaQuizChargeBar({
  charge,
  burst,
  burstPhase = burst ? 'burst' : 'idle',
  size = 'compact',
}: {
  charge: PwaQuizChargeState
  burst: PwaQuizBurstEvent | null
  burstPhase?: PwaQuizBurstPhase
  size?: 'compact' | 'roomy'
}) {
  const celebrating = burst !== null && burstPhase !== 'idle'
  const isTremor = burst !== null && burstPhase === 'tremor'
  const isBurst = burst !== null && burstPhase === 'burst'
  const target = celebrating ? burst.target : charge.target
  const current = celebrating ? burst.target : charge.current
  const slots = celebrating ? burst.slots : charge.slots
  const anticipating = !celebrating && isChargeAnticipating(charge)
  const crumbCount = burst?.perfect ? 16 : 11
  const roomy = size === 'roomy'
  const beanHeight = roomy ? 12 : 10

  return (
    <div
      data-testid="pwa-quiz-charge-bar"
      data-charge-phase={isTremor ? 'tremor' : isBurst ? 'burst' : anticipating ? 'anticipate' : 'idle'}
      data-charge-size={size}
      aria-label={`本段 ${current}/${target}`}
      className={`relative flex shrink-0 items-center gap-2.5 px-0.5 ${roomy ? 'h-7' : 'h-6'}`}
    >
      <div
        className={`qf-clay-groove relative flex flex-1 items-center rounded-full p-[3px] transition-[gap] duration-300 ${
          isTremor ? 'qf-charge-tremor' : ''
        } ${isBurst ? 'qf-clay-bar-merged gap-0' : 'gap-[5px]'}`}
      >
        {Array.from({ length: target }, (_, segIndex) => {
          const filled = segIndex < current
          const slotOutcome = slots[segIndex] ?? 'ok'
          const isAnticipateSlot = anticipating && segIndex === target - 1
          const isNewest = !celebrating && filled && segIndex === current - 1
          const tone = slotOutcome === 'bad' ? 'var(--color-qf-bad)' : okTone(segIndex, target)
          return (
            <div
              key={segIndex}
              data-slot-outcome={filled ? slotOutcome : 'empty'}
              className={`relative flex-1 ${isAnticipateSlot ? 'qf-charge-slot-anticipate' : ''}`}
              style={{ height: beanHeight }}
            >
              {!isBurst ? <span className="qf-clay-socket absolute inset-0" /> : null}
              {filled ? (
                <span
                  key={`${segIndex}-${slots.length}-${celebrating ? 'c' : 'n'}`}
                  className={`qf-clay-bean absolute inset-0 ${isNewest ? 'qf-clay-bean-drop' : ''} ${
                    slotOutcome === 'bad' ? 'qf-clay-bean-bad' : ''
                  } ${isBurst ? 'qf-clay-bean-merged' : ''}`}
                  style={{ '--qf-bean': isBurst ? 'var(--color-qf-amber)' : tone } as CSSProperties}
                />
              ) : null}
            </div>
          )
        })}

        {isBurst ? (
          <div key={burst.key} aria-hidden="true" className="pointer-events-none absolute inset-0">
            {Array.from({ length: crumbCount }, (_, idx) => {
              const angle = (idx / crumbCount) * Math.PI * 2
              const rx = Math.round(Math.cos(angle) * (54 + (idx % 3) * 22))
              const ry = Math.round(Math.sin(angle) * (16 + (idx % 3) * 8)) - 6
              const style = {
                backgroundColor: burst.perfect && idx % 2 === 0
                  ? 'var(--color-qf-amber)'
                  : CRUMB_TOKENS[idx % CRUMB_TOKENS.length],
                left: `${((idx + 0.5) / crumbCount) * 100}%`,
                '--qf-sx': `${rx}px`,
                '--qf-sy': `${ry}px`,
              } as CSSProperties
              return (
                <span
                  key={idx}
                  className={`qf-spark qf-clay-crumb absolute top-1/2 ${idx % 3 === 0 ? 'size-2' : 'size-1.5'}`}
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
          className="qf-pill-pop qf-clay-chip h-6 shrink-0 px-2.5 text-[11.5px] font-semibold"
          style={{ '--qf-chip-color': 'var(--color-qf-amber)' } as CSSProperties}
        >
          {burst.perfect ? `全对 ×${burst.count}` : `满格 ×${burst.count}`}
        </span>
      ) : (
        <div className="flex shrink-0 items-center gap-1.5">
          {charge.totalBursts > 0 ? (
            <span
              data-testid="pwa-quiz-burst-tally"
              aria-label={`已完成 ${charge.totalBursts} 轮满格`}
              className="flex items-center gap-[3px]"
            >
              {charge.totalBursts <= 4 ? (
                Array.from({ length: charge.totalBursts }, (_, idx) => (
                  <span key={idx} className="qf-clay-dot size-2 rounded-full" />
                ))
              ) : (
                <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--color-qf-amber)]">
                  ×{charge.totalBursts}
                </span>
              )}
            </span>
          ) : null}
          <span
            className={`w-8 text-right font-mono font-semibold tabular-nums transition-colors ${
              roomy ? 'text-[12.5px]' : 'text-[11.5px]'
            } ${anticipating ? 'text-[var(--color-qf-amber)]' : 'text-[var(--color-qf-muted)]'}`}
          >
            {current}/{target}
          </span>
        </div>
      )}

      {charge.combo >= 2 && !celebrating ? (
        <span
          key={`combo-${charge.combo}`}
          data-testid="pwa-quiz-combo-pill"
          className="qf-pill-pop qf-clay-chip h-6 shrink-0 px-2 text-[11px] font-semibold"
          style={{ '--qf-chip-color': 'var(--color-qf-amber)' } as CSSProperties}
        >
          <Flame className="size-3" style={{ fill: 'var(--color-qf-amber)' }} />
          <span className="tabular-nums">{charge.combo}</span>
        </span>
      ) : null}
    </div>
  )
}
