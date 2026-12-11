import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Mic, MicOff, Play, Square } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { ShadowSpeak, SpeakHint } from '../useShadowSpeak'

const HINT_TEXT: Record<SpeakHint, string> = {
  'too-short': '要按住说话，松开才结束',
  silent: '没听到声音，靠近麦克风再试一次',
  capped: '到时长上限了，已自动停下并保存',
  'mic-denied': '麦克风没有被允许：在浏览器或系统设置里打开',
  'mic-unsupported': '这个浏览器不能录音',
  'mic-ready': '麦克风准备好了，再按住说一遍',
  'no-sound': '原音没有播出来，再点一次「原音」',
}

interface Props {
  speak: ShadowSpeak
  speed: number
  onCycleSpeed: () => void
  canPrev: boolean
  onPrev: () => void
  onNext: () => void
  /** "下一句", or "完成" on the last sentence */
  nextLabel: string
  className?: string
}

/**
 * The speaking deck. Read top to bottom it is the whole routine:
 *   原音 (listen) · 我的 (compare) — two cards side by side, tap to play, tap again to stop
 *   ● hold to record, release to stop — the one big thing under your thumb
 *   ‹ previous · next ›
 * Only the original ever plays by itself, and only when the host says so.
 */
export function ShadowDeck({ speak, speed, onCycleSpeed, canPrev, onPrev, onNext, nextLabel, className }: Props) {
  const rootRef = useRef<HTMLElement>(null)
  const { sounding, recording, latest, hint, micStatus } = speak
  useDeckMeters(rootRef, speak)

  // Keep focus where it is (the spelling input in mixed mode) and stop text selection on long press.
  const holdFocus = (event: ReactPointerEvent) => event.preventDefault()

  const onRecordDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button > 0) return
    event.preventDefault()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Older WebKit: the release still arrives on the button in practice.
    }
    void speak.pressRecord()
  }

  const micBlocked = micStatus === 'denied' || micStatus === 'unsupported'
  const guide = recording
    ? '松开结束'
    : latest
      ? '点「原音」「我的」对比，满意就下一句'
      : '听完原音，按住下面的按钮跟读'

  return (
    <section
      ref={rootRef}
      className={cn('sd', className)}
      data-recording={recording || undefined}
      data-sounding={sounding ?? undefined}
      data-taken={latest ? true : undefined}
      aria-label="跟读"
      data-testid="shadow-deck"
    >
      <div className="sd-cards">
        <div className="sd-card sd-card--original" data-on={sounding === 'original' || undefined}>
          <button
            type="button"
            className="sd-card__main"
            onPointerDown={holdFocus}
            onClick={speak.toggleOriginal}
            aria-label={sounding === 'original' ? '停止原音（J）' : '播放原音（J）'}
            aria-pressed={sounding === 'original'}
          >
            <span className="sd-card__icon">
              {sounding === 'original' ? <Square className="size-3.5" fill="currentColor" /> : <Play className="size-4 translate-x-px" fill="currentColor" />}
            </span>
            <span className="sd-card__label">原音</span>
            <kbd className="sd-kbd">J</kbd>
            <span className="sd-card__bar" aria-hidden><i /></span>
          </button>
          <button
            type="button"
            className="sd-card__speed"
            onPointerDown={holdFocus}
            onClick={onCycleSpeed}
            aria-label={`语速 ${speed} 倍，点按切换`}
            title="语速 · = 加快 / - 放慢"
          >
            {speed}×
          </button>
        </div>

        <div className="sd-card sd-card--mine" data-on={sounding === 'mine' || undefined} data-empty={!latest || undefined}>
          <button
            type="button"
            className="sd-card__main"
            onPointerDown={holdFocus}
            onClick={speak.toggleMine}
            disabled={!latest}
            aria-label={!latest ? '还没有录音' : sounding === 'mine' ? '停止我的录音（K）' : '播放我的录音（K）'}
            aria-pressed={sounding === 'mine'}
          >
            <span className="sd-card__icon">
              {sounding === 'mine' ? <Square className="size-3.5" fill="currentColor" /> : <Play className="size-4 translate-x-px" fill="currentColor" />}
            </span>
            <span className="sd-card__label">我的</span>
            <span className="sd-card__meta">{latest ? `${(latest.ms / 1000).toFixed(1)}s` : '未录'}</span>
            <kbd className="sd-kbd">K</kbd>
            <span className="sd-card__bar" aria-hidden><i /></span>
          </button>
        </div>
      </div>

      <div className="sd-controls">
        <button
          type="button"
          className="sd-nav"
          onPointerDown={holdFocus}
          onClick={onPrev}
          disabled={!canPrev}
          aria-label="上一句（←）"
        >
          <ChevronLeft className="size-5" />
        </button>

        <div className="sd-rec-wrap">
          <button
            type="button"
            className="sd-rec"
            onPointerDown={onRecordDown}
            onPointerUp={speak.releaseRecord}
            onPointerCancel={speak.releaseRecord}
            onLostPointerCapture={speak.releaseRecord}
            onContextMenu={(event) => event.preventDefault()}
            aria-label={recording ? '松开结束录音' : '按住录音（按住空格）'}
            aria-pressed={recording}
            data-testid="shadow-record"
          >
            <span className="sd-rec__ring" aria-hidden />
            <span className="sd-rec__core">{micBlocked ? <MicOff className="size-6" /> : <Mic className="size-6" />}</span>
          </button>
          <span className="sd-rec__caption">
            {recording ? '松开结束' : '按住录音'}
            <kbd className="sd-kbd">Space</kbd>
          </span>
        </div>

        <button type="button" className="sd-next" onPointerDown={holdFocus} onClick={onNext} aria-label={`${nextLabel}（Enter）`}>
          <span>{nextLabel}</span>
          <ChevronRight className="size-4" />
        </button>
      </div>

      <p className={cn('sd-hint', hint && 'is-alert')} role="status" key={hint?.id ?? 'guide'}>
        {hint ? HINT_TEXT[hint.kind] : guide}
      </p>
    </section>
  )
}

/** Progress of what is sounding, the take's share of its time cap, and the mic level — written as CSS variables, outside React. */
function useDeckMeters(rootRef: React.RefObject<HTMLElement | null>, speak: ShadowSpeak) {
  const { engine, progressRef, sounding, recording, capMs } = speak
  useEffect(() => {
    const node = rootRef.current
    if (!node) return
    if (!sounding && !recording) {
      node.style.setProperty('--p', '0')
      node.style.setProperty('--t', '0')
      node.style.setProperty('--level', '0')
      return
    }
    let frame = 0
    let level = 0
    const tick = () => {
      node.style.setProperty('--p', progressRef.current.toFixed(4))
      if (recording) {
        level = level * 0.6 + engine.level * 0.4
        node.style.setProperty('--level', level.toFixed(3))
        node.style.setProperty('--t', capMs > 0 ? Math.min(1, engine.takeElapsed / capMs).toFixed(4) : '0')
      }
      frame = window.requestAnimationFrame(tick)
    }
    tick()
    return () => window.cancelAnimationFrame(frame)
  }, [capMs, engine, progressRef, recording, rootRef, sounding])
}
