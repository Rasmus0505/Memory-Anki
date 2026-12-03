import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@/shared/lib/utils'

/**
 * 阶段切换滑块：量出当前按钮的位置和宽度，把一块底色平滑地移过去。
 * 用法：容器 position:relative，按钮挂 register(key)，渲染 <span style={style} className="qf-m-slider …" />。
 */
export function useStageSlider<K extends string>(active: K) {
  const nodes = useRef(new Map<K, HTMLElement>())
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const measure = useCallback(() => {
    const node = nodes.current.get(active)
    if (!node) return
    setBox((prev) => {
      const next = { x: node.offsetLeft, y: node.offsetTop, w: node.offsetWidth, h: node.offsetHeight }
      return prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next
    })
  }, [active])
  useLayoutEffect(measure)
  useEffect(() => {
    const node = nodes.current.get(active)?.parentElement
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [active, measure])
  const register = useCallback((key: K) => (node: HTMLElement | null) => {
    if (node) nodes.current.set(key, node)
    else nodes.current.delete(key)
  }, [])
  const style = box
    ? { transform: `translate3d(${box.x}px, ${box.y}px, 0)`, width: box.w, height: box.h, opacity: 1 }
    : { opacity: 0 }
  return { register, style }
}

export interface PopMenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
  icon?: ReactNode
  hint?: string
}

/** 「⋯」菜单：弹出有动效，点外面或按 Esc 关闭；电脑与手机共用。 */
export function PopMenu({ items, buttonClassName, iconClassName = 'size-4', roomy = false }: {
  items: PopMenuItem[]
  buttonClassName: string
  iconClassName?: string
  roomy?: boolean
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
      <button type="button" aria-label="更多操作" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={cn(buttonClassName, open && 'bg-qf-glass-hover text-qf-ink')}>
        <MoreHorizontal className={iconClassName} />
      </button>
      {open ? (
        <div role="menu" className="qf-m-pop absolute right-0 top-11 z-50 min-w-[196px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-1.5 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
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
              {item.hint ? <span className="text-[11px] text-qf-faint">{item.hint}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
