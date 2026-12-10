import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/shared/lib/utils'
import { scienceCard, TAG_SCIENCE } from '../model/science'
import { momentLines, type MomentLine } from '../model/moments'
import type { EngineMoment, EngineTag } from '../model/types'
import { ScienceCardView } from './ScienceCardView'
import './engine.css'

const TAG_TONE: Record<string, string> = {
  retest: 'text-qf-rose bg-qf-rose/10',
  probe: 'text-qf-rose bg-qf-rose/10',
  guess_check: 'text-qf-violet bg-qf-violet/10',
  golden: 'text-qf-amber bg-qf-amber/10',
  new: 'text-qf-sky bg-qf-sky/10',
  deepen: 'text-qf-sky bg-qf-sky/10',
  discriminate: 'text-qf-violet bg-qf-violet/10',
  sweep: 'text-qf-ok bg-qf-ok/10',
  crit: 'text-qf-ok bg-qf-ok/10',
}

export interface EngineStripProps {
  tag?: EngineTag | null
  moment?: EngineMoment | null
  resolved: boolean
  correct: boolean | null | undefined
  /** 这题当前的诚实标记 */
  honest?: 'guess' | 'unknown' | null
  /** 作答前：不会（直接看答案，记为没掌握） */
  onUnknown?: () => void
  /** 答对后：标成 / 取消“蒙的” */
  onGuess?: (guess: boolean) => void
  /** G 键是否生效（面板打开、页面在后台时传 false） */
  keyboard?: boolean
  className?: string
}

/**
 * 题卡上方的一行：作答前是“为什么出这道”的小标签 +「不会」键；答完是“答后瞬间”+「蒙的」键。
 * 只占一行；所有解释都折叠，点开才看（认知负荷）。
 */
export function EngineStrip({ tag, moment, resolved, correct, honest, onUnknown, onGuess, keyboard = true, className }: EngineStripProps) {
  const canUnknown = !resolved && Boolean(onUnknown)
  const canGuess = resolved && correct === true && honest !== 'unknown' && Boolean(onGuess)
  const guessed = honest === 'guess'
  const handlers = useRef({ canUnknown, canGuess, guessed, onUnknown, onGuess })
  handlers.current = { canUnknown, canGuess, guessed, onUnknown, onGuess }

  useEffect(() => {
    if (!keyboard) return
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.key.toLowerCase() !== 'g') return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      const h = handlers.current
      if (h.canUnknown) {
        event.preventDefault()
        h.onUnknown?.()
      } else if (h.canGuess) {
        event.preventDefault()
        h.onGuess?.(!h.guessed)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [keyboard])

  const showTag = Boolean(tag) && !resolved
  const lines = resolved && moment ? momentLines(moment, guessed) : []
  if (!showTag && !lines.length && !canUnknown && !canGuess) return null
  return (
    <div className={cn('flex min-h-8 items-center gap-2 text-xs', className)} data-testid="engine-strip">
      {showTag && tag ? <TagChip tag={tag} /> : null}
      {lines.length ? <MomentLines lines={lines} /> : null}
      <span className="flex-1" />
      {canUnknown ? (
        <button
          type="button"
          onClick={onUnknown}
          title="不会：直接看答案，记为还没掌握（G）"
          className="qf-press flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 font-medium text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink"
        >
          不会 <kbd className="qf-kbd">G</kbd>
        </button>
      ) : null}
      {canGuess ? (
        <button
          type="button"
          aria-pressed={guessed}
          onClick={() => onGuess?.(!guessed)}
          title={guessed ? '取消“蒙的”（G）' : '其实是蒙的：不算掌握，稍后换个问法复验（G）'}
          className={cn(
            'qf-press flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 font-medium',
            guessed ? 'bg-qf-violet/15 text-qf-violet' : 'text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink',
          )}
        >
          {guessed ? '已记为蒙的' : '蒙的'} <kbd className="qf-kbd">G</kbd>
        </button>
      ) : null}
    </div>
  )
}

function TagChip({ tag }: { tag: EngineTag }) {
  const [open, setOpen] = useState(false)
  const [science, setScience] = useState(false)
  const id = useId()
  const card = scienceCard(TAG_SCIENCE[tag.tag])
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className={cn('qf-press flex h-7 items-center gap-1 rounded-full px-2.5 font-semibold', TAG_TONE[tag.tag] ?? 'bg-qf-glass text-qf-ink-soft')}
      >
        {tag.label}
      </button>
      {open ? (
        <div
          id={id}
          role="dialog"
          aria-label={`为什么出这道：${tag.label}`}
          className="le-pop absolute left-0 top-9 z-20 w-[min(320px,80vw)] rounded-2xl border border-qf-border bg-qf-elevated p-3 text-[13px] leading-relaxed text-qf-ink shadow-[0_18px_40px_-18px_var(--color-qf-shadow)]"
        >
          <p>{tag.hint}</p>
          {tag.points.length ? (
            <p className="mt-1.5 text-qf-muted">考的是：{tag.points.join('、')}</p>
          ) : null}
          {card ? (
            science ? (
              <ScienceCardView card={card} className="mt-2" />
            ) : (
              <button type="button" onClick={() => setScience(true)} className="mt-2 text-xs font-medium text-qf-sky">
                背后的原理：{card.title} ›
              </button>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const TONE_CLASS: Record<MomentLine['tone'], string> = {
  ok: 'text-qf-ok',
  bad: 'text-qf-bad',
  gold: 'text-qf-gold-deep',
  sky: 'text-qf-sky',
  violet: 'text-qf-violet',
  muted: 'text-qf-muted',
}

function MomentLines({ lines }: { lines: MomentLine[] }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5" aria-live="polite">
      {lines.map((line, index) => (
        <span
          key={line.key}
          title={line.detail}
          style={{ animationDelay: `${index * 120}ms` }}
          className={cn('le-moment inline-flex min-w-0 items-center gap-1 font-medium', TONE_CLASS[line.tone], line.big && 'le-moment-big font-semibold')}
        >
          {line.key === 'rp' ? <span aria-hidden className="le-ripple" /> : null}
          <span className="truncate">{line.text}</span>
        </span>
      ))}
    </div>
  )
}
