import { ArrowLeft, CircleHelp } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { EnglishPracticeMode } from '@/modules/settings/public'
import { PracticeModeTabs } from '@/modules/english/ui/english-dictation/components/PracticeModeTabs'
import type { ShadowItem } from '../shadowTypes'

interface HeaderProps {
  title: string
  eyebrow: string
  position: number
  total: number
  done: number
  practiceMode: EnglishPracticeMode
  onBack: () => void
  onPickMode?: (mode: EnglishPracticeMode) => void
  onHelp: () => void
}

/** One quiet line: back · title · position · practice mode · help. */
export function ShadowHeader({
  title,
  eyebrow,
  position,
  total,
  done,
  practiceMode,
  onBack,
  onPickMode,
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
        {onPickMode ? <PracticeModeTabs mode={practiceMode} onPick={onPickMode} /> : null}
        <button type="button" className="sh-icon" onClick={onHelp} aria-label="按键与设置（?）" title="按键与设置 · ?">
          <CircleHelp className="size-4" />
        </button>
      </div>
    </header>
  )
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
