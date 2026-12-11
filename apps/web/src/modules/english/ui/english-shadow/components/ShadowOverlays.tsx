import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LoaderCircle, Mic, Pause, Play, Waves } from 'lucide-react'
import type { EnglishPracticeAttempt } from '@/shared/api/contracts'
import type { EnglishShadowSettings } from '@/modules/settings/public'
import { cn } from '@/shared/lib/utils'
import type { ShadowAudioEngine } from '../shadowAudioEngine'
import { toVoiceTrack } from '../shadowTypes'
import { ShadowTracks } from './ShadowTracks'

export const SHADOW_KEYS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: '按住录音，松开结束' },
  { keys: ['J'], label: '原音：播放 / 停止' },
  { keys: ['K'], label: '我的录音：播放 / 停止' },
  { keys: ['Enter', '→'], label: '下一句' },
  { keys: ['←'], label: '上一句' },
  { keys: ['S'], label: '收进 / 移出难句本' },
  { keys: ['H'], label: '本句录音档案' },
  { keys: ['T'], label: '字幕：常显 / 录后显示 / 隐藏' },
  { keys: ['C'], label: '中文译文' },
  { keys: ['`'], label: '遮挡板（盖住视频里的字幕）' },
  { keys: ['=', '-'], label: '语速 0.25×–1.5×（录音上限随语速变化）' },
  { keys: ['Tab'], label: '切换 跟读 / 听写 / 混合' },
  { keys: ['Esc'], label: '停下' },
]

/** Overlays live on <body>: inside the page they would sit under the app shell and the video. */
function Layer({ children }: { children: ReactNode }) {
  return createPortal(<div className="sh-layer">{children}</div>, document.body)
}

interface HelpProps {
  open: boolean
  settings: EnglishShadowSettings
  onChange: (next: EnglishShadowSettings) => void
  onClose: () => void
}

export function ShadowHelp({ open, settings, onChange, onClose }: HelpProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === '?' || event.key === 'F1') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, open])
  if (!open) return null
  const choice = <K extends keyof EnglishShadowSettings>(key: K, value: EnglishShadowSettings[K], label: string) => (
    <button
      type="button"
      className={cn('sh-choice', settings[key] === value && 'is-on')}
      aria-pressed={settings[key] === value}
      onClick={() => onChange({ ...settings, [key]: value })}
    >
      {label}
    </button>
  )
  return (
    <Layer>
    <div className="sh-overlay" role="dialog" aria-modal aria-label="按键与设置" onClick={onClose}>
      <div className="sh-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="sh-sheet__grid">
          <dl className="sh-keymap">
            {SHADOW_KEYS.map((entry) => (
              <div key={entry.label}>
                <dt>
                  {entry.keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dt>
                <dd>{entry.label}</dd>
              </div>
            ))}
          </dl>
          <div className="sh-prefs">
            <div className="sh-pref">
              <span>字幕</span>
              <div>
                {choice('text', 'show', '常显')}
                {choice('text', 'after', '录后显示')}
                {choice('text', 'hide', '隐藏')}
              </div>
            </div>
            <div className="sh-pref">
              <span>译文</span>
              <div>
                {choice('translation', true, '显示')}
                {choice('translation', false, '隐藏')}
              </div>
            </div>
            <p className="sh-note">每句进来自动放一遍原音，之后的录音、回放、下一句都由你来点。录音全部保存在本机，随 U 盘搬运。</p>
          </div>
        </div>
      </div>
    </div>
    </Layer>
  )
}

interface HistoryProps {
  open: boolean
  loading: boolean
  attempts: EnglishPracticeAttempt[]
  engine: ShadowAudioEngine
  onClose: () => void
}

function formatWhen(value: string | null) {
  if (!value) return ''
  const date = new Date(value.endsWith('Z') || value.includes('+') ? value : `${value}Z`)
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

/** 本句录音档案: every take of this sentence, oldest at the bottom — progress you can hear. */
export function ShadowHistory({ open, loading, attempts, engine, onClose }: HistoryProps) {
  const takes = useMemo(() => attempts.filter((attempt) => attempt.mode === 'shadow' && attempt.audioUrl), [attempts])
  const [cursor, setCursor] = useState(0)
  const [playingId, setPlayingId] = useState<number | null>(null)
  const progressRef = useRef(0)
  const listRef = useRef<HTMLOListElement>(null)

  useEffect(() => {
    if (open) setCursor(0)
    else {
      engine.stopClip()
      setPlayingId(null)
    }
  }, [engine, open])

  const play = (attempt: EnglishPracticeAttempt | undefined) => {
    if (!attempt?.audioUrl) return
    if (playingId === attempt.id) {
      engine.stopClip()
      setPlayingId(null)
      return
    }
    setPlayingId(attempt.id)
    progressRef.current = 0
    void engine
      .playClip(attempt.audioUrl, (ratio) => {
        progressRef.current = ratio
      })
      .then(() => setPlayingId((current) => (current === attempt.id ? null : current)))
  }
  const playRef = useRef(play)
  playRef.current = play

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      const handled = ['Escape', 'KeyH', 'ArrowUp', 'ArrowDown', 'Space', 'Enter'].includes(event.code)
      if (!handled) return
      event.preventDefault()
      event.stopPropagation()
      if (event.code === 'Escape' || event.code === 'KeyH') onClose()
      else if (event.code === 'ArrowUp') setCursor((value) => Math.max(0, value - 1))
      else if (event.code === 'ArrowDown') setCursor((value) => Math.min(takes.length - 1, value + 1))
      else if (!event.repeat) playRef.current(takes[cursor])
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [cursor, onClose, open, takes])

  useEffect(() => {
    listRef.current?.children[cursor]?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  if (!open) return null
  return (
    <Layer>
    <div className="sh-overlay sh-overlay--side" role="dialog" aria-modal aria-label="本句录音档案" onClick={onClose}>
      <aside className="sh-history" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>录音档案</h2>
          <span>{takes.length}</span>
        </header>
        {loading ? (
          <div className="sh-history__empty">
            <LoaderCircle className="size-5 animate-spin" />
          </div>
        ) : takes.length === 0 ? (
          <div className="sh-history__empty">还没有录音</div>
        ) : (
          <ol ref={listRef}>
            {takes.map((attempt, position) => (
              <li key={attempt.id} className={cn(position === cursor && 'is-cursor')}>
                <button type="button" onClick={() => { setCursor(position); play(attempt) }}>
                  <span className="sh-history__icon">
                    {playingId === attempt.id ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                  </span>
                  <span className="sh-history__when">
                    {formatWhen(attempt.createdAt)}
                    {attempt.rhythm === 'overlap' ? <Waves className="size-3" /> : <Mic className="size-3" />}
                  </span>
                  <ShadowTracks
                    className="sh-history__tracks"
                    compact
                    original={toVoiceTrack(attempt.features.original)}
                    mine={toVoiceTrack(attempt.features.mine)}
                    live={false}
                    sounding={playingId === attempt.id ? 'mine' : null}
                    progressRef={progressRef}
                  />
                </button>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
    </Layer>
  )
}

interface SummaryProps {
  open: boolean
  passed: number
  takes: number
  minutes: number
  hardAdded: number
  onRestart: () => void
  onBack: () => void
}

export function ShadowSummary({ open, passed, takes, minutes, hardAdded, onRestart, onBack }: SummaryProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Enter' || event.code === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (event.code === 'Enter') onRestart()
        else onBack()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onBack, onRestart, open])
  if (!open) return null
  return (
    <Layer>
    <div className="sh-overlay" role="dialog" aria-modal aria-label="本轮结束">
      <div className="sh-summary">
        <div className="sh-summary__figures">
          <div>
            <strong>{passed}</strong>
            <span>句</span>
          </div>
          <div>
            <strong>{takes}</strong>
            <span>次跟读</span>
          </div>
          <div>
            <strong>{minutes < 1 ? '<1' : Math.round(minutes)}</strong>
            <span>分钟</span>
          </div>
          <div>
            <strong>{hardAdded}</strong>
            <span>句进难句本</span>
          </div>
        </div>
        <div className="sh-summary__actions">
          <button type="button" className="sh-btn sh-btn--primary" onClick={onRestart}>
            <kbd>Enter</kbd> 再来一轮
          </button>
          <button type="button" className="sh-btn" onClick={onBack}>
            <kbd>Esc</kbd> 回片库
          </button>
        </div>
      </div>
    </div>
    </Layer>
  )
}
