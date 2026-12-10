import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@/shared/lib/utils'

export interface PopMenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
  icon?: ReactNode
  hint?: string
}

/** 「⋯」菜单：弹出有动效，点外面或按 Esc 关闭；电脑与手机共用。 */
export function PopMenu({ items, buttonClassName, iconClassName = 'size-4', roomy = false, label = '更多操作', top = 'top-11' }: {
  items: PopMenuItem[]
  buttonClassName: string
  iconClassName?: string
  roomy?: boolean
  label?: string
  /** Distance of the menu below its button (Tailwind top-*). */
  top?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen((value) => !value)} className={cn(buttonClassName, open && 'bg-qf-glass-hover text-qf-ink')}>
        <MoreHorizontal className={iconClassName} />
      </button>
      {open ? (
        <div role="menu" className={cn('qf-m-pop absolute right-0 z-50', top, 'min-w-[196px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-1.5 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]')}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-xl px-3 text-left transition-colors disabled:opacity-40',
                roomy ? 'py-2.5 text-sm' : 'py-2 text-[13px]',
                item.danger ? 'text-qf-bad hover:bg-qf-bad/10' : 'text-qf-ink-soft hover:bg-qf-glass-hover hover:text-qf-ink',
              )}
            >
              {item.icon ? <span className="flex size-4 shrink-0 items-center justify-center text-qf-muted">{item.icon}</span> : null}
              <span className="flex-1">{item.label}</span>
              {item.hint ? <kbd className="qf-kbd">{item.hint}</kbd> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
