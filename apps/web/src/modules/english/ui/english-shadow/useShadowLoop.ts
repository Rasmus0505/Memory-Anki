import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  DECIDE_MS,
  ECHO_GAP_MS,
  stepAfterListen,
  stepAfterRecord,
  stepAfterReview,
  stepOnEnter,
  type ShadowFlow,
  type ShadowPhase,
  type ShadowStep,
} from '@/modules/english/domain/english-shadow/flow'
import { summarizeFrames, takeLimits, type VoiceTrack } from '@/modules/english/domain/english-shadow/voice'
import { getShadowAudioEngine, type MicStatus } from './shadowAudioEngine'
import type { ShadowLane } from './components/ShadowTracks'
import type { ShadowItem, ShadowTake } from './shadowTypes'

interface Params {
  items: ShadowItem[]
  initialIndex: number
  videoRef: RefObject<HTMLVideoElement | null>
  flowRef: RefObject<ShadowFlow>
  speedRef: RefObject<number>
  persistTake: (item: ShadowItem, take: ShadowTake) => void
  onPassed: (item: ShadowItem, hadTake: boolean) => void
  onIndexChange: (item: ShadowItem) => void
  onFinished: () => void
}

/** Holding Space at least this long is push-to-talk: releasing stops the take. */
const MANUAL_HOLD_MS = 380
const META_TIMEOUT_MS = 10_000
const MAX_ACTIVE_MS = 180_000

function clearTimerRef(ref: { current: number | null }) {
  if (ref.current != null) window.clearTimeout(ref.current)
  ref.current = null
}

function waitForMedia(video: HTMLVideoElement, url: string) {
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
    const timer = window.setTimeout(() => finish(false), META_TIMEOUT_MS)
    video.addEventListener('loadedmetadata', onReady)
    video.addEventListener('error', onError)
  })
}

/**
 * Drives one sentence at a time through listen → record → review → decide.
 * Every action bumps a token; async chains check it and stop when superseded,
 * so any key press cleanly interrupts whatever is playing or recording.
 */
export function useShadowLoop({
  items,
  initialIndex,
  videoRef,
  flowRef,
  speedRef,
  persistTake,
  onPassed,
  onIndexChange,
  onFinished,
}: Params) {
  const engine = useMemo(() => getShadowAudioEngine(), [])
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)))
  const [phase, setPhase] = useState<ShadowPhase>('ready')
  const [sounding, setSounding] = useState<ShadowLane | null>(null)
  const [armed, setArmed] = useState(false)
  const [micStatus, setMicStatus] = useState<MicStatus>(engine.micStatus)
  const [takes, setTakes] = useState<Record<string, ShadowTake[]>>({})
  const [originals, setOriginals] = useState<Record<string, VoiceTrack>>({})
  const [decideKey, setDecideKey] = useState(0)
  const [nothingHeard, setNothingHeard] = useState(0)
  const progressRef = useRef(0)
  const tokenRef = useRef(0)
  const indexRef = useRef(index)
  const itemsRef = useRef(items)
  const takesRef = useRef(takes)
  const originalsRef = useRef(originals)
  const decideTimerRef = useRef<number | null>(null)
  const spaceDownAtRef = useRef<number | null>(null)
  const activeSinceRef = useRef(0)
  const callbacksRef = useRef({ persistTake, onPassed, onIndexChange, onFinished })
  callbacksRef.current = { persistTake, onPassed, onIndexChange, onFinished }
  itemsRef.current = items
  originalsRef.current = originals

  const item = items[index] ?? null

  /** Stop everything in flight and return a fresh token. */
  const interrupt = useCallback(() => {
    tokenRef.current += 1
    clearTimerRef(decideTimerRef)
    engine.cancelTake()
    engine.stopClip()
    engine.stopOriginal()
    videoRef.current?.pause()
    setSounding(null)
    progressRef.current = 0
    return tokenRef.current
  }, [engine, videoRef])

  /** Play the current sentence from the video. Resolves true when it reached its end. */
  const playOriginal = useCallback(
    async (token: number, capture = true): Promise<boolean> => {
      const video = videoRef.current
      const current = itemsRef.current[indexRef.current]
      if (!video || !current) return false
      if (!(await waitForMedia(video, current.mediaUrl)) || token !== tokenRef.current) return false
      engine.tapVideo(video)
      video.playbackRate = speedRef.current || 1
      try {
        video.currentTime = current.startMs / 1000
      } catch {
        return false
      }
      setSounding('original')
      progressRef.current = 0
      if (capture) engine.startOriginal(video)
      try {
        await video.play()
      } catch {
        engine.stopOriginal()
        setSounding(null)
        return false
      }
      const span = Math.max(1, current.endMs - current.startMs)
      const finished = await new Promise<boolean>((resolve) => {
        const timer = window.setInterval(() => {
          if (token !== tokenRef.current) {
            window.clearInterval(timer)
            resolve(false)
            return
          }
          const nowMs = video.currentTime * 1000
          progressRef.current = Math.min(1, Math.max(0, (nowMs - current.startMs) / span))
          if (nowMs >= current.endMs - 25 || video.ended) {
            window.clearInterval(timer)
            video.pause()
            resolve(true)
          }
        }, 25)
      })
      if (capture) {
        const frames = engine.stopOriginal()
        const track = frames.length > 3 ? summarizeFrames(frames) : null
        if (finished && track && track.env.length > 0) {
          setOriginals((previous) => ({ ...previous, [current.key]: track }))
        }
      }
      if (token === tokenRef.current) setSounding(null)
      return finished
    },
    [engine, speedRef, videoRef],
  )

  const playMine = useCallback(
    async (token: number): Promise<boolean> => {
      const current = itemsRef.current[indexRef.current]
      const latest = current ? takesRef.current[current.key]?.at(-1) : undefined
      if (!latest) return false
      setSounding('mine')
      progressRef.current = 0
      const done = await engine.playClip(latest.url, (ratio) => {
        progressRef.current = ratio
      })
      if (token === tokenRef.current) setSounding(null)
      return done
    },
    [engine],
  )

  // Steps chain into each other through this ref.
  const runRef = useRef<(step: ShadowStep, token: number) => void>(() => undefined)
  const passRef = useRef<() => void>(() => undefined)

  const record = useCallback(
    async (token: number, alongside: boolean) => {
      const current = itemsRef.current[indexRef.current]
      if (!current) return
      const status = await engine.openMic()
      setMicStatus(status)
      if (token !== tokenRef.current) return
      if (status !== 'granted') {
        setPhase('ready')
        return
      }
      const originalMs = (current.endMs - current.startMs) / Math.max(0.5, speedRef.current || 1)
      setPhase('recording')
      const takePromise = engine.startTake(takeLimits(originalMs, alongside ? 'overlap' : 'echo'))
      if (alongside) void playOriginal(token)
      const result = await takePromise
      if (token !== tokenRef.current) return
      if (alongside) {
        videoRef.current?.pause()
        engine.stopOriginal()
        setSounding(null)
      }
      if (!result || !result.heardSpeech) {
        setNothingHeard((value) => value + 1)
        runRef.current(stepAfterRecord(false), token)
        return
      }
      const now = Date.now()
      const take: ShadowTake = {
        url: URL.createObjectURL(result.blob),
        blob: result.blob,
        track: summarizeFrames(result.frames),
        original: originalsRef.current[current.key] ?? null,
        ms: Math.round(result.ms),
        rhythm: alongside ? 'overlap' : 'echo',
        activeMs: Math.min(MAX_ACTIVE_MS, now - activeSinceRef.current),
        at: now,
      }
      activeSinceRef.current = now
      const nextTakes = { ...takesRef.current, [current.key]: [...(takesRef.current[current.key] ?? []), take] }
      takesRef.current = nextTakes
      setTakes(nextTakes)
      callbacksRef.current.persistTake(current, take)
      runRef.current(stepAfterRecord(true), token)
    },
    [engine, playOriginal, speedRef, videoRef],
  )

  runRef.current = (step: ShadowStep, token: number) => {
    if (token !== tokenRef.current) return
    switch (step) {
      case 'listen':
        setPhase('listening')
        void playOriginal(token).then((finished) => {
          if (token !== tokenRef.current) return
          if (!finished) {
            setPhase('ready')
            return
          }
          const next = stepAfterListen(flowRef.current)
          if (next === 'record') {
            setPhase('recording')
            window.setTimeout(() => runRef.current('record', token), ECHO_GAP_MS)
          } else runRef.current(next, token)
        })
        return
      case 'listen+record':
        void record(token, true)
        return
      case 'record':
        void record(token, false)
        return
      case 'review':
        setPhase('reviewing')
        void (async () => {
          const heardOriginal = await playOriginal(token, false)
          if (token !== tokenRef.current) return
          if (heardOriginal) await new Promise((resolve) => window.setTimeout(resolve, 160))
          if (token !== tokenRef.current) return
          await playMine(token)
          if (token !== tokenRef.current) return
          runRef.current(stepAfterReview(flowRef.current), token)
        })()
        return
      case 'decide':
        setPhase('deciding')
        setDecideKey((value) => value + 1)
        clearTimerRef(decideTimerRef)
        decideTimerRef.current = window.setTimeout(() => {
          if (token === tokenRef.current) passRef.current()
        }, DECIDE_MS)
        return
      case 'pass':
        passRef.current()
        return
      default:
        setPhase('ready')
    }
  }

  const enter = useCallback(
    (target: number) => {
      const list = itemsRef.current
      if (target < 0 || target >= list.length) return
      const token = interrupt()
      indexRef.current = target
      setIndex(target)
      setPhase('ready')
      activeSinceRef.current = Date.now()
      callbacksRef.current.onIndexChange(list[target])
      if (engine.unlocked) runRef.current(stepOnEnter(flowRef.current), token)
    },
    [engine, flowRef, interrupt],
  )

  const pass = useCallback(() => {
    const list = itemsRef.current
    const current = list[indexRef.current]
    if (!current) return
    const hadTake = (takesRef.current[current.key]?.length ?? 0) > 0
    callbacksRef.current.onPassed(current, hadTake)
    if (indexRef.current >= list.length - 1) {
      interrupt()
      setPhase('ready')
      callbacksRef.current.onFinished()
      return
    }
    enter(indexRef.current + 1)
  }, [enter, interrupt])
  passRef.current = pass

  // ── public actions (all safe to call straight from key handlers) ────────────

  /** Unlock audio inside a user gesture; idempotent. */
  const ensureArmed = useCallback(() => {
    engine.unlock()
    if (videoRef.current) engine.tapVideo(videoRef.current)
    setArmed(true)
  }, [engine, videoRef])

  /** First gesture: unlock audio, ask for the microphone, start the loop on the current sentence. */
  const arm = useCallback(() => {
    ensureArmed()
    // Asking up front means the permission prompt never interrupts the first take.
    void engine.openMic().then(setMicStatus)
    const token = interrupt()
    runRef.current(stepOnEnter(flowRef.current), token)
  }, [engine, ensureArmed, flowRef, interrupt])

  const listen = useCallback(() => {
    ensureArmed()
    const token = interrupt()
    // In auto gear "listen" restarts the whole loop; in manual it only plays the original.
    if (flowRef.current.gear === 'auto') {
      runRef.current(stepOnEnter(flowRef.current), token)
      return
    }
    setPhase('listening')
    void playOriginal(token).then(() => {
      if (token === tokenRef.current) setPhase('ready')
    })
  }, [ensureArmed, flowRef, interrupt, playOriginal])

  /** Redo: the full loop for this sentence, whatever the gear. */
  const redo = useCallback(() => {
    ensureArmed()
    const token = interrupt()
    runRef.current(stepOnEnter({ ...flowRef.current, gear: 'auto' }), token)
  }, [ensureArmed, flowRef, interrupt])

  /** Space down: start a take now (tap = toggle, hold = push-to-talk). */
  const spaceDown = useCallback(() => {
    ensureArmed()
    if (engine.recording) {
      spaceDownAtRef.current = null
      engine.stopTake()
      return
    }
    spaceDownAtRef.current = performance.now()
    const token = interrupt()
    void record(token, false)
  }, [engine, ensureArmed, interrupt, record])

  const spaceUp = useCallback(() => {
    const startedAt = spaceDownAtRef.current
    spaceDownAtRef.current = null
    if (startedAt != null && performance.now() - startedAt >= MANUAL_HOLD_MS && engine.recording) engine.stopTake()
  }, [engine])

  const hearMine = useCallback(() => {
    const current = itemsRef.current[indexRef.current]
    if (!current || !takesRef.current[current.key]?.length) return
    ensureArmed()
    const token = interrupt()
    setPhase('reviewing')
    void playMine(token).then(() => {
      if (token === tokenRef.current) runRef.current(stepAfterReview(flowRef.current), token)
    })
  }, [ensureArmed, flowRef, interrupt, playMine])

  const compare = useCallback(() => {
    const current = itemsRef.current[indexRef.current]
    if (!current || !takesRef.current[current.key]?.length) {
      listen()
      return
    }
    ensureArmed()
    const token = interrupt()
    runRef.current('review', token)
  }, [ensureArmed, interrupt, listen])

  const passNow = useCallback(() => {
    ensureArmed()
    pass()
  }, [ensureArmed, pass])

  const go = useCallback(
    (delta: number) => {
      ensureArmed()
      enter(indexRef.current + delta)
    },
    [ensureArmed, enter],
  )

  const jump = useCallback(
    (target: number) => {
      ensureArmed()
      enter(target)
    },
    [ensureArmed, enter],
  )

  const hold = useCallback(() => {
    interrupt()
    setPhase('ready')
  }, [interrupt])

  // Leaving the page: stop everything, release the microphone and the take blobs.
  useEffect(() => {
    activeSinceRef.current = Date.now()
    return () => {
      tokenRef.current += 1
      clearTimerRef(decideTimerRef)
      engine.dispose()
      Object.values(takesRef.current).flat().forEach((take) => URL.revokeObjectURL(take.url))
    }
  }, [engine])

  return {
    engine,
    index,
    item,
    phase,
    sounding,
    armed,
    micStatus,
    takes,
    originals,
    decideKey,
    nothingHeard,
    progressRef,
    arm,
    listen,
    redo,
    spaceDown,
    spaceUp,
    hearMine,
    compare,
    passNow,
    go,
    jump,
    hold,
  }
}
