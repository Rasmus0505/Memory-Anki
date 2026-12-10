/**
 * Voice features for shadowing, computed in the browser with no AI service:
 * a loudness envelope (rhythm) and a pitch contour (intonation).
 *
 * Pitch is stored in semitones relative to the speaker's own median, so a
 * low voice and a high voice draw the same melody on one shared axis.
 * Pure functions, no DOM — the audio engine feeds frames in.
 */

export interface VoiceFrame {
  /** ms since the trace started */
  t: number
  /** root-mean-square amplitude of the frame, 0–1 */
  rms: number
  /** fundamental frequency in Hz, null when unvoiced / silent */
  hz: number | null
}

export interface VoiceTrack {
  /** loudness 0–1, relative to the track's own peak */
  env: number[]
  /** semitones from the speaker's median; null = no pitch */
  pitch: Array<number | null>
  /** duration after trimming leading / trailing silence */
  ms: number
}

export const EMPTY_TRACK: VoiceTrack = { env: [], pitch: [], ms: 0 }

const MIN_HZ = 70
const MAX_HZ = 500
const DB_RANGE = 42

export function frameRms(samples: Float32Array): number {
  let sum = 0
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i]
  return Math.sqrt(sum / Math.max(1, samples.length))
}

export function toDb(rms: number) {
  return 20 * Math.log10(Math.max(rms, 1e-6))
}

/**
 * Normalised autocorrelation pitch detector (McLeod-style key-maximum picking):
 * the first local maximum within 90% of the strongest one wins, which avoids
 * octave errors. Decimates high sample rates first to keep CPU low.
 */
export function detectPitch(input: Float32Array, inputRate: number, rms = frameRms(input)): number | null {
  if (rms < 0.01) return null
  const factor = inputRate > 24_000 ? 2 : 1
  const samples = factor === 1 ? input : decimate(input, factor)
  const sampleRate = inputRate / factor
  const minLag = Math.floor(sampleRate / MAX_HZ)
  const maxLag = Math.min(Math.floor(sampleRate / MIN_HZ), Math.floor(samples.length / 2))
  if (maxLag <= minLag + 2) return null
  const size = samples.length - maxLag
  let energy0 = 0
  for (let i = 0; i < size; i += 1) energy0 += samples[i] * samples[i]
  if (energy0 <= 0) return null

  const values = new Float32Array(maxLag - minLag + 1)
  let strongest = 0
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let cross = 0
    let energyLag = 0
    for (let i = 0; i < size; i += 1) {
      const shifted = samples[i + lag]
      cross += samples[i] * shifted
      energyLag += shifted * shifted
    }
    const value = energyLag > 0 ? cross / Math.sqrt(energy0 * energyLag) : 0
    values[lag - minLag] = value
    if (value > strongest) strongest = value
  }
  if (strongest < 0.7) return null
  for (let i = 1; i < values.length - 1; i += 1) {
    const value = values[i]
    if (value >= values[i - 1] && value >= values[i + 1] && value >= strongest * 0.9) {
      // Parabolic interpolation for sub-sample precision.
      const left = values[i - 1]
      const right = values[i + 1]
      const denominator = left - 2 * value + right
      const shift = denominator !== 0 ? (0.5 * (left - right)) / denominator : 0
      const hz = sampleRate / (minLag + i + shift)
      return hz >= MIN_HZ && hz <= MAX_HZ ? hz : null
    }
  }
  return null
}

function decimate(samples: Float32Array, factor: number) {
  const out = new Float32Array(Math.floor(samples.length / factor))
  for (let i = 0; i < out.length; i += 1) {
    let sum = 0
    for (let j = 0; j < factor; j += 1) sum += samples[i * factor + j]
    out[i] = sum / factor
  }
  return out
}

function median(values: number[]) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Indexes of the first and last frame that carry speech (padded by two frames). */
export function speechBounds(frames: VoiceFrame[]): [number, number] | null {
  if (frames.length === 0) return null
  const peak = Math.max(...frames.map((frame) => toDb(frame.rms)))
  const gate = Math.max(peak - 30, -58)
  let first = -1
  let last = -1
  frames.forEach((frame, index) => {
    if (toDb(frame.rms) >= gate) {
      if (first < 0) first = index
      last = index
    }
  })
  if (first < 0) return null
  return [Math.max(0, first - 2), Math.min(frames.length - 1, last + 2)]
}

/**
 * Turn raw frames into a compact, drawable track.
 * `points` caps the size; short takes keep one point per frame.
 */
export function summarizeFrames(frames: VoiceFrame[], points = 120, trim = true): VoiceTrack {
  const bounds = trim ? speechBounds(frames) : frames.length ? ([0, frames.length - 1] as [number, number]) : null
  if (!bounds) return EMPTY_TRACK
  const slice = frames.slice(bounds[0], bounds[1] + 1)
  if (slice.length === 0) return EMPTY_TRACK
  const ms = Math.max(0, slice[slice.length - 1].t - slice[0].t)
  const peakDb = Math.max(...slice.map((frame) => toDb(frame.rms)))
  const voiced = slice.map((frame) => frame.hz).filter((hz): hz is number => hz != null)
  const center = median(voiced)
  const bins = Math.max(1, Math.min(points, slice.length))
  const env: number[] = []
  const pitch: Array<number | null> = []
  for (let bin = 0; bin < bins; bin += 1) {
    const from = Math.floor((bin * slice.length) / bins)
    const to = Math.max(from + 1, Math.floor(((bin + 1) * slice.length) / bins))
    let loudest = -Infinity
    const hzs: number[] = []
    for (let i = from; i < to; i += 1) {
      loudest = Math.max(loudest, toDb(slice[i].rms))
      const hz = slice[i].hz
      if (hz != null) hzs.push(hz)
    }
    env.push(round(clamp((loudest - (peakDb - DB_RANGE)) / DB_RANGE, 0, 1)))
    pitch.push(hzs.length > 0 && center > 0 ? round(clamp(12 * Math.log2(median(hzs) / center), -14, 14)) : null)
  }
  return { env, pitch: smoothPitch(pitch), ms: Math.round(ms) }
}

/** Median-of-3 that keeps gaps: kills single-frame octave jumps without inventing pitch. */
export function smoothPitch(pitch: Array<number | null>): Array<number | null> {
  return pitch.map((value, index) => {
    if (value == null) return null
    const around = [pitch[index - 1], value, pitch[index + 1]].filter((item): item is number => item != null)
    return around.length === 3 ? round(median(around)) : value
  })
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function round(value: number) {
  return Math.round(value * 100) / 100
}

/**
 * Speech gate for auto-stop. Learns the room's noise floor from the first
 * frames, waits for speech, then ends after a stretch of silence.
 */
export type GateState = 'waiting' | 'speaking' | 'done' | 'no-speech'

export interface SpeechGateOptions {
  /** silence after speech that ends the take */
  silenceMs: number
  /** give up when no speech starts within this time */
  noSpeechMs: number
  /** hard cap */
  maxMs: number
  /** do not end before this point (speak-along: until the original ends) */
  minEndMs?: number
}

export class SpeechGate {
  private floorDb = -60
  private calibrated = 0
  private speechMs = 0
  private silenceMs = 0
  private lastT = 0
  state: GateState = 'waiting'
  private readonly options: SpeechGateOptions

  constructor(options: SpeechGateOptions) {
    this.options = options
  }

  push(t: number, rms: number): GateState {
    if (this.state === 'done' || this.state === 'no-speech') return this.state
    const step = Math.max(0, t - this.lastT)
    this.lastT = t
    const db = toDb(rms)
    if (this.calibrated < 240) {
      // Calibrate on the quietest early frames (people rarely start talking instantly).
      this.floorDb = this.calibrated === 0 ? db : Math.min(this.floorDb, db)
      this.calibrated += step || 1
    } else if (db < this.floorDb) {
      this.floorDb = this.floorDb * 0.9 + db * 0.1
    }
    const speechThreshold = Math.max(this.floorDb + 14, -50)
    const silenceThreshold = Math.max(this.floorDb + 8, -56)
    if (db >= speechThreshold) {
      this.speechMs += step
      this.silenceMs = 0
      if (this.speechMs >= 120) this.state = 'speaking'
    } else if (db < silenceThreshold) {
      this.silenceMs += step
    }
    const pastMinimum = t >= (this.options.minEndMs ?? 0)
    if (t >= this.options.maxMs) {
      this.state = this.state === 'speaking' ? 'done' : 'no-speech'
    } else if (this.state === 'speaking' && pastMinimum && this.silenceMs >= this.options.silenceMs) {
      this.state = 'done'
    } else if (this.state === 'waiting' && pastMinimum && t >= this.options.noSpeechMs) {
      this.state = 'no-speech'
    }
    return this.state
  }
}

/** How long one auto take may last, given the original sentence length. */
export function takeLimits(originalMs: number, rhythm: 'echo' | 'overlap'): SpeechGateOptions {
  const length = Math.max(800, originalMs)
  if (rhythm === 'overlap') {
    return { silenceMs: 650, noSpeechMs: length + 2500, maxMs: Math.min(30_000, length + 3000), minEndMs: length }
  }
  return { silenceMs: 800, noSpeechMs: 5500, maxMs: Math.min(30_000, length * 2.2 + 2500) }
}
