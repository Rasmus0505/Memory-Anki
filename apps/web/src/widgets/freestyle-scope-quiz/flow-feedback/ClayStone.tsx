import { useId } from 'react'

/** 四种圆润的泥块轮廓（28×28），由题号决定，同一道错题永远是同一块。 */
export const STONE_PATHS: readonly string[] = [
  'M6 5 Q12 0.5 19 2.5 Q26 5 26.5 13 Q27 21 20.5 25 Q13 28 7 24.5 Q1.5 20 2 12.5 Q2.5 7.5 6 5 Z',
  'M8 3 Q15 0.5 21 3 Q27 7 26 15 Q25 23 17.5 26 Q10 27.5 5 23 Q1 18 2.5 10.5 Q4 5 8 3 Z',
  'M5 7 Q9 1.5 16 2 Q24 2.5 26.5 10 Q28 18 23 23.5 Q17 28 10 26 Q3 23.5 2 16 Q1.5 10.5 5 7 Z',
  'M7 3.5 Q14 0.5 20.5 3.5 Q26.5 7 25.5 14.5 Q25 22 18.5 25.5 Q11 28.5 5.5 24 Q1 19.5 2 12 Q3 6 7 3.5 Z',
]

/** 裂纹按敲击次数逐条出现：第一下主裂、第二下分叉、第三下碎网。 */
const CRACKS: readonly (readonly string[])[] = [
  ['M14 3 L12.5 10 L16.5 14.5 L13.5 24', 'M12.5 10 L6 13.5 M16.5 14.5 L23 12.5', 'M13.5 24 L9 21 M16 18 L21 21.5 M8 8 L12.5 10'],
  ['M16 3 L13 11.5 L18 16.5 L11.5 25', 'M13 11.5 L6 15.5 M18 16.5 L24 18.5', 'M11.5 25 L8 21 M20 8 L16 12 M15 21 L20 23'],
  ['M12 2.5 L16 10.5 L11 16 L16 25', 'M16 10.5 L23 8.5 M11 16 L4 18', 'M16 25 L20 21 M8 9 L12 12 M19 15 L24 16'],
  ['M15 3 L11 11 L16 18 L13 25.5', 'M11 11 L4 13 M16 18 L23 15', 'M13 25.5 L8.5 22.5 M18 7 L14 10 M10 18 L6 21'],
]

const SPECKS: readonly [number, number, number][] = [
  [9, 9, 0.9], [18, 7, 0.7], [20, 17, 1], [11, 19, 0.8], [15, 13, 0.6], [7, 15, 0.6],
]

export function stonePalette(tier: number, active: boolean) {
  const key = tier >= 3 ? 'r3' : tier === 2 ? 'r2' : 'r1'
  const suffix = active ? '-active' : ''
  return {
    fill: `var(--color-qf-stone-${key}-fill${suffix})`,
    facet: `var(--color-qf-stone-${key}-facet${suffix})`,
    stroke: `var(--color-qf-stone-${key}-stroke${suffix})`,
    crack: `var(--color-qf-stone-${key}-crack)`,
  }
}

export function ClayStone({
  variant,
  tier,
  active = false,
  cracks = 0,
  size = 28,
  showTier = false,
  className,
}: {
  variant: 0 | 1 | 2 | 3
  tier: number
  active?: boolean
  /** 0–3：已经出现几道裂纹。 */
  cracks?: number
  size?: number
  showTier?: boolean
  className?: string
}) {
  const gid = useId().replace(/:/g, '')
  const palette = stonePalette(tier, active)
  const path = STONE_PATHS[variant] ?? STONE_PATHS[0]
  const crackSet = CRACKS[variant] ?? CRACKS[0]
  const visibleCracks = Math.max(0, Math.min(3, cracks))

  return (
    <svg
      viewBox="0 0 28 28"
      width={size}
      height={size}
      className={className}
      style={{ overflow: 'visible', filter: 'drop-shadow(0 3px 4px var(--color-qf-stone-shadow))' }}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`clay-body-${gid}`} cx="34%" cy="28%" r="78%">
          <stop offset="0%" stopColor={palette.facet} />
          <stop offset="58%" stopColor={palette.fill} />
          <stop offset="100%" stopColor={palette.stroke} />
        </radialGradient>
      </defs>
      <path d={path} fill={`url(#clay-body-${gid})`} stroke={palette.stroke} strokeWidth={0.8} strokeLinejoin="round" />
      {/* 捏泥留下的高光：左上一抹软白 */}
      <ellipse cx="10.5" cy="8.5" rx="4.6" ry="2.6" fill="var(--color-qf-stone-sheen)" transform="rotate(-24 10.5 8.5)" />
      {tier === 2 ? (
        <path d="M4.5 16.5 Q14 13 24.5 17.5" fill="none" stroke={palette.stroke} strokeWidth={1.1} strokeLinecap="round" opacity={0.7} />
      ) : null}
      {tier >= 3
        ? SPECKS.map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={palette.facet} opacity={0.75} />
        ))
        : null}
      {crackSet.slice(0, visibleCracks).map((d, idx) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke={palette.crack}
          strokeWidth={idx === 0 ? 1.5 : 1.15}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="qf-clay-crack-draw"
        />
      ))}
      {showTier ? (
        <text
          x="14"
          y="17.6"
          textAnchor="middle"
          fontSize="8.5"
          fontWeight={700}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fill="var(--color-qf-stone-tier-ink)"
          stroke={palette.stroke}
          strokeWidth={0.5}
          paintOrder="stroke"
        >
          {tier}
        </text>
      ) : null}
    </svg>
  )
}
