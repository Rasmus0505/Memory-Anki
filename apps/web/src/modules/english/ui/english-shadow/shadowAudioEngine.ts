import {
  detectPitch,
  frameRms,
  SpeechGate,
  type GateState,
  type SpeechGateOptions,
  type VoiceFrame,
} from '@/modules/english/domain/english-shadow/voice'

/**
 * Browser audio for shadowing: one AudioContext, the video's sound tapped for
 * the original curve, the microphone for the learner's take, and a plain
 * <audio> for playing takes back. No AI, no network — features are computed
 * here and only the finished take is uploaded.
 */

export type MicStatus = 'idle' | 'granted' | 'denied' | 'unsupported'

export interface TakeResult {
  blob: Blob
  frames: VoiceFrame[]
  ms: number
  heardSpeech: boolean
}

interface Capture {
  frames: VoiceFrame[]
  startedAt: number
}

interface Take extends Capture {
  recorder: MediaRecorder
  chunks: Blob[]
  gate: SpeechGate
  speechFrames: number
  resolve: (result: TakeResult | null) => void
  discard: boolean
  onGate?: (state: GateState) => void
}

const SAMPLE_EVERY_MS = 20
const FFT_SIZE = 2048

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const type of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported?.(type)) return type
  }
  return ''
}

export class ShadowAudioEngine {
  private ctx: AudioContext | null = null
  private taps = new WeakMap<HTMLMediaElement, AnalyserNode>()
  private mic: { stream: MediaStream; analyser: AnalyserNode } | null = null
  private micPromise: Promise<MicStatus> | null = null
  private original: (Capture & { analyser: AnalyserNode }) | null = null
  private take: Take | null = null
  private sampler: number | null = null
  private buffer = new Float32Array(FFT_SIZE)
  private player: HTMLAudioElement | null = null
  private playerDone: ((finished: boolean) => void) | null = null
  /** latest microphone level 0–1, for the live meter */
  level = 0
  micStatus: MicStatus = 'idle'

  get supported() {
    return typeof window !== 'undefined' && typeof window.AudioContext !== 'undefined'
  }

  /** Must be called from a user gesture the first time (autoplay policy). */
  unlock() {
    if (!this.supported) return
    if (!this.ctx) this.ctx = new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  get unlocked() {
    return this.ctx != null
  }

  /** Route the video's sound through an analyser so the original can be drawn. */
  tapVideo(video: HTMLMediaElement) {
    if (!this.ctx || this.taps.has(video)) return
    try {
      const source = this.ctx.createMediaElementSource(video)
      const analyser = this.ctx.createAnalyser()
      analyser.fftSize = FFT_SIZE
      source.connect(analyser)
      analyser.connect(this.ctx.destination)
      this.taps.set(video, analyser)
    } catch {
      // Not allowed here: playback still works, the original curve just stays empty.
    }
  }

  openMic(): Promise<MicStatus> {
    if (this.mic) return Promise.resolve('granted')
    if (this.micPromise) return this.micPromise
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || !this.supported) {
      this.micStatus = 'unsupported'
      return Promise.resolve('unsupported')
    }
    this.unlock()
    this.micPromise = navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then((stream) => {
        const ctx = this.ctx as AudioContext
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = FFT_SIZE
        source.connect(analyser)
        this.mic = { stream, analyser }
        this.micStatus = 'granted'
        this.ensureSampler()
        return 'granted' as MicStatus
      })
      .catch(() => {
        this.micStatus = 'denied'
        return 'denied' as MicStatus
      })
      .finally(() => {
        this.micPromise = null
      })
    return this.micPromise
  }

  // ── original ────────────────────────────────────────────────────────────────

  startOriginal(video: HTMLMediaElement) {
    const analyser = this.taps.get(video)
    this.original = analyser ? { analyser, frames: [], startedAt: performance.now() } : null
    if (analyser) this.ensureSampler()
  }

  stopOriginal(): VoiceFrame[] {
    const frames = this.original?.frames ?? []
    this.original = null
    return frames
  }

  get originalFrames(): readonly VoiceFrame[] {
    return this.original?.frames ?? []
  }

  // ── take ────────────────────────────────────────────────────────────────────

  get recording() {
    return this.take != null
  }

  get takeFrames(): readonly VoiceFrame[] {
    return this.take?.frames ?? []
  }

  /** Start recording. Resolves when the speech gate ends the take, or on stop / cancel. */
  startTake(limits: SpeechGateOptions, onGate?: (state: GateState) => void): Promise<TakeResult | null> {
    if (!this.mic) return Promise.resolve(null)
    this.finishTake(true)
    const mimeType = pickMimeType()
    const recorder = mimeType
      ? new MediaRecorder(this.mic.stream, { mimeType, audioBitsPerSecond: 48_000 })
      : new MediaRecorder(this.mic.stream)
    return new Promise((resolve) => {
      const take: Take = {
        recorder,
        chunks: [],
        frames: [],
        startedAt: performance.now(),
        gate: new SpeechGate(limits),
        speechFrames: 0,
        resolve,
        discard: false,
        onGate,
      }
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) take.chunks.push(event.data)
      }
      recorder.onstop = () => {
        if (take.discard) {
          resolve(null)
          return
        }
        const blob = new Blob(take.chunks, { type: recorder.mimeType || mimeType || 'audio/webm' })
        resolve({ blob, frames: take.frames, ms: performance.now() - take.startedAt, heardSpeech: take.speechFrames >= 4 })
      }
      this.take = take
      recorder.start(250)
      this.ensureSampler()
    })
  }

  /** Stop now and keep the take. */
  stopTake() {
    this.finishTake(false)
  }

  /** Stop now and throw the take away. */
  cancelTake() {
    this.finishTake(true)
  }

  private finishTake(discard: boolean) {
    const take = this.take
    if (!take) return
    this.take = null
    take.discard = discard
    if (take.recorder.state !== 'inactive') take.recorder.stop()
    else take.resolve(null)
  }

  // ── playback of takes ───────────────────────────────────────────────────────

  /** Play a recording; resolves true when it ran to the end, false when stopped or failed. */
  playClip(url: string, onProgress?: (ratio: number) => void): Promise<boolean> {
    this.stopClip()
    const player = new Audio(url)
    this.player = player
    return new Promise((resolve) => {
      let timer: number | null = null
      const done = (finished: boolean) => {
        if (timer != null) window.clearInterval(timer)
        player.onended = null
        player.onerror = null
        if (this.player === player) {
          this.player = null
          this.playerDone = null
        }
        resolve(finished)
      }
      this.playerDone = done
      player.onended = () => done(true)
      player.onerror = () => done(false)
      if (onProgress) {
        timer = window.setInterval(() => {
          const total = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0
          if (total > 0) onProgress(Math.min(1, player.currentTime / total))
        }, 40)
      }
      void player.play().catch(() => done(false))
    })
  }

  stopClip() {
    const player = this.player
    if (!player) return
    player.pause()
    this.playerDone?.(false)
  }

  // ── sampling ────────────────────────────────────────────────────────────────

  private ensureSampler() {
    if (this.sampler != null) return
    this.sampler = window.setInterval(() => this.sample(), SAMPLE_EVERY_MS)
  }

  private read(analyser: AnalyserNode) {
    analyser.getFloatTimeDomainData(this.buffer)
    const rms = frameRms(this.buffer)
    return { rms, hz: detectPitch(this.buffer, analyser.context.sampleRate, rms) }
  }

  private sample() {
    const now = performance.now()
    if (this.original) {
      const { rms, hz } = this.read(this.original.analyser)
      this.original.frames.push({ t: now - this.original.startedAt, rms, hz })
    }
    if (this.mic) {
      const take = this.take
      if (take) {
        const { rms, hz } = this.read(this.mic.analyser)
        this.level = Math.min(1, rms * 6)
        const t = now - take.startedAt
        take.frames.push({ t, rms, hz })
        const before = take.gate.state
        const state = take.gate.push(t, rms)
        if (state === 'speaking') take.speechFrames += 1
        if (state !== before) take.onGate?.(state)
        if (state === 'done') this.finishTake(false)
        else if (state === 'no-speech') this.finishTake(true)
      } else {
        this.mic.analyser.getFloatTimeDomainData(this.buffer)
        this.level = Math.min(1, frameRms(this.buffer) * 6)
      }
    }
    if (!this.original && !this.take && !this.mic && this.sampler != null) {
      window.clearInterval(this.sampler)
      this.sampler = null
    }
  }

  /** Leave the page: release the microphone. The AudioContext and video taps stay —
   *  a <video> can be wired to a context only once, so closing it would leave a
   *  remounted page silent. */
  dispose() {
    this.cancelTake()
    this.stopClip()
    this.original = null
    this.mic?.stream.getTracks().forEach((track) => track.stop())
    this.mic = null
    this.micStatus = 'idle'
    this.level = 0
  }
}

let shared: ShadowAudioEngine | null = null

/** One engine per tab: AudioContexts are a scarce browser resource. */
export function getShadowAudioEngine() {
  if (!shared) shared = new ShadowAudioEngine()
  return shared
}
