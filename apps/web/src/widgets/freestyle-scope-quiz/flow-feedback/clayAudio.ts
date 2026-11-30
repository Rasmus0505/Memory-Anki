import {
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'

/**
 * 刷题流「粘土果冻」采样音效。
 * 声音来自音效库真实录音（tools/sound_design/build_quiz_clay.py 生成），这里只负责解码和播放；
 * 采样还没解码完（首次打开、离线首帧）时返回 false，由调用方回退到合成音。
 */

export type ClayCue =
  | 'press'
  | 'plop'
  | 'thud'
  | 'burst'
  | 'burst_perfect'
  | 'stone_birth'
  | 'stone_harden'
  | 'stone_tok'
  | 'shatter_r1'
  | 'shatter_r2'
  | 'shatter_r3'
  | 'all_clear'
  | 'swipe'

const CUE_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob('./sounds/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
  ).map(([path, url]) => [path.replace(/^.*\/(.+)\.mp3$/, '$1'), url]),
)

let sharedAudioCtx: AudioContext | null = null
const buffers = new Map<string, AudioBuffer>()
let loading: Promise<void> | null = null

export function getQuizAudioContext(): { ctx: AudioContext; gainScale: number } | null {
  if (typeof window === 'undefined') return null
  const settings = readReviewFeedbackSettings()
  if (!settings.soundEnabled) return null
  const rawVolume = getReviewFeedbackEffectiveVolume(settings)
  if (rawVolume <= 0) return null
  const gainScale = Math.min(2, rawVolume)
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
  if (sharedAudioCtx.state === 'suspended' || (sharedAudioCtx.state as string) === 'interrupted') {
    void sharedAudioCtx.resume().catch(() => undefined)
  }
  void preloadClayAudio()
  return { ctx: sharedAudioCtx, gainScale }
}

/** 解码全部采样（约 146 KB），失败静默：音效永远不能阻塞作答。 */
export function preloadClayAudio(): Promise<void> {
  if (loading) return loading
  const ctx = sharedAudioCtx
  if (!ctx || typeof fetch !== 'function') return Promise.resolve()
  loading = Promise.all(
    Object.entries(CUE_URLS).map(async ([name, url]) => {
      try {
        const response = await fetch(url)
        if (!response.ok) return
        const data = await response.arrayBuffer()
        const buffer = await ctx.decodeAudioData(data)
        buffers.set(name, buffer)
      } catch {
        // Missing or undecodable sample → caller falls back to synth.
      }
    }),
  ).then(() => undefined)
  return loading
}

export function playClayCue(
  cue: ClayCue,
  {
    rate = 1,
    gain = 1,
    delay = 0,
  }: { rate?: number; gain?: number; delay?: number } = {},
): boolean {
  const audio = getQuizAudioContext()
  if (!audio) return true // 声音关闭：视为已处理，不要再回退合成音
  const buffer = buffers.get(cue)
  if (!buffer) return false
  const { ctx, gainScale } = audio
  try {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    const amp = ctx.createGain()
    amp.gain.value = 0.9 * gain * gainScale
    source.connect(amp)
    amp.connect(ctx.destination)
    source.start(ctx.currentTime + Math.max(0, delay))
    return true
  } catch {
    return false
  }
}

/** 五声音阶：泥团一格比一格高，满格前一格最“悬”。 */
const LADDER_SEMITONES = [0, 2, 4, 7, 9, 12, 14] as const

export function chargeStepRate(stepIndex: number): number {
  const semis = LADDER_SEMITONES[Math.max(0, Math.min(LADDER_SEMITONES.length - 1, stepIndex - 1))]
  return 2 ** (semis / 12)
}

/** 测试用：重置解码缓存。 */
export function resetClayAudioForTests() {
  buffers.clear()
  loading = null
  sharedAudioCtx = null
}
