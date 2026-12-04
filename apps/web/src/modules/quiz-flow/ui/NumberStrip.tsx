import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/shared/lib/utils'

const CELL = 34
const OVERSCAN = 12

export type StripTone = 'open' | 'ok' | 'bad'

/**
 * 连续题号条：一条可横向滚动的细带，当前题自动滚到中间；只渲染看得见的题号，
 * 3000 题也不卡。滚轮横向滚动。没有分页按钮。
 */
export const NumberStrip = memo(function NumberStrip({
  count,
  current,
  toneOf,
  markedOf,
  onJump,
}: {
  count: number
  current: number
  toneOf: (index: number) => StripTone
  markedOf: (index: number) => boolean
  onJump: (index: number) => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [scroll, setScroll] = useState(0)
  const [width, setWidth] = useState(800)

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))
    observer.observe(node)
    setWidth(node.clientWidth)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const node = ref.current
    if (!node || typeof node.scrollTo !== 'function') return
    const target = current * CELL - node.clientWidth / 2 + CELL / 2
    node.scrollTo({ left: Math.max(0, target), behavior: Math.abs(node.scrollLeft - target) > width * 2 ? 'auto' : 'smooth' })
  }, [current, width])

  const onWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY
  }, [])

  const first = Math.max(0, Math.floor(scroll / CELL) - OVERSCAN)
  const last = Math.min(count, Math.ceil((scroll + width) / CELL) + OVERSCAN)
  const cells = []
  for (let index = first; index < last; index += 1) {
    const tone = toneOf(index)
    cells.push(
      <button
        key={index === current ? `${index}-${tone}` : index}
        type="button"
        aria-label={`第 ${index + 1} 题${tone === 'ok' ? '（已答·对）' : tone === 'bad' ? '（已答·错）' : ''}`}
        aria-current={index === current ? 'true' : undefined}
        onClick={() => onJump(index)}
        className={cn(
          'absolute top-1 flex h-7 w-[30px] items-center justify-center rounded-md text-[11px] font-semibold tabular-nums transition-[transform,background-color] duration-150',
          'hover:-translate-y-px',
          tone === 'ok' && 'bg-qf-ok/30 text-qf-ok-ink',
          tone === 'bad' && 'bg-qf-bad/35 text-qf-bad-ink',
          tone === 'open' && 'bg-qf-glass text-qf-muted hover:bg-qf-glass-hover',
          markedOf(index) && 'ring-1 ring-qf-rose',
          // 当前题：没做时琥珀色实底；做完后换成对 / 错的实底、外面套一圈琥珀，不再把对错盖住。
          index === current && 'scale-110 shadow-[0_4px_14px_var(--color-qf-shadow)]',
          index === current && tone === 'open' && 'bg-qf-amber text-qf-ink-on-accent',
          index === current && tone === 'ok' && 'bg-qf-ok text-qf-ink-on-accent ring-2 ring-qf-amber',
          index === current && tone === 'bad' && 'bg-qf-bad text-qf-ink-on-accent ring-2 ring-qf-amber',
          // 当前题刚答完：这一格盖个章（只在当前格上播，不会在滚动时乱跳）。
          index === current && tone !== 'open' && 'qf-m-stamp',
        )}
        style={{ left: index * CELL + 2 }}
      >
        {index + 1}
      </button>,
    )
  }
  return (
    <div
      ref={ref}
      data-testid="quiz-flow-number-strip"
      className="relative h-9 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      onScroll={(event) => setScroll(event.currentTarget.scrollLeft)}
      onWheel={onWheel}
    >
      <div className="relative h-full" style={{ width: count * CELL }}>
        {cells}
      </div>
    </div>
  )
})
