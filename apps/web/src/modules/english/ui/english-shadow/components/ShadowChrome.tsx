import { useEffect, useRef } from 'react'
import { ArrowLeft, CircleHelp, Gauge, Hand, Mic, Waves } from 'lucide-react'
import type { ShadowGear, ShadowPhase, ShadowRhythm } from '@/modules/english/domain/english-shadow/flow'
import { cn } from '@/shared/lib/utils'
import type { ShadowAudioEngine } from '../shadowAudioEngine'
import type { ShadowItem } from '../shadowTypes'

interface HeaderProps {
  title: string
  eyebrow: string
  position: number
  total: number
  done: number
  gear: ShadowGear
  rhythm: ShadowRhythm
  speed: number
  canSwitchMode: boolean
  onBack: () => void
  onSwitchMode: () => void
  onToggleGear: () => void
  onToggleRhythm: () => void
  onHelp: () => void
}

/** One quiet line: back · title · position · the two gears · help. Words only where icons can't say it. */
export function ShadowHeader({
  title,
  eyebrow,
  position,
  total,
  done,
  gear,
  rhythm,
  speed,
  canSwitchMode,
  onBack,
  onSwitchMode,
  onToggleGear,
  onToggleRhythm,
  onHelp,
}: HeaderProps) {
  const ratio = total > 0 ? Math.min(1, done / total) : 0
  return (
    <header className="sh-top">
      <button type="button" className="sh-icon" onClick={onBack} aria-label="返回片库" title="返回片库">
        <ArrowLeft className="size-4" />
      </button>
      <div className="sh-top__title">
        <span className="sh-top__eyebrow">{eyebrow}</span>
        <h1 title={title}>{title}</h1>
      </div>
      <div className="sh-top__count" aria-label={`第 ${position} 句，共 ${total} 句，已过 ${done} 句`}>
        <strong>{String(position).padStart(2, '0')}</strong>
        <span>/ {String(total).padStart(2, '0')}</span>
        <span className="sh-top__track" aria-hidden>
          <span style={{ width: `${ratio * 100}%` }} />
        </span>
      </div>
      <div className="sh-top__actions">
        {speed !== 1 ? <span className="sh-speed">{speed}×</span> : null}
        {canSwitchMode ? (
          <div className="sh-modes" role="tablist" aria-label="练习方式（Tab 切换）">
            <button type="button" role="tab" aria-selected className="is-on">
              跟读
            </button>
            <button type="button" role="tab" aria-selected={false} onClick={onSwitchMode} title="Tab 切到听写">
              听写
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className={cn('sh-icon', gear === 'auto' && 'sh-icon--on')}
          onClick={onToggleGear}
          aria-pressed={gear === 'auto'}
          aria-label={gear === 'auto' ? '自动挡（A 切换）' : '手动挡（A 切换）'}
          title={gear === 'auto' ? '自动挡 · 听完自动录、说完自动停 · A' : '手动挡 · 每一步都由你按键 · A'}
        >
          {gear === 'auto' ? <Gauge className="size-4" /> : <Hand className="size-4" />}
        </button>
        <button
          type="button"
          className={cn('sh-icon', rhythm === 'overlap' && 'sh-icon--on')}
          onClick={onToggleRhythm}
          aria-pressed={rhythm === 'overlap'}
          aria-label={rhythm === 'overlap' ? '同步跟说（O 切换）' : '听完再说（O 切换）'}
          title={rhythm === 'overlap' ? '同步跟说 · 和原声一起说（戴耳机）· O' : '听完再说 · O'}
        >
          {rhythm === 'overlap' ? <Waves className="size-4" /> : <Mic className="size-4" />}
        </button>
        <button type="button" className="sh-icon" onClick={onHelp} aria-label="按键与设置（?）" title="按键与设置 · ?">
          <CircleHelp className="size-4" />
        </button>
      </div>
    </header>
  )
}

/** The microphone dot: its size follows your voice while recording. Updated outside React. */
export function ShadowLevel({ engine, phase }: { engine: ShadowAudioEngine; phase: ShadowPhase }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = ref.current
    if (phase !== 'recording') {
      node?.style.setProperty('--level', '0')
      return
    }
    let frame = 0
    let smoothed = 0
    const tick = () => {
      smoothed = smoothed * 0.6 + engine.level * 0.4
      node?.style.setProperty('--level', smoothed.toFixed(3))
      frame = window.requestAnimationFrame(tick)
    }
    tick()
    return () => window.cancelAnimationFrame(frame)
  }, [engine, phase])
  return <span ref={ref} className="sh-level" aria-hidden />
}

interface StripProps {
  items: ShadowItem[]
  index: number
  passed: ReadonlySet<string>
  hard: ReadonlySet<string>
  onJump: (index: number) => void
}

/** Every sentence as one tick: passed = teal, 难句 = amber cap, current = tall. */
export function ShadowStrip({ items, index, passed, hard, onJump }: StripProps) {
  return (
    <nav className="sh-strip" aria-label="句子进度">
      {items.map((item, position) => (
        <button
          key={item.key}
          type="button"
          tabIndex={-1}
          className={cn(
            'sh-strip__tick',
            passed.has(item.key) && 'is-passed',
            hard.has(item.key) && 'is-hard',
            position === index && 'is-current',
          )}
          onClick={() => onJump(position)}
          title={`${position + 1}. ${item.textEn}`}
          aria-label={`第 ${position + 1} 句`}
          aria-current={position === index ? 'step' : undefined}
        />
      ))}
    </nav>
  )
}
