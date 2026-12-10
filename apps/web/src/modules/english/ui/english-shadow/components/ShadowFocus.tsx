import { MicOff, Play, Star } from 'lucide-react'
import type { EnglishShadowTextMode } from '@/modules/settings/public'
import { DECIDE_MS, type ShadowGear, type ShadowPhase } from '@/modules/english/domain/english-shadow/flow'
import type { VoiceTrack } from '@/modules/english/domain/english-shadow/voice'
import { cn } from '@/shared/lib/utils'
import type { MicStatus, ShadowAudioEngine } from '../shadowAudioEngine'
import type { ShadowItem } from '../shadowTypes'
import { ShadowLevel } from './ShadowChrome'
import { ShadowTracks, type ShadowLane } from './ShadowTracks'

interface Props {
  item: ShadowItem
  engine: ShadowAudioEngine
  phase: ShadowPhase
  gear: ShadowGear
  armed: boolean
  micStatus: MicStatus
  sounding: ShadowLane | null
  progressRef: { current: number }
  original: VoiceTrack | null
  mine: VoiceTrack | null
  takeCount: number
  /** takes recorded in this sitting — "show after a take" looks only at these */
  sessionTakeCount: number
  starred: boolean
  textMode: EnglishShadowTextMode
  showTranslation: boolean
  decideKey: number
  nothingHeard: number
  onArm: () => void
}

/**
 * The single focus area under the video. State is carried by colour, border and size:
 *   listening  → cool teal frame      recording → warm amber, breathing, live dot
 *   reviewing  → both curves, the sounding one bright
 *   deciding   → auto: a flowing bar runs out and moves on · manual: a still anchor
 */
export function ShadowFocus({
  item,
  engine,
  phase,
  gear,
  armed,
  micStatus,
  sounding,
  progressRef,
  original,
  mine,
  takeCount,
  sessionTakeCount,
  starred,
  textMode,
  showTranslation,
  decideKey,
  nothingHeard,
  onArm,
}: Props) {
  const revealed = textMode === 'show' || (textMode === 'after' && sessionTakeCount > 0)
  const live = phase === 'listening' || phase === 'recording'
  const words = item.textEn.split(/\s+/).filter(Boolean)
  return (
    <section className="sh-focus" data-phase={phase} data-gear={gear} data-armed={armed || undefined}>
      <div className="sh-focus__line">
        {revealed ? (
          <p className="sh-sentence" lang="en">
            {item.textEn}
          </p>
        ) : (
          <p className="sh-sentence sh-sentence--veiled" aria-label="字幕已隐藏（T 切换）">
            {words.map((word, index) => (
              <span key={index} style={{ width: `${Math.min(9, Math.max(1.2, word.length * 0.55))}em` }} />
            ))}
          </p>
        )}
        <Star
          className={cn('sh-star', starred && 'is-on')}
          aria-label={starred ? '在难句本里（S 移出）' : '不在难句本（S 收藏）'}
          fill={starred ? 'currentColor' : 'none'}
        />
      </div>
      {showTranslation && item.textZh ? <p className="sh-zh">{item.textZh}</p> : null}

      <div className="sh-tracks">
        <ShadowTracks
          className="sh-tracks__canvas"
          original={original}
          mine={mine}
          liveOriginal={live ? () => engine.originalFrames : undefined}
          liveMine={phase === 'recording' ? () => engine.takeFrames : undefined}
          live={live}
          sounding={sounding}
          progressRef={progressRef}
        />
        <ShadowLevel engine={engine} phase={phase} />
        {micStatus === 'denied' || micStatus === 'unsupported' ? (
          <span className="sh-micoff" title="在浏览器地址栏允许麦克风，或按 Tab 改用听写">
            <MicOff className="size-4" />
            <span>{micStatus === 'denied' ? '麦克风未允许' : '浏览器不支持录音'} · Tab 听写</span>
          </span>
        ) : null}
        {nothingHeard > 0 ? <span key={nothingHeard} className="sh-nothing" aria-hidden /> : null}
      </div>

      <div className="sh-focus__foot">
        <span className="sh-pips" aria-label={`本句跟读 ${takeCount} 次`}>
          {Array.from({ length: Math.min(takeCount, 12) }, (_, index) => (
            <i key={index} />
          ))}
          {takeCount > 12 ? <em>{takeCount}</em> : null}
        </span>
        <span className="sh-flow" aria-hidden>
          {phase === 'deciding' && gear === 'auto' ? (
            <span key={decideKey} className="sh-flow__run" style={{ animationDuration: `${DECIDE_MS}ms` }} />
          ) : (
            <span className="sh-flow__anchor" />
          )}
        </span>
      </div>

      {!armed ? (
        <button type="button" className="sh-start" onClick={onArm} aria-label="开始跟读（空格或回车）">
          <span className="sh-start__ring">
            <Play className="size-6 translate-x-0.5" fill="currentColor" />
          </span>
          <kbd>Space</kbd>
        </button>
      ) : null}
    </section>
  )
}
