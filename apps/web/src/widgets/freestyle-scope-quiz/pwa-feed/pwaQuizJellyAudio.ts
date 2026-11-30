import { triggerHaptic } from '@/shared/feedback/haptics'
import {
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import { SOUND_LAYERS, playLayeredSound, type SoundPlayer } from '@/shared/feedback/soundEngine'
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
/* L2: 456 充能（果冻上行）与答错（温木）                                        */
/* -------------------------------------------------------------------------- */

export function playPwaChargeStep({
  stepIndex,
  target,
  correct,
}: {
  stepIndex: number
  target: number
  correct: boolean
}) {
  const volume = currentVolume()
  if (volume <= 0) return

  if (!correct) {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', volume, (p) => {
      p.fx.thump(0, 130, 0.55)
      p.n(-8, 10, 0.3, 0.08)
    })
    return
  }

  const idx = Math.max(0, Math.min(5, stepIndex - 1))
  const isAnticipating = target > 1 && stepIndex === target - 1
  playLayeredSound(SOUND_LAYERS.act('bubble'), 'action', volume, (p) => {
    p.n(-5 + idx, 0, 0.5 + idx * 0.05, 0.18)
    if (isAnticipating) {
      p.n(-2 + idx, 70, 0.25, 0.25)
    }
  })
}

/* -------------------------------------------------------------------------- */
/* L4: 充满爆发 / 全对爆发（温木低音 + 卡林巴 + 晶透高音）                       */
/* -------------------------------------------------------------------------- */

function burstRecipe(p: SoundPlayer) {
  ;[-2, -1, 0].forEach((d, i) => p.n(d, i * 40, 0.35 + i * 0.1, 0.05))
  p.fx.thump(130, 110, 0.6)
  p.fx.whoosh(120, 260, 'up', 0.3)
  ;[-5, -2, 0, 2].forEach((d, i) => p.n(d, 130 + i * 26, 0.55, 0.6))
}

export function playPwaChargeBurst({
  perfect = false,
}: {
  perfect?: boolean
  burstCount?: number
} = {}) {
  triggerHaptic('milestone')
  const volume = currentVolume()
  if (volume <= 0) return
  playLayeredSound(SOUND_LAYERS.celebrate, 'celebrate', volume, (p) => {
    burstRecipe(p)
    if (perfect) {
      ;[5, 7, 8].forEach((d, i) => p.n(d, 220 + i * 55, 0.4, 0.6))
      p.fx.shimmer(400, 0.25)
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
