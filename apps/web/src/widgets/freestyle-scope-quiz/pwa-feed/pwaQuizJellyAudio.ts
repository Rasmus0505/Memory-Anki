import { triggerHaptic } from '@/shared/feedback/haptics'
import {
  chargeStepRate,
  getQuizAudioContext,
  playClayCue,
} from '../flow-feedback/clayAudio'
import { stoneCrackDurationMs, stoneHitCount } from '../flow-feedback/stoneTiming'

let cachedNoiseBuffer: AudioBuffer | null = null

/** D-major pentatonic ladder for harmonious escalating charge steps. */
const CHARGE_SCALE_HZ = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33] as const

function getAudioContext() {
  return getQuizAudioContext()
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer
  }
  try {
    const length = Math.floor(ctx.sampleRate * 0.6)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1
    }
    cachedNoiseBuffer = buffer
    return buffer
  } catch {
    return null
  }
}

function playFilteredNoise(
  ctx: AudioContext,
  startTime: number,
  durationSec: number,
  filterFreq: number,
  q: number,
  peakGain: number,
  endFreq?: number,
) {
  const buffer = getNoiseBuffer(ctx)
  if (!buffer) return
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(filterFreq, startTime)
  if (endFreq != null) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), startTime + durationSec)
  }
  filter.Q.setValueAtTime(q, startTime)

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0008, startTime)
  gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.012, durationSec * 0.25))
  gain.gain.exponentialRampToValueAtTime(0.0008, startTime + durationSec)

  src.connect(filter)
  filter.connect(gain)
  gain.connect(ctx.destination)
  src.start(startTime)
  src.stop(startTime + durationSec + 0.02)
}

/* -------------------------------------------------------------------------- */
/* L1: Micro-tactile (restrained, lowest weight)                               */
/* -------------------------------------------------------------------------- */

/** Tactile low thud when pressing an option or jelly CTA. */
export function playPwaJellyPress() {
  triggerHaptic('tap')
  if (playClayCue('press', { rate: 0.94 + Math.random() * 0.12, gain: 0.8 })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(145, now)
  osc.frequency.exponentialRampToValueAtTime(76, now + 0.042)
  gain.gain.setValueAtTime(0.08 * gainScale, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.048)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.052)
}

/** Crisp release pop when flicking to the next/previous card. */
export function playPwaSwipeTick() {
  triggerHaptic('select')
  if (playClayCue('swipe', { rate: 0.95 + Math.random() * 0.1 })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(340, now)
  osc.frequency.exponentialRampToValueAtTime(500, now + 0.034)
  gain.gain.setValueAtTime(0.065 * gainScale, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.045)
}

/* -------------------------------------------------------------------------- */
/* L2: 456 Charge Bar Stepping (escalating pitch + anticipation tension)       */
/* -------------------------------------------------------------------------- */

/**
 * Escalating charge step audio for slots 1..(target - 1).
 * Correct answers climb a warm pentatonic ladder; wrong answers give a soft muted clay knock.
 * On the penultimate slot (target - 1), adds a gentle suspended tension overtone.
 */
export function playPwaChargeStep({
  stepIndex,
  target,
  correct,
}: {
  stepIndex: number
  target: number
  correct: boolean
}) {
  if (!correct) {
    if (playClayCue('thud', { rate: 0.96 + Math.random() * 0.08 })) return
  } else if (playClayCue('plop', { rate: chargeStepRate(stepIndex) })) {
    if (target > 1 && stepIndex === target - 1) {
      playClayCue('plop', { rate: chargeStepRate(stepIndex) * 1.5, gain: 0.32, delay: 0.07 })
    }
    return
  }
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const isAnticipating = target > 1 && stepIndex === target - 1

  if (!correct) {
    // Soft muted clay knock: honest but gentle, never harsh
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(196, now)
    osc.frequency.exponentialRampToValueAtTime(128, now + 0.07)
    gain.gain.setValueAtTime(0.085 * gainScale, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.095)
    return
  }

  const clampedIdx = Math.max(0, Math.min(CHARGE_SCALE_HZ.length - 1, stepIndex - 1))
  const freq = CHARGE_SCALE_HZ[clampedIdx] ?? 440
  const weight = 0.085 + (clampedIdx / Math.max(1, target - 1)) * 0.04

  // Primary warm tone
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(freq, now)
  gain.gain.setValueAtTime(0.001, now)
  gain.gain.linearRampToValueAtTime(weight * gainScale, now + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.18)

  // Subtle harmonic sheen
  const overtone = ctx.createOscillator()
  const overGain = ctx.createGain()
  overtone.type = 'sine'
  overtone.frequency.setValueAtTime(freq * 2, now)
  overGain.gain.setValueAtTime(0.001, now)
  overGain.gain.linearRampToValueAtTime(weight * 0.28 * gainScale, now + 0.012)
  overGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11)
  overtone.connect(overGain)
  overGain.connect(ctx.destination)
  overtone.start(now)
  overtone.stop(now + 0.13)

  // Anticipation shimmer on the penultimate slot (1 away from full)
  if (isAnticipating) {
    const susp = ctx.createOscillator()
    const suspGain = ctx.createGain()
    susp.type = 'sine'
    const start = now + 0.055
    susp.frequency.setValueAtTime(freq * 1.498, start) // suspended 5th
    suspGain.gain.setValueAtTime(0.001, start)
    suspGain.gain.linearRampToValueAtTime(0.05 * gainScale, start + 0.02)
    suspGain.gain.exponentialRampToValueAtTime(0.001, start + 0.22)
    susp.connect(suspGain)
    suspGain.connect(ctx.destination)
    susp.start(start)
    susp.stop(start + 0.24)
  }
}

/* -------------------------------------------------------------------------- */
/* L3: 456 Charge Bar Climax (130ms pre-burst tremor → rich release chord)     */
/* -------------------------------------------------------------------------- */

/**
 * Three-stage climax when the 4-6 charge bar fills completely:
 * 1) 130ms rising micro-tremor buildup (matches bar jitter)
 * 2) Warm sub-bass impact + resonant major-9th chord release
 * 3) Extra upper-octave shimmer when the entire 4-6 round was 100% correct
 */
export function playPwaChargeBurst({
  perfect = false,
  burstCount = 1,
}: {
  perfect?: boolean
  burstCount?: number
} = {}) {
  triggerHaptic('milestone')
  if (playClayCue(perfect ? 'burst_perfect' : 'burst', { rate: Math.min(1.12, 1 + Math.max(0, burstCount - 1) * 0.02) })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime

  // Stage 1: 130ms rising tremor buildup (3 tight pulses)
  const tremorNotes = [440.0, 493.88, 587.33]
  tremorNotes.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const start = now + idx * 0.04
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.linearRampToValueAtTime((0.065 + idx * 0.018) * gainScale, start + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.042)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.048)
  })

  // Stage 2: Impact release at t = +130ms
  const impactAt = now + 0.13
  const streakBoost = Math.min(1.18, 1 + Math.max(0, burstCount - 1) * 0.04)

  // Grounding low-end thump
  const sub = ctx.createOscillator()
  const subGain = ctx.createGain()
  sub.type = 'sine'
  sub.frequency.setValueAtTime(146.83, impactAt)
  sub.frequency.exponentialRampToValueAtTime(73.42, impactAt + 0.18)
  subGain.gain.setValueAtTime(0.001, impactAt)
  subGain.gain.linearRampToValueAtTime(0.18 * streakBoost * gainScale, impactAt + 0.012)
  subGain.gain.exponentialRampToValueAtTime(0.001, impactAt + 0.24)
  sub.connect(subGain)
  subGain.connect(ctx.destination)
  sub.start(impactAt)
  sub.stop(impactAt + 0.26)

  // Warm resonant chord bloom (D4 - A4 - D5 - F#5)
  const chord = [293.66, 440.0, 587.33, 739.99]
  chord.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const start = impactAt + idx * 0.026
    osc.type = idx < 2 ? 'triangle' : 'sine'
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.linearRampToValueAtTime(0.125 * streakBoost * gainScale, start + 0.014)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.46)
  })

  // Stage 3: Perfect round bonus shimmer (crystalline upper harmonics)
  if (perfect) {
    const shimmerNotes = [1174.66, 1479.98]
    shimmerNotes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const start = impactAt + 0.07 + idx * 0.045
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, start)
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.linearRampToValueAtTime(0.085 * gainScale, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.48)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.52)
    })
  }
}

/* -------------------------------------------------------------------------- */
/* L4: R-Level Rough Stone / Clay Feedback (Highest emotional weight)          */
/* -------------------------------------------------------------------------- */

/** Earthy stone thud when a wrong answer spawns a stone flying to the left edge. */
export function playStoneBirth() {
  triggerHaptic('tap')
  if (playClayCue('stone_birth', { rate: 0.95 + Math.random() * 0.1 })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime

  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(132, now)
  osc.frequency.exponentialRampToValueAtTime(58, now + 0.095)
  gain.gain.setValueAtTime(0.14 * gainScale, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.12)

  playFilteredNoise(ctx, now, 0.06, 680, 2.2, 0.06 * gainScale, 360)
}

/** Subtle matte stone glide when an active R-level stone protrudes from the left edge. */
export function playStoneProtrude() {
  if (playClayCue('stone_tok', { rate: 1.25, gain: 0.32 })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  playFilteredNoise(ctx, ctx.currentTime, 0.095, 420, 2.8, 0.045 * gainScale, 760)
}

/** Blunt heavy thud when an R-level question is missed again and the stone hardens. */
export function playStoneHarden(tier = 2) {
  triggerHaptic('soft-fail')
  if (playClayCue('stone_harden', { rate: Math.max(0.78, 1 - Math.max(0, tier - 2) * 0.08) })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const weight = Math.min(1.25, 1 + Math.max(0, tier - 1) * 0.12)

  const sub = ctx.createOscillator()
  const subGain = ctx.createGain()
  sub.type = 'sine'
  sub.frequency.setValueAtTime(112, now)
  sub.frequency.exponentialRampToValueAtTime(48, now + 0.16)
  subGain.gain.setValueAtTime(0.17 * weight * gainScale, now)
  subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
  sub.connect(subGain)
  subGain.connect(ctx.destination)
  sub.start(now)
  sub.stop(now + 0.2)

  // Secondary stone clack
  const clack = ctx.createOscillator()
  const clackGain = ctx.createGain()
  clack.type = 'triangle'
  clack.frequency.setValueAtTime(220, now + 0.03)
  clack.frequency.exponentialRampToValueAtTime(138, now + 0.11)
  clackGain.gain.setValueAtTime(0.09 * gainScale, now + 0.03)
  clackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
  clack.connect(clackGain)
  clackGain.connect(ctx.destination)
  clack.start(now + 0.03)
  clack.stop(now + 0.13)

  playFilteredNoise(ctx, now, 0.09, 520, 1.8, 0.08 * gainScale, 260)
}

/**
 * Hero sound: crack-tremor buildup → crisp rough clay shatter → pebble scatter → warm relief tone.
 * Higher R-tiers (R2/R3 hardened stones) get longer tremor buildup and deeper shatter weight.
 */
export function playStoneShatter(tier = 1) {
  const hits = stoneHitCount(tier)
  const crackMs = stoneCrackDurationMs(tier)
  const cue = tier >= 3 ? 'shatter_r3' : tier === 2 ? 'shatter_r2' : 'shatter_r1'
  let sampled = true
  for (let hit = 0; hit < hits; hit += 1) {
    const at = (hit / hits) * crackMs
    sampled = playClayCue('stone_tok', { rate: 0.9 + hit * 0.12, gain: 0.55 + hit * 0.15, delay: at / 1000 }) && sampled
    if (hit > 0 && typeof window !== 'undefined') window.setTimeout(() => triggerHaptic('tap'), at)
  }
  triggerHaptic('tap')
  if (typeof window !== 'undefined') {
    window.setTimeout(() => triggerHaptic(tier >= 3 ? 'celebrate' : 'milestone'), crackMs)
  }
  if (sampled && playClayCue(cue, { delay: crackMs / 1000, rate: 0.97 + Math.random() * 0.06 })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const hardened = tier >= 2
  const crackDuration = hardened ? 0.27 : 0.22
  const weight = hardened ? 1.2 : 1.0

  // Phase 1: Accelerating crack-tremor clicks (building dopamine anticipation)
  const crackOffsets = hardened
    ? [0, 0.068, 0.125, 0.172, 0.21, 0.242]
    : [0, 0.065, 0.122, 0.17, 0.205]
  crackOffsets.forEach((offset, idx) => {
    const intensity = (0.045 + idx * 0.016) * weight * gainScale
    playFilteredNoise(ctx, now + offset, 0.026, 1350 + idx * 240, 3.2, intensity, 900)
  })

  // Subtle rising tension hum under the tremor
  const tension = ctx.createOscillator()
  const tensionGain = ctx.createGain()
  tension.type = 'triangle'
  tension.frequency.setValueAtTime(185, now)
  tension.frequency.exponentialRampToValueAtTime(hardened ? 310 : 275, now + crackDuration)
  tensionGain.gain.setValueAtTime(0.001, now)
  tensionGain.gain.linearRampToValueAtTime(0.055 * weight * gainScale, now + crackDuration - 0.02)
  tensionGain.gain.exponentialRampToValueAtTime(0.001, now + crackDuration + 0.02)
  tension.connect(tensionGain)
  tensionGain.connect(ctx.destination)
  tension.start(now)
  tension.stop(now + crackDuration + 0.03)

  // Phase 2: Crisp shatter burst at impact
  const burstAt = now + crackDuration
  // Deep stone break punch
  const punch = ctx.createOscillator()
  const punchGain = ctx.createGain()
  punch.type = 'sine'
  punch.frequency.setValueAtTime(hardened ? 168 : 190, burstAt)
  punch.frequency.exponentialRampToValueAtTime(52, burstAt + 0.16)
  punchGain.gain.setValueAtTime(0.2 * weight * gainScale, burstAt)
  punchGain.gain.exponentialRampToValueAtTime(0.001, burstAt + 0.18)
  punch.connect(punchGain)
  punchGain.connect(ctx.destination)
  punch.start(burstAt)
  punch.stop(burstAt + 0.2)

  // Crisp broadband clay fracture snap
  playFilteredNoise(ctx, burstAt, 0.13, 1850, 1.1, 0.17 * weight * gainScale, 620)
  playFilteredNoise(ctx, burstAt + 0.012, 0.16, 3200, 1.6, 0.1 * weight * gainScale, 1100)

  // Phase 3: Cascading pebble scatter & dust settling
  const pebbleOffsets = hardened
    ? [0.045, 0.095, 0.145, 0.195, 0.255]
    : [0.05, 0.105, 0.165, 0.22]
  pebbleOffsets.forEach((offset, idx) => {
    const pebbleGain = (0.065 - idx * 0.01) * gainScale
    if (pebbleGain > 0.008) {
      playFilteredNoise(ctx, burstAt + offset, 0.022, 2200 + idx * 320, 4.0, pebbleGain, 1400)
    }
  })

  // Phase 4: Warm emotional relief chord (clean D-major resolution)
  const reliefNotes = hardened ? [293.66, 440.0, 587.33, 739.99] : [293.66, 440.0, 587.33]
  reliefNotes.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const start = burstAt + 0.035 + idx * 0.03
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.linearRampToValueAtTime(0.095 * weight * gainScale, start + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.48)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.52)
  })
}

/** Serene clearing chime when the very last stone shatters and the left edge becomes clean. */
export function playAllStonesCleared() {
  if (playClayCue('all_clear', { delay: 0.2 })) return
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime + 0.22
  const notes = [440.0, 587.33]
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const start = now + idx * 0.11
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.linearRampToValueAtTime(0.1 * gainScale, start + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.62)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.66)
  })
}
