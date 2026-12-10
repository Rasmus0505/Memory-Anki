import { useEffect, useRef } from 'react'
import { summarizeFrames, type VoiceFrame, type VoiceTrack } from '@/modules/english/domain/english-shadow/voice'

/**
 * The comparison picture, drawn without words:
 *   original loudness grows UP (teal), yours grows DOWN (amber) on one time axis,
 *   and both melodies (pitch, centred on each speaker) run across the full height.
 * Longer = slower; a flatter line = flatter intonation. The sounding voice is bright.
 */

export type ShadowLane = 'original' | 'mine'

interface Props {
  original: VoiceTrack | null
  mine: VoiceTrack | null
  /** live frames while capturing; they replace the stored track of that lane */
  liveOriginal?: () => readonly VoiceFrame[]
  liveMine?: () => readonly VoiceFrame[]
  live: boolean
  sounding: ShadowLane | null
  /** 0–1 position inside the sounding lane */
  progressRef: { current: number }
  className?: string
  compact?: boolean
}

const TEAL = [165, 38, 62] as const
const AMBER = [38, 82, 62] as const
const SEMITONE_RANGE = 12

function hsl([h, s, l]: readonly number[], alpha: number) {
  return `hsl(${h} ${s}% ${l}% / ${alpha})`
}

function liveTrack(frames: readonly VoiceFrame[]): VoiceTrack | null {
  if (frames.length < 2) return null
  const track = summarizeFrames(frames as VoiceFrame[], Math.min(240, frames.length), false)
  return { ...track, ms: frames[frames.length - 1].t }
}

export function ShadowTracks({
  original,
  mine,
  liveOriginal,
  liveMine,
  live,
  sounding,
  progressRef,
  className,
  compact = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef({ original, mine, liveOriginal, liveMine, sounding })
  propsRef.current = { original, mine, liveOriginal, liveMine, sounding }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let frame = 0
    let disposed = false

    const draw = () => {
      if (disposed) return
      const { width, height } = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      const ctx = canvas.getContext('2d')
      if (!ctx || width <= 0 || height <= 0) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      const state = propsRef.current
      const o = (state.liveOriginal ? liveTrack(state.liveOriginal()) : null) ?? state.original
      const m = (state.liveMine ? liveTrack(state.liveMine()) : null) ?? state.mine
      const span = Math.max(1200, o?.ms ?? 0, m?.ms ?? 0)
      const mid = height / 2
      const padX = 2

      ctx.fillStyle = 'hsl(44 22% 80% / 0.12)'
      ctx.fillRect(0, Math.round(mid), width, 1)

      const lane = (track: VoiceTrack | null, color: readonly number[], up: boolean, active: boolean) => {
        if (!track || track.env.length === 0) return 0
        const n = track.env.length
        const w = ((width - padX * 2) * Math.max(track.ms, 1)) / span
        const step = n > 1 ? w / (n - 1) : 0
        const amp = mid - 4
        ctx.beginPath()
        ctx.moveTo(padX, mid)
        track.env.forEach((value, index) => {
          ctx.lineTo(padX + index * step, up ? mid - value * amp : mid + value * amp)
        })
        ctx.lineTo(padX + (n - 1) * step, mid)
        ctx.closePath()
        ctx.fillStyle = hsl(color, active ? 0.34 : 0.14)
        ctx.fill()

        ctx.beginPath()
        let pen = false
        track.pitch.forEach((value, index) => {
          if (value == null) {
            pen = false
            return
          }
          const x = padX + index * step
          const y = mid - (Math.max(-SEMITONE_RANGE, Math.min(SEMITONE_RANGE, value)) / SEMITONE_RANGE) * (mid - 6)
          if (pen) ctx.lineTo(x, y)
          else ctx.moveTo(x, y)
          pen = true
        })
        ctx.lineWidth = compact ? 1.5 : active ? 2.4 : 1.6
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.strokeStyle = hsl(color, active ? 0.95 : 0.45)
        ctx.stroke()
        return w
      }

      const oWidth = lane(o, TEAL, true, state.sounding !== 'mine')
      const mWidth = lane(m, AMBER, false, state.sounding !== 'original')

      if (state.sounding && !live) {
        const laneWidth = state.sounding === 'original' ? oWidth : mWidth
        if (laneWidth > 0) {
          const x = padX + laneWidth * Math.min(1, Math.max(0, progressRef.current))
          ctx.fillStyle = hsl(state.sounding === 'original' ? TEAL : AMBER, 0.9)
          ctx.fillRect(Math.round(x), 0, 1.5, height)
        }
      }

      // Live curves are data, not decoration: they keep updating under reduced motion too.
      if (live || state.sounding) frame = window.requestAnimationFrame(draw)
    }

    draw()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null
    observer?.observe(canvas)
    return () => {
      disposed = true
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [compact, live, original, mine, sounding, progressRef])

  return <canvas ref={canvasRef} className={className} aria-hidden />
}
