import { triggerHaptic } from '@/shared/feedback/haptics'
import {
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'

let sharedAudioCtx: AudioContext | null = null

function getAudioContext(): { ctx: AudioContext; gainScale: number } | null {
  if (typeof window === 'undefined') return null
  const settings = readReviewFeedbackSettings()
  if (!settings.soundEnabled) return null
  const gainScale = Math.max(0.05, Math.min(1, getReviewFeedbackEffectiveVolume(settings)))
  if (!sharedAudioCtx) {
    const AudioCtx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    try {
      sharedAudioCtx = new AudioCtx()
    } catch {
      return null
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined)
  }
  return { ctx: sharedAudioCtx, gainScale }
}

/** Tactile low thud when pressing an option or jelly CTA. */
export function playPwaJellyPress() {
  triggerHaptic('tap')
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(145, now)
  osc.frequency.exponentialRampToValueAtTime(74, now + 0.045)
  gain.gain.setValueAtTime(0.14 * gainScale, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.055)
}

/** Crisp release pop when flicking to the next/previous card. */
export function playPwaSwipeTick() {
  triggerHaptic('select')
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(340, now)
  osc.frequency.exponentialRampToValueAtTime(510, now + 0.036)
  gain.gain.setValueAtTime(0.09 * gainScale, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.048)
}

/** Sparkle arpeggio when the 4-6 VR charge bar fills completely. */
export function playPwaChargeBurst() {
  triggerHaptic('milestone')
  const audio = getAudioContext()
  if (!audio) return
  const { ctx, gainScale } = audio
  const now = ctx.currentTime
  const notes = [659.25, 783.99, 987.77, 1318.51, 1567.98]
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    const start = now + idx * 0.04
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.linearRampToValueAtTime(0.11 * gainScale, start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.3)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.34)
  })
}
