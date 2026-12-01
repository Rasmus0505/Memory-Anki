import { triggerHaptic } from '@/shared/feedback/haptics'
import {
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import {
  SOUND_LAYERS,
  playLayeredSound,
  type MixSpec,
  type SoundPlayer,
  type SoundTier,
} from '@/shared/feedback/soundEngine'
import { stoneCrackDurationMs, stoneHitCount } from '../flow-feedback/stoneTiming'

function currentVolume(): number {
  if (typeof window === 'undefined') return 0
  const settings = readReviewFeedbackSettings()
  if (!settings.soundEnabled) return 0
  return getReviewFeedbackEffectiveVolume(settings)
}

/** 五声音阶充能步进：每多答对一格音高抬升一级。 */
const LADDER_SEMITONES = [0, 2, 4, 7, 9, 12, 14] as const

export function chargeStepRate(stepIndex: number): number {
  const semis = LADDER_SEMITONES[Math.max(0, Math.min(LADDER_SEMITONES.length - 1, stepIndex - 1))] ?? 0
  return 2 ** (semis / 12)
}

/* -------------------------------------------------------------------------- */
/* L1: 刷题流触感（果冻，干声）                                                 */
/* -------------------------------------------------------------------------- */

export function playPwaJellyPress() {
  triggerHaptic('tap')
  const volume = currentVolume()
  if (volume <= 0) return
  playLayeredSound(SOUND_LAYERS.touch('bubble'), 'micro', volume, (p) => {
    p.fx.thump(0, 150, 0.25)
    p.n(-5, 0, 0.35, 0.05)
  })
}

export function playPwaSwipeTick() {
  triggerHaptic('select')
  const volume = currentVolume()
  if (volume <= 0) return
  playLayeredSound(SOUND_LAYERS.touch('bubble'), 'micro', volume, (p) => {
    p.fx.whoosh(0, 110, 'up', 0.4)
    p.n(3, 60, 0.25, 0.05)
  })
}

/* -------------------------------------------------------------------------- */
/* L2→L3: 456 充能（音高 + 音色层 + 响度逐格递进）与答错（温木）                  */
/* -------------------------------------------------------------------------- */

export interface ChargeStepAcousticPlan {
  degree: number
  tier: SoundTier
  spec: MixSpec
  velocity: number
  duration: number
  overtoneDegree: number | null
  overtoneDelayMs: number
  overtoneVelocity: number
  overtoneDuration: number
}

const CHARGE_DEGREE_LADDER: Record<number, readonly number[]> = {
  4: [-3, 0, 3],
  5: [-3, -1, 1, 3],
  6: [-4, -2, 0, 1, 3],
}

/**
 * 为 4–6 格进度条的每一格计算音高、音色层数与响度档位：
 * - 第 1 格：纯果冻轻落（单层）
 * - 中段：渐进抬升音高并叠入卡林巴木质共鸣，后半段带轻微五度回声
 * - 倒数第 1 格（差一格满）：升至 result 档并叠入晶透高音 + 悬留双音，拉满临爆预期
 */
export function buildChargeStepPlan(stepIndex: number, target: number): ChargeStepAcousticPlan {
  const safeTarget = Math.max(2, Math.round(target))
  const clampedStep = Math.max(1, Math.min(safeTarget - 1, Math.round(stepIndex)))
  const ladder = CHARGE_DEGREE_LADDER[safeTarget]
  const progress = safeTarget <= 2 ? 1 : (clampedStep - 1) / Math.max(1, safeTarget - 2)
  const degree = ladder?.[clampedStep - 1] ?? Math.round(-3 + progress * 6)
  const isAnticipating = safeTarget > 1 && clampedStep === safeTarget - 1

  if (isAnticipating) {
    return {
      degree,
      tier: 'result',
      spec: {
        layers: [
          { timbre: 'bubble', vel: 0.65 },
          { timbre: 'kalimba', vel: 0.78 },
          { timbre: 'glass', min: 2, vel: 0.52 },
        ],
      },
      velocity: 0.72,
      duration: 0.28,
      overtoneDegree: degree + 2,
      overtoneDelayMs: 58,
      overtoneVelocity: 0.48,
      overtoneDuration: 0.34,
    }
  }

  if (clampedStep === 1) {
    return {
      degree,
      tier: 'action',
      spec: SOUND_LAYERS.act('bubble'),
      velocity: safeTarget >= 6 ? 0.44 : 0.46,
      duration: 0.14,
      overtoneDegree: null,
      overtoneDelayMs: 0,
      overtoneVelocity: 0,
      overtoneDuration: 0,
    }
  }

  const upperMid = progress >= 0.55
  const kalimbaVel = Number((0.35 + progress * 0.45).toFixed(2))
  const velocity = Number((0.46 + progress * 0.28).toFixed(2))
  const duration = Number((0.15 + progress * 0.12).toFixed(2))
  return {
    degree,
    tier: 'action',
    spec: {
      layers: [
        { timbre: 'bubble', vel: upperMid ? 0.85 : 0.92 },
        { timbre: 'kalimba', vel: kalimbaVel },
      ],
    },
    velocity,
    duration,
    overtoneDegree: upperMid ? degree + 2 : null,
    overtoneDelayMs: 48,
    overtoneVelocity: 0.26,
    overtoneDuration: 0.18,
  }
}

export function playPwaChargeStep({
  stepIndex,
  target,
  correct,
}: {
  stepIndex: number
  target: number
  correct: boolean
}) {
  if (correct) triggerHaptic('success')
  const volume = currentVolume()
  if (volume <= 0) return

  if (!correct) {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', volume, (p) => {
      p.fx.thump(0, 125, 0.5)
      p.n(-6, 8, 0.36, 0.1)
      p.n(-8, 65, 0.28, 0.14)
    })
    return
  }

  const plan = buildChargeStepPlan(stepIndex, target)
  playLayeredSound(plan.spec, plan.tier, volume, (p) => {
    p.n(plan.degree, 0, plan.velocity, plan.duration)
    if (plan.overtoneDegree != null) {
      p.n(plan.overtoneDegree, plan.overtoneDelayMs, plan.overtoneVelocity, plan.overtoneDuration)
    }
  })
}

/* -------------------------------------------------------------------------- */
/* L4: 充满爆发 / 全对爆发（温木低音 + 卡林巴 + 晶透高音）                       */
/* -------------------------------------------------------------------------- */

function burstRecipe(p: SoundPlayer, lift: number) {
  const tremorShift = lift >= 2 ? 1 : 0
  ;[-2, -1, 0].forEach((d, i) => p.n(d + tremorShift, i * 40, 0.36 + i * 0.1, 0.055))
  p.fx.thump(130, 110, 0.62)
  p.fx.whoosh(120, 260, 'up', 0.32)
  const release = lift >= 1 ? [-5, -2, 0, 3] : [-5, -2, 0, 2]
  release.forEach((d, i) => p.n(d, 130 + i * 26, 0.56, 0.62))
}

export function playPwaChargeBurst({
  perfect = false,
  burstCount = 1,
}: {
  perfect?: boolean
  burstCount?: number
} = {}) {
  triggerHaptic('milestone')
  const volume = currentVolume()
  if (volume <= 0) return
  const lift = Math.min(2, Math.max(0, Math.round(burstCount) - 1))
  playLayeredSound(SOUND_LAYERS.celebrate, 'celebrate', volume, (p) => {
    burstRecipe(p, lift)
    if (perfect) {
      const sparkle = lift >= 1 ? [5, 7, 10] : [5, 7, 8]
      sparkle.forEach((d, i) => p.n(d, 220 + i * 55, 0.42, 0.6))
      p.fx.shimmer(400, 0.28)
    }
  })
}

/* -------------------------------------------------------------------------- */
/* 错题石块：生成 / 探出 / 变硬（温木）→ 敲碎（R1/R2 结果，R3 庆祝）              */
/* -------------------------------------------------------------------------- */

export function playStoneBirth() {
  triggerHaptic('tap')
  const volume = currentVolume()
  if (volume <= 0) return
  playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', volume, (p) => {
    p.fx.thump(0, 120, 0.6)
    p.fx.crack(10, 0.25, 0.6)
  })
}

export function playStoneProtrude() {
  const volume = currentVolume()
  if (volume <= 0) return
  playLayeredSound(SOUND_LAYERS.touch('marimba'), 'micro', volume, (p) => {
    p.fx.tok(0, 0.3, 1100)
  })
}

export function playStoneHarden(tier = 2) {
  triggerHaptic('soft-fail')
  const volume = currentVolume()
  if (volume <= 0) return
  const baseFreq = Math.max(70, 105 - Math.max(0, tier - 1) * 10)
  playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', volume, (p) => {
    p.fx.thump(0, baseFreq, 0.8)
    p.fx.tok(30, 0.5, 700)
    p.fx.crack(30, 0.35, 0.5)
  })
}

export function playStoneShatter(tier = 1) {
  const hits = stoneHitCount(tier)
  const crackMs = stoneCrackDurationMs(tier)
  for (let hit = 1; hit < hits; hit += 1) {
    const at = (hit / hits) * crackMs
    if (typeof window !== 'undefined') window.setTimeout(() => triggerHaptic('tap'), at)
  }
  triggerHaptic('tap')
  if (typeof window !== 'undefined') {
    window.setTimeout(() => triggerHaptic(tier >= 3 ? 'celebrate' : 'milestone'), crackMs)
  }

  const volume = currentVolume()
  if (volume <= 0) return
  const isHero = tier >= 3
  playLayeredSound(
    isHero ? SOUND_LAYERS.celebrate : SOUND_LAYERS.result,
    isHero ? 'celebrate' : 'result',
    volume,
    (p) => {
      for (let h = 0; h < hits; h += 1) {
        p.fx.tok((h / hits) * crackMs, 0.4 + h * 0.15, 900 + h * 200)
      }
      p.fx.crack(crackMs, 0.8 + tier * 0.1, 1)
      p.fx.thump(crackMs, Math.max(75, 140 - tier * 15), 0.6 + 0.1 * tier)
      p.fx.crumble(crackMs + 20, 6 + tier * 3, 300 + tier * 80, 0.35)
      const relief = tier >= 3 ? [-5, 0, 2, 3, 5] : tier === 2 ? [0, 2, 3] : [0, 3]
      relief.forEach((d, i) => p.n(d, crackMs + 90 + i * 55, 0.45, 0.5))
    },
  )
}

export function playAllStonesCleared() {
  const volume = currentVolume()
  if (volume <= 0) return
  playLayeredSound(SOUND_LAYERS.result, 'result', volume, (p) => {
    p.n(0, 200, 0.5, 0.6)
    p.n(3, 310, 0.5, 0.7)
    p.n(5, 430, 0.45, 0.9)
    p.fx.shimmer(500, 0.25)
  })
}
