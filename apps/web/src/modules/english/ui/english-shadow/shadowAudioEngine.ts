import { frameRms, detectPitch, toDb, type VoiceFrame } from '@/modules/english/domain/english-shadow/voice'

/**
 * Browser audio for shadowing: the microphone for the learner's take, a plain <audio>
 * for playing takes back, and the page's <video> for the original sentence.
 *
 * The video is never routed through Web Audio. A media element wired into an
 * AudioContext goes silent whenever that context is suspended (iOS does this after a
 * call, a lock or a trip to the background) while its clock keeps running — exactly the
 * "it is playing but I hear nothing" bug. The original now plays straight to the speaker.
 *
 * Every playback has a watchdog: a stall, an outside pause or an overrun ends it, so the
 * UI can never sit in "playing" with nothing coming out.
 */

export type MicStatus = 'idle' | 'granted' | 'denied' | 'unsupported'

export interface TakeResult {
  blob: Blob
  frames: VoiceFrame[]
  ms: number
  heardSpeech: boolean
  /** the level meter really ran (a suspended graph reads as silence) */
  metered: boolean
  /** stopped by the length cap rather than by the learner */
  capped: boolean
}

interface Take {
  recorder: MediaRecorder
  chunks: Blob[]
  frames: VoiceFrame[]
  startedAt: number
  capMs: number
  speechFrames: number
  liveFrames: number
  capped: boolean
  discard: boolean
  resolve: (result: TakeResult | null) => void
}

export interface Segment {
  url: string
  startMs: number
  endMs: number
  speed: number
}

const SAMPLE_EVERY_MS = 20
const FFT_SIZE = 2048
/** No forward progress for this long = stalled (buffering that never recovers, a dead decoder). */
const STALL_MS = 4000
/** Paused by someone else (iOS interruption, the OS media controls) for this long = stopped. */
const OUTSIDE_PAUSE_MS = 700
const META_TIMEOUT_MS = 10_000
/**
 * Voice level that counts as speaking. Absolute, not learned from the first frames:
 * with hold-to-talk people start speaking the instant they press, so "the first quarter
 * second is room noise" would take their own voice as the noise floor.
 */
const SPEECH_DB = -46

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const type of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported?.(type)) return type
  }
  return ''
}

/** Point the video at `url` and wait until it can seek. */
export function waitForMedia(video: HTMLVideoElement, url: string) {
  return new Promise<boolean>((resolve) => {
    const resolved = new URL(url, window.location.href).href
    if (video.currentSrc === resolved && video.readyState >= 1) {
      resolve(true)
      return
    }
    if (video.getAttribute('src') !== url) video.setAttribute('src', url)
    const finish = (ok: boolean) => {
      window.clearTimeout(timer)
      video.removeEventListener('loadedmetadata', onReady)
      video.removeEventListener('error', onError)
      resolve(ok)
    }
    const onReady = () => finish(true)
    const onError = () => finish(false)
    const timer = window.setTimeout(() => finish(video.readyState >= 1), META_TIMEOUT_MS)
    video.addEventListener('loadedmetadata', onReady)
    video.addEventListener('error', onError)
  })
}

export class ShadowAudioEngine {
  private ctx: AudioContext | null = null
  private mic: { stream: MediaStream; analyser: AnalyserNode } | null = null
  private micPromise: Promise<MicStatus> | null = null
  private take: Take | null = null
  private sampler: number | null = null
  private buffer = new Float32Array(FFT_SIZE)
  private player: HTMLAudioElement | null = null
  private playerDone: ((finished: boolean) => void) | null = null
  private segmentDone: ((finished: boolean) => void) | null = null
  /** latest microphone level 0–1, for the live meter */
  level = 0
  micStatus: MicStatus = 'idle'

  get supported() {
    return typeof window !== 'undefined' && typeof window.AudioContext !== 'undefined'
  }

  /** Call from a user gesture (autoplay policy). Safe to call again: it also wakes a suspended context. */
  unlock() {
    if (!this.supported) return
    if (!this.ctx) this.ctx = new AudioContext()
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined)
  }

  get unlocked() {
    return this.ctx != null
  }

  openMic(): Promise<MicStatus> {
    if (this.mic) {
      // iOS ends the microphone track after a call or a trip to the background; a dead track records nothing.
      if (this.mic.stream.getAudioTracks().some((track) => track.readyState === 'live')) {
        this.unlock()
        return Promise.resolve('granted')
      }
      this.mic = null
      this.micStatus = 'idle'
    }
    if (this.micPromise) return this.micPromise
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || !this.supported) {
      this.micStatus = 'unsupported'
      return Promise.resolve('unsupported')
    }
    this.unlock()
    this.micPromise = navigator.mediaDevices
      // Nothing plays while you record, so echo cancellation only costs voice quality
      // (and on iOS turns the speaker down for the whole session).
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
      .then((stream) => {
        const ctx = this.ctx as AudioContext
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = FFT_SIZE
        source.connect(analyser)
        this.mic = { stream, analyser }
        this.micStatus = 'granted'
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

  // ── take ────────────────────────────────────────────────────────────────────

  get recording() {
    return this.take != null
  }

  /** ms since the current take started, or 0 */
  get takeElapsed() {
    return this.take ? performance.now() - this.take.startedAt : 0
  }

  /** Start recording. Resolves on stop, on cancel, or when the length cap is reached. */
  startTake(capMs: number): Promise<TakeResult | null> {
    if (!this.mic) return Promise.resolve(null)
    this.finishTake(true)
    this.unlock()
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
        capMs,
        speechFrames: 0,
        liveFrames: 0,
        capped: false,
        discard: false,
        resolve,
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
        resolve({
          blob,
          frames: take.frames,
          ms: performance.now() - take.startedAt,
          heardSpeech: take.speechFrames >= 4,
          metered: take.liveFrames >= 8,
          capped: take.capped,
        })
      }
      recorder.onerror = () => {
        if (this.take === take) this.take = null
        resolve(null)
      }
      this.take = take
      try {
        recorder.start(250)
      } catch {
        this.take = null
        resolve(null)
        return
      }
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
    this.level = 0
    if (take.recorder.state !== 'inactive') take.recorder.stop()
    else take.resolve(null)
  }

  // ── playback ────────────────────────────────────────────────────────────────

  /** Play one sentence of the video. Resolves true when it reached its end, false when stopped or broken. */
  async playSegment(video: HTMLVideoElement, segment: Segment, onProgress?: (ratio: number) => void): Promise<boolean> {
    this.stopPlayback()
    let cancelled = false
    const cancel = new Promise<boolean>((resolve) => {
      this.segmentDone = (finished) => {
        cancelled = true
        resolve(finished)
      }
    })
    const own = this.segmentDone
    const release = () => {
      if (this.segmentDone === own) this.segmentDone = null
    }
    const ready = await Promise.race([waitForMedia(video, segment.url), cancel])
    if (cancelled || !ready) {
      release()
      return false
    }
    video.muted = false
    video.playbackRate = segment.speed || 1
    try {
      video.currentTime = segment.startMs / 1000
    } catch {
      release()
      return false
    }
    const started = await Promise.race([
      video.play().then(() => true, () => false),
      cancel.then(() => false),
    ])
    if (cancelled || !started) {
      if (!cancelled) video.pause()
      release()
      return false
    }
    const span = Math.max(1, segment.endMs - segment.startMs)
    const budget = span / Math.max(0.25, segment.speed || 1) + 6000
    const result = await new Promise<boolean>((resolve) => {
      const begun = performance.now()
      let lastTime = video.currentTime
      let lastMove = begun
      const finish = (finished: boolean) => {
        window.clearInterval(timer)
        if (this.segmentDone === stop) this.segmentDone = null
        video.pause()
        resolve(finished)
      }
      const stop = (finished: boolean) => finish(finished)
      this.segmentDone = stop
      const timer = window.setInterval(() => {
        const now = performance.now()
        if (video.currentTime !== lastTime) {
          lastTime = video.currentTime
          lastMove = now
        }
        const nowMs = video.currentTime * 1000
        onProgress?.(Math.min(1, Math.max(0, (nowMs - segment.startMs) / span)))
        if (nowMs >= segment.endMs - 25 || video.ended) finish(true)
        else if (video.paused && !video.seeking && now - lastMove > OUTSIDE_PAUSE_MS) finish(false)
        else if (now - lastMove > STALL_MS || now - begun > budget) finish(false)
      }, 30)
    })
    return result
  }

  /** Play a recording; resolves true when it ran to the end, false when stopped or failed. */
  playClip(url: string, onProgress?: (ratio: number) => void, expectedMs = 0): Promise<boolean> {
    this.stopPlayback()
    const player = new Audio(url)
    this.player = player
    return new Promise((resolve) => {
      const begun = performance.now()
      let lastTime = 0
      let lastMove = begun
      const done = (finished: boolean) => {
        window.clearInterval(timer)
        player.onended = null
        player.onerror = null
        if (this.player === player) {
          this.player = null
          this.playerDone = null
        }
        resolve(finished)
      }
      this.playerDone = (finished) => {
        player.pause()
        done(finished)
      }
      player.onended = () => done(true)
      player.onerror = () => done(false)
      // MediaRecorder webm often reports an infinite duration; fall back to the measured length.
      const timer = window.setInterval(() => {
        const now = performance.now()
        if (player.currentTime !== lastTime) {
          lastTime = player.currentTime
          lastMove = now
        }
        const total = Number.isFinite(player.duration) && player.duration > 0 ? player.duration * 1000 : expectedMs
        if (total > 0) onProgress?.(Math.min(1, (player.currentTime * 1000) / total))
        const budget = (total || 30_000) + 6000
        if (now - lastMove > STALL_MS || now - begun > budget) {
          player.pause()
          done(false)
        }
      }, 40)
      void player.play().catch(() => done(false))
    })
  }

  /** Stop a recording that is playing back (archive lists use this). */
  stopClip() {
    this.playerDone?.(false)
  }

  /** Stop whatever is sounding (original or take). Recording is left alone. */
  stopPlayback() {
    this.playerDone?.(false)
    this.segmentDone?.(false)
  }

  // ── sampling ────────────────────────────────────────────────────────────────

  private ensureSampler() {
    if (this.sampler != null) return
    this.sampler = window.setInterval(() => this.sample(), SAMPLE_EVERY_MS)
  }

  private sample() {
    const take = this.take
    if (!take || !this.mic) {
      if (this.sampler != null) window.clearInterval(this.sampler)
      this.sampler = null
      return
    }
    const t = performance.now() - take.startedAt
    if (t >= take.capMs) {
      take.capped = true
      this.finishTake(false)
      return
    }
    const analyser = this.mic.analyser
    analyser.getFloatTimeDomainData(this.buffer)
    const rms = frameRms(this.buffer)
    if (this.ctx?.state === 'running') take.liveFrames += 1
    this.level = Math.min(1, rms * 6)
    take.frames.push({ t, rms, hz: detectPitch(this.buffer, analyser.context.sampleRate, rms) })
    if (toDb(rms) >= SPEECH_DB) take.speechFrames += 1
  }

  /** Stop everything: playback, the take (discarded). */
  stopAll() {
    this.cancelTake()
    this.stopPlayback()
  }

  /** Leave the page: release the microphone. The AudioContext stays for the next page. */
  dispose() {
    this.stopAll()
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
