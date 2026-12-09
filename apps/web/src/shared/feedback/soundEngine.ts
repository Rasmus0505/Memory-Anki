/**
 * Memory Anki 统一音效引擎（五音色四层混搭，零外部音频资源）。
 *
 * 五种音色全部落在 D 大调五声音阶，按四个层级分工：
 * - L1 触感（干声、最轻）：极简（界面/打字/翻页）、果冻（刷题按压/滑动）
 * - L2 动作（小房间、中等）：卡林巴（前进/展开/评分/答对）、温木（收起/删除/出错/石块）、果冻（充能）
 * - L3 结果（双层、较响）：卡林巴主旋律 + 晶透高音点亮
 * - L4 庆祝（三层、最响）：温木低音托底 + 卡林巴 + 晶透高音
 */

import { REVIEW_FEEDBACK_EFFECTIVE_VOLUME_MAX } from '@/shared/feedback/reviewFeedbackSettings'

export type SoundTimbre = 'glass' | 'kalimba' | 'marimba' | 'bubble' | 'tick'
export type SoundTier = 'micro' | 'action' | 'result' | 'celebrate'

export interface LayerEntry {
  timbre: SoundTimbre
  min?: number
  max?: number
  vel?: number
}

export interface MixSpec {
  layers: readonly LayerEntry[]
  dry?: boolean
}

export interface SoundPlayer {
  n: (deg: number, ms: number, vel?: number, dur?: number) => void
  fx: {
    whoosh: (ms: number, lenMs: number, dir: 'up' | 'down', vel: number) => void
    thump: (ms: number, freq: number, vel: number) => void
    crack: (ms: number, vel: number, bright?: number) => void
    tok: (ms: number, vel: number, freq?: number) => void
    crumble: (ms: number, count: number, lenMs: number, vel: number) => void
    paper: (ms: number, dir: 'fwd' | 'back', vel: number) => void
    click: (ms: number, vel: number) => void
    shimmer: (ms: number, vel: number) => void
  }
}

export const SOUND_LAYERS = {
  touch: (timbre: SoundTimbre): MixSpec => ({ layers: [{ timbre }], dry: true }),
  act: (timbre: SoundTimbre): MixSpec => ({ layers: [{ timbre }] }),
  result: {
    layers: [
      { timbre: 'kalimba' as const },
      { timbre: 'glass' as const, min: 2, vel: 0.5 },
    ],
  } satisfies MixSpec,
  celebrate: {
    layers: [
      { timbre: 'marimba' as const, max: 0, vel: 0.7 },
      { timbre: 'kalimba' as const, vel: 0.7 },
      { timbre: 'glass' as const, min: 2, vel: 0.6 },
    ],
  } satisfies MixSpec,
} as const

/** 四档响度系数：保证 L1 触感 < L2 动作 < L3 结果 < L4 庆祝 的清晰层级。 */
export const TIER_GAIN: Record<SoundTier, number> = {
  micro: 0.24,
  action: 0.48,
  result: 0.74,
  celebrate: 1.0,
}

/* -------------------------------------------------------------------------- */
/* Shared AudioContext & iOS Safari PWA unlock                                */
/* -------------------------------------------------------------------------- */

let sharedAudioContext: AudioContext | null = null

/** A sound queued before the context is running is dropped after this. */
const PENDING_SOUND_MAX_AGE_MS = 450
/** Keep short tones off a currentTime that WebKit has already consumed. */
const AUDIO_SCHEDULE_LEAD_S = 0.03

type PendingSound = {
  at: number
  play: (context: AudioContext) => void
}

let pendingSound: PendingSound | null = null
let stateListenerContext: AudioContext | null = null

function resolveAudioContextConstructor() {
  if (typeof window === 'undefined') return null
  return (
    window.AudioContext
    ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    ?? null
  )
}

function isAudible(context: AudioContext) {
  return context.state === 'running'
}

/**
 * True when the browser can never make this context audible again, so it must be
 * replaced. Only `closed` is terminal. Mobile Safari's `interrupted` state looks
 * dead but resumes fine once the app is back in the foreground with a user gesture,
 * so replacing it on every wake-up would churn contexts for nothing.
 */
function isDeadContext(context: AudioContext) {
  return (context.state as string) === 'closed'
}

/** Drop a context the browser will never resume, so the next sound builds a fresh one. */
function discardDeadContext() {
  if (!sharedAudioContext || !isDeadContext(sharedAudioContext)) return
  sharedAudioContext = null
  stateListenerContext = null
  pendingSound = null
}

function flushPendingSound(context: AudioContext) {
  const pending = pendingSound
  if (!pending || !isAudible(context)) return
  pendingSound = null
  if (Date.now() - pending.at > PENDING_SOUND_MAX_AGE_MS) return
  try {
    pending.play(context)
  } catch {
    // Audio must never break the interaction that triggered it.
  }
}

function attachStateListener(context: AudioContext) {
  if (stateListenerContext === context || typeof context.addEventListener !== 'function') return
  stateListenerContext = context
  context.addEventListener('statechange', () => {
    flushPendingSound(context)
  })
}

function armResume(context: AudioContext) {
  attachStateListener(context)
  if (isAudible(context)) {
    flushPendingSound(context)
    return
  }
  try {
    void Promise.resolve(context.resume()).then(
      () => {
        flushPendingSound(context)
      },
      () => undefined,
    )
  } catch {
    // Audio must never break the interaction that triggered it.
  }
}

function primeSilentBuffer(context: AudioContext) {
  if (typeof context.createBuffer !== 'function' || typeof context.createBufferSource !== 'function') return
  try {
    const sampleRate = context.sampleRate > 0 ? context.sampleRate : 22050
    const buffer = context.createBuffer(1, 1, sampleRate)
    const source = context.createBufferSource()
    source.buffer = buffer
    const gainFactory = (context as AudioContext & { createGain?: () => GainNode }).createGain
    if (typeof gainFactory === 'function') {
      const gain = gainFactory.call(context)
      gain.gain.value = 0
      source.connect(gain)
      gain.connect(context.destination)
    } else {
      source.connect(context.destination)
    }
    source.start(0)
  } catch {
    // Unlock priming is best-effort.
  }
}

function unlockAudioContextForIosSafariGesture() {
  const context = getSharedAudioContext()
  if (!context) return
  primeSilentBuffer(context)
  armResume(context)
}

if (typeof document !== 'undefined') {
  const passiveUnlockEvents = ['touchstart', 'pointerdown'] as const
  for (const eventName of passiveUnlockEvents) {
    document.addEventListener(eventName, unlockAudioContextForIosSafariGesture, {
      passive: true,
      capture: true,
    })
  }
  const gestureUnlockEvents = ['touchend', 'pointerup', 'click'] as const
  for (const eventName of gestureUnlockEvents) {
    document.addEventListener(eventName, unlockAudioContextForIosSafariGesture, {
      passive: false,
      capture: true,
    })
  }
  // Coming back from the background or the lock screen: the context may be
  // interrupted (or closed) and resume() alone will not bring it back.
  const revive = () => {
    if (document.visibilityState !== 'visible') return
    discardDeadContext()
    const context = getSharedAudioContext()
    if (context && !isAudible(context)) armResume(context)
  }
  document.addEventListener('visibilitychange', revive)
  // iOS often restores the page without a visibilitychange; pageshow covers bfcache restores.
  window.addEventListener('pageshow', revive)
  window.addEventListener('focus', revive)
}

export function getSharedAudioContext() {
  const AudioContextCtor = resolveAudioContextConstructor()
  if (!AudioContextCtor) return null
  discardDeadContext()
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioContextCtor()
  }
  return sharedAudioContext
}

export function sharedAudioStartTime(context: AudioContext, offsetMs = 0) {
  const latency = typeof context.baseLatency === 'number' && Number.isFinite(context.baseLatency)
    ? Math.min(0.05, Math.max(0, context.baseLatency))
    : 0
  return context.currentTime + Math.max(AUDIO_SCHEDULE_LEAD_S, latency) + Math.max(0, offsetMs) / 1000
}

export function runWithSharedAudioContext(play: (context: AudioContext) => void) {
  const context = getSharedAudioContext()
  if (!context) return
  if (isAudible(context)) {
    try {
      play(context)
    } catch {
      // Audio must never break the interaction that triggered it.
    }
    return
  }
  // A closed context will never start, and resume() on it stays pending forever —
  // build a fresh one instead of parking this sound behind a promise that never settles.
  if (isDeadContext(context)) {
    discardDeadContext()
    const fresh = getSharedAudioContext()
    if (!fresh) return
    pendingSound = { at: Date.now(), play }
    armResume(fresh)
    if (isAudible(fresh)) flushPendingSound(fresh)
    return
  }
  pendingSound = { at: Date.now(), play }
  armResume(context)
  if (isAudible(context)) flushPendingSound(context)
}

export function clampFeedbackVolume(value: number) {
  if (!Number.isFinite(value)) return 1
  return Math.max(0, Math.min(REVIEW_FEEDBACK_EFFECTIVE_VOLUME_MAX, value))
}

/* -------------------------------------------------------------------------- */
/* Master bus: limiter + warm small-room reverb                               */
/* -------------------------------------------------------------------------- */

interface AudioBus {
  wet: AudioNode
  dry: AudioNode
}

const busCache = new WeakMap<AudioContext, AudioBus>()
const noiseCache = new WeakMap<AudioContext, AudioBuffer>()

function getNoiseBuffer(context: AudioContext): AudioBuffer | null {
  if (typeof context.createBuffer !== 'function') return null
  const cached = noiseCache.get(context)
  if (cached && cached.sampleRate === context.sampleRate) return cached
  const sampleRate = context.sampleRate > 0 ? context.sampleRate : 44100
  const len = Math.floor(sampleRate * 1)
  const buf = context.createBuffer(1, len, sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1
  noiseCache.set(context, buf)
  return buf
}

function makeRoomIR(context: AudioContext): AudioBuffer | null {
  if (typeof context.createBuffer !== 'function') return null
  const sampleRate = context.sampleRate > 0 ? context.sampleRate : 44100
  const len = Math.floor(sampleRate * 0.7)
  const ir = context.createBuffer(2, len, sampleRate)
  for (let ch = 0; ch < 2; ch += 1) {
    const data = ir.getChannelData(ch)
    let prev = 0
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1
      prev = prev * 0.6 + white * 0.4
      data[i] = prev * Math.pow(1 - i / len, 3.4)
    }
  }
  return ir
}

export function sharedAudioOutput(context: AudioContext): AudioNode {
  return getAudioBus(context).dry
}

function getAudioBus(context: AudioContext): AudioBus {
  const existing = busCache.get(context)
  if (existing) return existing

  let masterOut: AudioNode = context.destination
  const compFactory = (context as AudioContext & { createDynamicsCompressor?: () => DynamicsCompressorNode }).createDynamicsCompressor
  if (typeof compFactory === 'function') {
    try {
      const comp = compFactory.call(context)
      comp.threshold.value = -4
      comp.knee.value = 6
      comp.ratio.value = 3
      comp.attack.value = 0.002
      comp.release.value = 0.1
      comp.connect(context.destination)
      masterOut = comp
    } catch {
      masterOut = context.destination
    }
  }

  let dry: AudioNode = masterOut
  let wet: AudioNode = masterOut
  const convFactory = (context as AudioContext & { createConvolver?: () => ConvolverNode }).createConvolver
  if (typeof context.createGain === 'function' && typeof convFactory === 'function') {
    try {
      const ir = makeRoomIR(context)
      if (ir) {
        const sum = context.createGain()
        sum.gain.value = 1
        sum.connect(masterOut)

        const input = context.createGain()
        input.gain.value = 1
        input.connect(sum)

        const send = context.createGain()
        send.gain.value = 0.16
        const conv = convFactory.call(context)
        conv.buffer = ir
        input.connect(send)
        send.connect(conv)
        conv.connect(sum)

        dry = sum
        wet = input
      }
    } catch {
      dry = masterOut
      wet = masterOut
    }
  }

  const bus: AudioBus = { wet, dry }
  busCache.set(context, bus)
  return bus
}

/* -------------------------------------------------------------------------- */
/* Synthesis primitives (D major pentatonic)                                  */
/* -------------------------------------------------------------------------- */

const PENTA = [0, 2, 4, 7, 9] as const

/** 0 = D5 (587.33 Hz); 每 +1 走 D 大调五声音阶一级，-5 = D4，+5 = D6。 */
export function pentatonicHz(deg: number): number {
  const oct = Math.floor(deg / 5)
  const idx = ((deg % 5) + 5) % 5
  return 587.33 * 2 ** ((oct * 12 + PENTA[idx]!) / 12)
}

function safeRamp(param: AudioParam, kind: 'linear' | 'exponential', value: number, time: number) {
  if (kind === 'exponential' && typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(Math.max(0.0001, value), time)
    return
  }
  if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(value, time)
    return
  }
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, time)
  }
}

function partial(
  c: AudioContext,
  o: AudioNode,
  t: number,
  f: number,
  amp: number,
  a: number,
  d: number,
  type: OscillatorType = 'sine',
  f0?: number,
) {
  if (!(amp > 0) || f > 16000 || f < 20) return null
  const os = c.createOscillator()
  os.type = type
  os.frequency.setValueAtTime(f0 || f, t)
  if (f0) safeRamp(os.frequency, 'exponential', f, t + Math.min(0.04, d * 0.5))
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  safeRamp(g.gain, 'linear', amp, t + a)
  safeRamp(g.gain, 'exponential', 0.0001, t + a + d)
  os.connect(g)
  g.connect(o)
  os.onended = () => {
    try { os.disconnect() } catch { /* noop */ }
    try { g.disconnect() } catch { /* noop */ }
  }
  os.start(t)
  os.stop(t + a + d + 0.05)
  return os
}

function nz(
  c: AudioContext,
  o: AudioNode,
  t: number,
  args: {
    type?: BiquadFilterType
    f?: number
    f2?: number
    q?: number
    amp?: number
    a?: number
    d?: number
  },
) {
  const amp = args.amp ?? 0.1
  if (!(amp > 0)) return
  if (typeof c.createBufferSource !== 'function' || typeof c.createBiquadFilter !== 'function') return
  const buf = getNoiseBuffer(c)
  if (!buf) return
  const a = args.a ?? 0.001
  const d = args.d ?? 0.02
  const src = c.createBufferSource()
  src.buffer = buf
  const fl = c.createBiquadFilter()
  fl.type = args.type ?? 'bandpass'
  fl.Q.value = args.q ?? 1
  fl.frequency.setValueAtTime(Math.max(40, args.f ?? 2000), t)
  if (args.f2) safeRamp(fl.frequency, 'exponential', Math.max(40, args.f2), t + a + d)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  safeRamp(g.gain, 'linear', amp, t + a)
  safeRamp(g.gain, 'exponential', 0.0001, t + a + d)
  src.connect(fl)
  fl.connect(g)
  g.connect(o)
  src.onended = () => {
    try { src.disconnect() } catch { /* noop */ }
    try { fl.disconnect() } catch { /* noop */ }
    try { g.disconnect() } catch { /* noop */ }
  }
  src.start(t, Math.random() * 0.5)
  src.stop(t + a + d + 0.05)
}

/* -------------------------------------------------------------------------- */
/* The 5 Timbre Families                                                      */
/* -------------------------------------------------------------------------- */

interface TimbreFamily {
  reg: number
  tone: number
  note: (c: AudioContext, o: AudioNode, t: number, f: number, v: number, d: number) => void
}

const TIMBRES: Record<SoundTimbre, TimbreFamily> = {
  glass: {
    reg: 2,
    tone: 1.2,
    note(c, o, t, f, v, d) {
      const D = Math.max(0.06, d * 1.6)
      partial(c, o, t, f, v * 0.5, 0.002, D)
      partial(c, o, t, f * 1.003, v * 0.14, 0.002, D * 0.8)
      partial(c, o, t, f * 2.32, v * 0.15, 0.002, D * 0.45)
      partial(c, o, t, f * 4.25, v * 0.06, 0.001, D * 0.22)
      partial(c, o, t, f * 6.63, v * 0.025, 0.001, D * 0.12)
      nz(c, o, t, { type: 'highpass', f: 6000, amp: v * 0.05, d: 0.01 })
    },
  },
  kalimba: {
    reg: 1,
    tone: 1,
    note(c, o, t, f, v, d) {
      const D = Math.max(0.08, d * 1.3)
      partial(c, o, t, f, v * 0.55, 0.002, D, 'sine', f * 1.012)
      partial(c, o, t, f * 2.01, v * 0.05, 0.002, D * 0.3)
      partial(c, o, t, f * 5.93, v * 0.12, 0.001, 0.06)
      nz(c, o, t, { type: 'lowpass', f: 1800, amp: v * 0.12, d: 0.012 })
    },
  },
  marimba: {
    reg: 0.5,
    tone: 0.75,
    note(c, o, t, f, v, d) {
      const D = Math.min(0.6, Math.max(0.07, d * 1.1)) * (f < 300 ? 1.2 : 1)
      let dest: AudioNode = o
      if (typeof c.createBiquadFilter === 'function') {
        const lp = c.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.value = 4000
        lp.connect(o)
        dest = lp
      }
      partial(c, dest, t, f, v * 0.55, 0.002, D)
      partial(c, dest, t, f * 3.93, v * 0.18, 0.001, D * 0.3)
      partial(c, dest, t, f * 9.2, v * 0.05, 0.001, D * 0.1)
      nz(c, dest, t, { type: 'bandpass', f: 2500, q: 1.5, amp: v * 0.15, d: 0.006 })
    },
  },
  bubble: {
    reg: 1,
    tone: 0.8,
    note(c, o, t, f, v, d) {
      const D = Math.min(0.22, Math.max(0.05, d * 0.8))
      const os = c.createOscillator()
      os.type = 'sine'
      os.frequency.setValueAtTime(f * 0.6, t)
      safeRamp(os.frequency, 'exponential', f, t + 0.022)
      safeRamp(os.frequency, 'exponential', f * 1.06, t + D)
      const g = c.createGain()
      g.gain.setValueAtTime(0.0001, t)
      safeRamp(g.gain, 'linear', v * 0.55, t + 0.004)
      safeRamp(g.gain, 'exponential', 0.0001, t + D + 0.03)
      os.connect(g)
      g.connect(o)
      os.onended = () => {
        try { os.disconnect() } catch { /* noop */ }
        try { g.disconnect() } catch { /* noop */ }
      }
      os.start(t)
      os.stop(t + D + 0.08)
      partial(c, o, t, f * 2, v * 0.06, 0.003, D * 0.5, 'triangle')
      if (d > 0.3) partial(c, o, t + 0.01, f, v * 0.18, 0.004, d * 0.9)
    },
  },
  tick: {
    reg: 1,
    tone: 1.1,
    note(c, o, t, f, v, d) {
      const D = Math.min(0.05, Math.max(0.012, d * 0.3))
      partial(c, o, t, f * 2, v * 0.35, 0.0008, D)
      nz(c, o, t, { type: 'bandpass', f: Math.min(9000, f * 3), q: 5, amp: v * 0.25, d: 0.005 })
      if (d > 0.2) partial(c, o, t, f, v * 0.2, 0.003, d * 0.7)
    },
  },
}

/* -------------------------------------------------------------------------- */
/* Layered Player & Public Runner                                             */
/* -------------------------------------------------------------------------- */

function makeMixPlayer(c: AudioContext, o: AudioNode, t0: number, spec: MixSpec): SoundPlayer {
  const base = TIMBRES[spec.layers[0]!.timbre]
  const top = TIMBRES[spec.layers[spec.layers.length - 1]!.timbre]
  const T = (ms: number) => t0 + Math.max(0, ms) / 1000

  return {
    n(deg, ms, vel = 0.5, dur = 0.15) {
      for (const layer of spec.layers) {
        if (deg < (layer.min ?? -99) || deg > (layer.max ?? 99)) continue
        const fam = TIMBRES[layer.timbre]
        fam.note(c, o, T(ms), pentatonicHz(deg) * fam.reg, vel * (layer.vel ?? 1), dur)
      }
    },
    fx: {
      whoosh(ms, lenMs, dir, v) {
        const len = lenMs / 1000
        const lo = 500 * base.tone
        const hi = 2600 * base.tone
        nz(c, o, T(ms), {
          f: dir === 'up' ? lo : hi,
          f2: dir === 'up' ? hi : lo,
          q: 1.1,
          amp: v * 0.5,
          a: len * 0.4,
          d: len * 0.6,
        })
      },
      thump(ms, freq, v) {
        partial(c, o, T(ms), freq * 0.55, v * 0.7, 0.002, 0.16, 'sine', freq * 1.6)
        nz(c, o, T(ms), { type: 'lowpass', f: 500, amp: v * 0.25, d: 0.04 })
      },
      crack(ms, v, bright = 1) {
        const b = bright * base.tone
        nz(c, o, T(ms), { type: 'highpass', f: 1500 * b, amp: v * 0.6, a: 0.0005, d: 0.03 })
        nz(c, o, T(ms), { f: 3200 * b, q: 2, amp: v * 0.4, a: 0.0005, d: 0.07 })
      },
      tok(ms, v, freq = 900) {
        nz(c, o, T(ms), { f: freq, q: 9, amp: v * 0.9, a: 0.0005, d: 0.035 })
        partial(c, o, T(ms), freq * 0.5, v * 0.25, 0.001, 0.025)
      },
      crumble(ms, count, lenMs, v) {
        const len = lenMs / 1000
        const t = T(ms)
        for (let i = 0; i < count; i += 1) {
          const dt = Math.pow(Math.random(), 1.6) * len
          nz(c, o, t + dt, {
            f: 1800 + Math.random() * 4000,
            q: 7,
            amp: v * (1 - dt / len) * (0.5 + Math.random() * 0.5),
            a: 0.0005,
            d: 0.012 + Math.random() * 0.02,
          })
        }
      },
      paper(ms, dir, v) {
        const [a, b] = dir === 'back' ? [3600, 1400] : [1400, 3600]
        const t = T(ms)
        nz(c, o, t, { f: a * base.tone, f2: b * base.tone, q: 0.9, amp: v * 0.45, a: 0.02, d: 0.09 })
        nz(c, o, t + 0.07, { type: 'highpass', f: 4500, amp: v * 0.2, a: 0.002, d: 0.03 })
      },
      click(ms, v) {
        nz(c, o, T(ms), { f: 4000 * base.tone, q: 3, amp: v * 0.3, a: 0.0005, d: 0.004 })
      },
      shimmer(ms, v) {
        const shimmerNotes = [7, 8, 10]
        shimmerNotes.forEach((deg, i) => {
          top.note(c, o, T(ms + i * 45), pentatonicHz(deg), v * (1 - i * 0.2), 0.5)
        })
      },
    },
  }
}

export function playLayeredSound(
  spec: MixSpec,
  tier: SoundTier,
  volume: number,
  recipe: (p: SoundPlayer) => void,
) {
  const clamped = clampFeedbackVolume(volume)
  if (clamped <= 0) return
  runWithSharedAudioContext((context) => {
    const bus = getAudioBus(context)
    const target = spec.dry ? bus.dry : bus.wet
    const gain = context.createGain()
    const level = Math.min(1.6, TIER_GAIN[tier] * clamped)
    if (typeof gain.gain.setValueAtTime === 'function') {
      gain.gain.setValueAtTime(level, context.currentTime)
    } else {
      gain.gain.value = level
    }
    gain.connect(target)
    const t0 = sharedAudioStartTime(context)
    recipe(makeMixPlayer(context, gain, t0, spec))
  })
}

export function __resetSoundEngineForTests() {
  sharedAudioContext = null
  pendingSound = null
  stateListenerContext = null
}
