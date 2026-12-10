import '@/styles/english-dictation.css'
import '@/styles/english-shadow.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, CircleAlert, LoaderCircle, Pause, Play, Sparkles, Star, Zap } from 'lucide-react'
import type { EnglishHardSentence, EnglishRecordingRef } from '@/shared/api/contracts'
import {
  listEnglishHardSentencesApi,
  setEnglishHardSentenceApi,
} from '@/modules/english/domain/english-entity/api'
import { cn } from '@/shared/lib/utils'
import { useRouteActiveRef, useRouteResidency } from '@/shared/routing/RouteResidency'
import { getShadowAudioEngine } from './shadowAudioEngine'
import { ShadowTracks } from './components/ShadowTracks'
import { toVoiceTrack } from './shadowTypes'

/**
 * 难句本: every sentence you starred or kept stumbling on, across all films.
 * Each row lets you hear your first take next to your latest — progress you can hear.
 * Keys: ↑↓ move · 1 first take · 2 latest take · S remove · Enter drill all · Esc back.
 */
export function EnglishHardBookPage() {
  const navigate = useNavigate()
  const engine = useMemo(() => getShadowAudioEngine(), [])
  const [items, setItems] = useState<EnglishHardSentence[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState<number | null>(null)
  const progressRef = useRef(0)
  const listRef = useRef<HTMLOListElement>(null)

  useEffect(() => {
    listEnglishHardSentencesApi()
      .then(({ items: rows }) => setItems(rows))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : '难句本没有加载出来。'))
    return () => engine.stopClip()
  }, [engine])

  const play = useCallback(
    (recording: EnglishRecordingRef | null) => {
      if (!recording?.audioUrl) return
      if (playing === recording.id) {
        engine.stopClip()
        setPlaying(null)
        return
      }
      setPlaying(recording.id)
      progressRef.current = 0
      void engine
        .playClip(recording.audioUrl, (ratio) => {
          progressRef.current = ratio
        })
        .then(() => setPlaying((current) => (current === recording.id ? null : current)))
    },
    [engine, playing],
  )

  const remove = useCallback((entry: EnglishHardSentence) => {
    setItems((previous) => previous?.filter((item) => item !== entry) ?? previous)
    void setEnglishHardSentenceApi(entry.courseId, entry.sentenceIndex, false).catch(() => undefined)
  }, [])

  const drill = useCallback(() => navigate('/english/listening/drill'), [navigate])

  const handlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  handlerRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    const list = items ?? []
    const current = list[cursor]
    const handled = (() => {
      switch (event.code) {
        case 'ArrowDown':
          setCursor((value) => Math.min(list.length - 1, value + 1))
          return true
        case 'ArrowUp':
          setCursor((value) => Math.max(0, value - 1))
          return true
        case 'Digit1':
          play(current?.firstRecording ?? null)
          return true
        case 'Digit2':
        case 'Space':
          play(current?.latestRecording ?? null)
          return true
        case 'KeyS':
        case 'Delete':
          if (current) remove(current)
          setCursor((value) => Math.max(0, Math.min(value, list.length - 2)))
          return true
        case 'Enter':
          if (list.length > 0) drill()
          return true
        case 'Escape':
          navigate('/english/listening')
          return true
        default:
          return false
      }
    })()
    if (handled) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  const routeActiveRef = useRouteActiveRef()
  const { isActive: routeActive } = useRouteResidency()
  useEffect(() => {
    if (!routeActive) {
      engine.stopClip()
      setPlaying(null)
    }
  }, [engine, routeActive])
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return
      handlerRef.current(event)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [routeActiveRef])
  useEffect(() => {
    listRef.current?.children[cursor]?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  return (
    <div className="ed-library sh-book" data-testid="english-hard-book">
      <div className="ed-library__ambient" aria-hidden />
      <div className="sh-book__inner">
        <header className="sh-book__head">
          <button type="button" className="sh-icon" onClick={() => navigate('/english/listening')} aria-label="返回片库">
            <ArrowLeft className="size-4" />
          </button>
          <h1>难句本</h1>
          <span className="sh-book__count">{items?.length ?? ''}</span>
          <button
            type="button"
            className="sh-btn sh-btn--primary"
            onClick={drill}
            disabled={!items || items.length === 0}
          >
            <Play className="size-4" fill="currentColor" /> 集中重练 <kbd>Enter</kbd>
          </button>
        </header>

        {error ? (
          <div className="ed-empty">
            <CircleAlert className="size-6" />
            <p>{error}</p>
          </div>
        ) : !items ? (
          <div className="ed-empty">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="ed-empty">
            <Sparkles className="size-6" />
            <h3>还没有难句</h3>
            <p>跟读时按 S 收藏；同一句一天练到第 4 遍，或听写错得多，会自动收进来。</p>
          </div>
        ) : (
          <>
            <ol className="sh-book__list" ref={listRef}>
              {items.map((entry, position) => (
                <li
                  key={`${entry.courseId}:${entry.sentenceIndex}`}
                  className={cn('sh-book__row', position === cursor && 'is-cursor')}
                  onMouseEnter={() => setCursor(position)}
                >
                  <div className="sh-book__text">
                    <p lang="en">{entry.textEn}</p>
                    <span>
                      {entry.source === 'auto' ? (
                        <Zap className="size-3" aria-label="自动捕获" />
                      ) : (
                        <Star className="size-3" aria-label="手动收藏" />
                      )}
                      {entry.courseTitle} · #{entry.sentenceIndex + 1}
                      {entry.takeCount > 0 ? ` · ${entry.takeCount} 遍` : ''}
                    </span>
                  </div>
                  <div className="sh-book__takes">
                    {entry.firstRecording ? (
                      <TakeChip
                        label="初"
                        recording={entry.firstRecording}
                        playing={playing === entry.firstRecording.id}
                        progressRef={progressRef}
                        onPlay={() => play(entry.firstRecording)}
                      />
                    ) : null}
                    {entry.latestRecording && entry.latestRecording.id !== entry.firstRecording?.id ? (
                      <TakeChip
                        label="近"
                        recording={entry.latestRecording}
                        playing={playing === entry.latestRecording.id}
                        progressRef={progressRef}
                        onPlay={() => play(entry.latestRecording)}
                      />
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="sh-icon sh-icon--on"
                    onClick={() => remove(entry)}
                    aria-label="移出难句本"
                    title="移出难句本 · S"
                  >
                    <Star className="size-4" fill="currentColor" />
                  </button>
                </li>
              ))}
            </ol>
            <p className="sh-book__keys">
              <kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>1</kbd> 初录 · <kbd>2</kbd> 近录 · <kbd>S</kbd> 移出 · <kbd>Enter</kbd> 重练
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function TakeChip({
  label,
  recording,
  playing,
  progressRef,
  onPlay,
}: {
  label: string
  recording: EnglishRecordingRef
  playing: boolean
  progressRef: { current: number }
  onPlay: () => void
}) {
  return (
    <button type="button" className={cn('sh-take', playing && 'is-playing')} onClick={onPlay} title={label === '初' ? '第一次录音 · 1' : '最近一次录音 · 2'}>
      <span className="sh-take__label">
        {playing ? <Pause className="size-3" /> : label}
      </span>
      <ShadowTracks
        className="sh-take__tracks"
        compact
        original={toVoiceTrack(recording.features.original)}
        mine={toVoiceTrack(recording.features.mine)}
        live={false}
        sounding={playing ? 'mine' : null}
        progressRef={progressRef}
      />
    </button>
  )
}

export default EnglishHardBookPage
