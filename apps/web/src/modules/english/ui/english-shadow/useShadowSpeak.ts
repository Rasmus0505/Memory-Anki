import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { toast } from 'sonner'
import { recordEnglishAttemptApi } from '@/modules/english/domain/english-entity/api'
import { HOLD_MIN_MS, judgeTake, takeCapMs } from '@/modules/english/domain/english-shadow/flow'
import { summarizeFrames } from '@/modules/english/domain/english-shadow/voice'
import { getShadowAudioEngine, type MicStatus } from './shadowAudioEngine'
import type { ShadowTake } from './shadowTypes'

export type SpeakLane = 'original' | 'mine'

/** Short, one-at-a-time notes under the record button. */
export type SpeakHint = 'too-short' | 'silent' | 'capped' | 'mic-denied' | 'mic-unsupported' | 'mic-ready' | 'no-sound'

/** The sentence being spoken: where it lives in which film. */
export interface SpeakTarget {
  key: string
  courseId: number
  sentenceIndex: number
  url: string
  startMs: number
  endMs: number
}

interface Params {
  videoRef: RefObject<HTMLVideoElement | null>
  speedRef: RefObject<number>
  target: SpeakTarget | null
  /** a take was saved on the server and pushed the sentence into the 难句本 */
  onHardAdded?: (target: SpeakTarget) => void
  /** a take was kept (counted for summaries) */
  onTake?: (target: SpeakTarget, take: ShadowTake) => void
}

const MAX_ACTIVE_MS = 180_000

/**
 * Hold-to-talk shadowing for one sentence at a time, shared by the shadow desk and the
 * speaking half of mixed mode. Every action stops whatever else is sounding first, so
 * a tap always does exactly what it says. Nothing here plays or advances on its own:
 * the host decides the single automatic "play the original once".
 */
export function useShadowSpeak({ videoRef, speedRef, target, onHardAdded, onTake }: Params) {
  const engine = useMemo(() => getShadowAudioEngine(), [])
  const [sounding, setSounding] = useState<SpeakLane | null>(null)
  const [recording, setRecording] = useState(false)
  const [capMs, setCapMs] = useState(0)
  const [micStatus, setMicStatus] = useState<MicStatus>(engine.micStatus)
  const [takes, setTakes] = useState<Record<string, ShadowTake>>({})
  const [hint, setHintState] = useState<{ kind: SpeakHint; id: number } | null>(null)
  const progressRef = useRef(0)
  const tokenRef = useRef(0)
  const pressedRef = useRef(false)
  const takesRef = useRef(takes)
  const targetRef = useRef(target)
  targetRef.current = target
  /** when the current sentence started (set by the effect below) */
  const activeSinceRef = useRef(0)
  const uploadFailedRef = useRef(false)
  const callbacksRef = useRef({ onHardAdded, onTake })
  callbacksRef.current = { onHardAdded, onTake }

  const setHint = useCallback((kind: SpeakHint | null) => {
    setHintState((previous) => (kind ? { kind, id: (previous?.id ?? 0) + 1 } : null))
  }, [])

  // A new sentence starts with a clean slate of notes and a fresh study clock.
  const targetKey = target?.key ?? ''
  useEffect(() => {
    activeSinceRef.current = Date.now()
    setHintState(null)
  }, [targetKey])

  /** Stop everything in flight and return a fresh token. */
  const interrupt = useCallback(() => {
    tokenRef.current += 1
    engine.stopAll()
    setSounding(null)
    setRecording(false)
    progressRef.current = 0
    return tokenRef.current
  }, [engine])

  const unlock = useCallback(() => {
    engine.unlock()
  }, [engine])

  /** Play the original sentence once. Pass the target when calling right after a sentence change. */
  const playOriginal = useCallback(
    async (explicit?: SpeakTarget | null): Promise<boolean> => {
      const current = explicit ?? targetRef.current
      const video = videoRef.current
      if (!current || !video) return false
      engine.unlock()
      const token = interrupt()
      setSounding('original')
      const finished = await engine.playSegment(
        video,
        { url: current.url, startMs: current.startMs, endMs: current.endMs, speed: speedRef.current || 1 },
        (ratio) => {
          progressRef.current = ratio
        },
      )
      if (token === tokenRef.current) {
        setSounding(null)
        progressRef.current = 0
        // Not stopped by anyone, yet it did not reach the end: blocked autoplay, a stall, an outside pause.
        if (!finished) setHint('no-sound')
      }
      return finished
    },
    [engine, interrupt, setHint, speedRef, videoRef],
  )

  const playMine = useCallback(async () => {
    const current = targetRef.current
    const latest = current ? takesRef.current[current.key] : undefined
    if (!latest) return false
    engine.unlock()
    const token = interrupt()
    setSounding('mine')
    const finished = await engine.playClip(latest.url, (ratio) => {
      progressRef.current = ratio
    }, latest.ms)
    if (token === tokenRef.current) {
      setSounding(null)
      progressRef.current = 0
    }
    return finished
  }, [engine, interrupt])

  const toggleOriginal = useCallback(() => {
    if (sounding === 'original') interrupt()
    else void playOriginal()
  }, [interrupt, playOriginal, sounding])

  const toggleMine = useCallback(() => {
    if (sounding === 'mine') interrupt()
    else void playMine()
  }, [interrupt, playMine, sounding])

  const upload = useCallback((current: SpeakTarget, take: ShadowTake) => {
    recordEnglishAttemptApi({
      courseId: current.courseId,
      sentenceIndex: current.sentenceIndex,
      mode: 'shadow',
      rhythm: 'echo',
      activeMs: take.activeMs,
      takeMs: take.ms,
      features: { mine: take.track },
      audio: take.blob,
    })
      .then((attempt) => {
        if (attempt.hardAdded) callbacksRef.current.onHardAdded?.(current)
      })
      .catch(() => {
        if (uploadFailedRef.current) return
        uploadFailedRef.current = true
        toast.error('录音没有存上（这次练习里仍能回放），请检查后端是否在运行。')
      })
  }, [])

  /** Finger (or Space) down: open the microphone and start a take. */
  const pressRecord = useCallback(async () => {
    const current = targetRef.current
    if (!current) return
    pressedRef.current = true
    engine.unlock()
    const token = interrupt()
    setHint(null)
    const hadMic = engine.micStatus === 'granted'
    const status = await engine.openMic()
    setMicStatus(status)
    if (token !== tokenRef.current) return
    if (status !== 'granted') {
      setHint(status === 'denied' ? 'mic-denied' : 'mic-unsupported')
      return
    }
    // The permission prompt swallowed the hold: the microphone is ready now, so say so.
    if (!pressedRef.current) {
      setHint(hadMic ? 'too-short' : 'mic-ready')
      return
    }
    const cap = takeCapMs(current.endMs - current.startMs, speedRef.current || 1)
    setCapMs(cap)
    setRecording(true)
    const result = await engine.startTake(cap)
    if (token !== tokenRef.current) return
    setRecording(false)
    if (!result) return
    const verdict = judgeTake(result)
    if (verdict !== 'keep') {
      setHint(verdict)
      return
    }
    const now = Date.now()
    const take: ShadowTake = {
      url: URL.createObjectURL(result.blob),
      blob: result.blob,
      track: summarizeFrames(result.frames),
      ms: Math.round(result.ms),
      activeMs: Math.min(MAX_ACTIVE_MS, now - activeSinceRef.current),
      at: now,
    }
    activeSinceRef.current = now
    const previous = takesRef.current[current.key]
    if (previous) URL.revokeObjectURL(previous.url)
    const next = { ...takesRef.current, [current.key]: take }
    takesRef.current = next
    setTakes(next)
    if (result.capped) setHint('capped')
    upload(current, take)
    callbacksRef.current.onTake?.(current, take)
  }, [engine, interrupt, setHint, speedRef, upload])

  /** Finger (or Space) up: end the take. A tap is not a take. */
  const releaseRecord = useCallback(() => {
    pressedRef.current = false
    if (!engine.recording) return
    if (engine.takeElapsed < HOLD_MIN_MS) {
      engine.cancelTake()
      setRecording(false)
      setHint('too-short')
      return
    }
    engine.stopTake()
  }, [engine, setHint])

  const stop = useCallback(() => {
    pressedRef.current = false
    interrupt()
  }, [interrupt])

  // Backgrounding the page (lock, app switch, call) stops everything: iOS kills the
  // microphone and pauses media there anyway, and we must not come back "playing".
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', stop)
    }
  }, [stop])

  // Leaving the page: release the microphone and the take blobs.
  useEffect(() => {
    return () => {
      tokenRef.current += 1
      engine.dispose()
      Object.values(takesRef.current).forEach((take) => URL.revokeObjectURL(take.url))
    }
  }, [engine])

  const latest = target ? takes[target.key] : undefined

  return {
    engine,
    sounding,
    recording,
    capMs,
    micStatus,
    latest,
    hint,
    progressRef,
    unlock,
    playOriginal,
    toggleOriginal,
    toggleMine,
    pressRecord,
    releaseRecord,
    stop,
  }
}

export type ShadowSpeak = ReturnType<typeof useShadowSpeak>
