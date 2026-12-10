import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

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

export { PopMenu, type PopMenuItem } from '@/modules/quiz-flow/public'
