import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { cn } from '@/shared/lib/utils'

export interface InlineRenameInputProps {
  defaultValue: string
  /** Called once, with the trimmed value. Empty or unchanged values are dropped. */
  onCommit: (value: string) => void
  onCancel: () => void
  /** Placeholder for accessibility only; the input always starts filled. */
  ariaLabel?: string
  className?: string
}

export function InlineRenameInput({ defaultValue, onCommit, onCancel, ariaLabel = '重命名', className }: InlineRenameInputProps) {
  const [value, setValue] = useState(defaultValue)
  const inputRef = useRef<HTMLInputElement>(null)
  const settledRef = useRef(false)
  const blurTimerRef = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    const focus = () => {
      if (cancelled) return
      const input = inputRef.current
      if (!input || document.activeElement === input) return
      input.focus()
      input.select()
    }
    focus()
    const timers = [50, 150, 300].map((delay) => window.setTimeout(focus, delay))
    return () => {
      cancelled = true
      for (const timer of timers) window.clearTimeout(timer)
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current)
    }
  }, [])

  const settle = (action: 'commit' | 'cancel') => {
    if (settledRef.current) return
    settledRef.current = true
    const next = value.trim()
    if (action === 'cancel' || !next || next === defaultValue.trim()) {
      onCancel()
      return
    }
    onCommit(next)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      settle('commit')
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      settle('cancel')
    }
  }

  return (
    <input
      ref={inputRef}
      value={value}
      aria-label={ariaLabel}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        // Closing the menu can blur the input for a tick before focus is
        // reclaimed; only a blur that *stays* away commits the rename.
        if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current)
        blurTimerRef.current = window.setTimeout(() => {
          if (document.activeElement !== inputRef.current) settle('commit')
        }, 180)
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        'min-w-0 flex-1 rounded-[5px] border border-primary/60 bg-background px-1.5 py-0.5 text-inherit outline-none',
        'ring-2 ring-primary/25',
        className,
      )}
    />
  )
}
