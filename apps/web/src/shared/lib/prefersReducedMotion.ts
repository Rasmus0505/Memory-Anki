import { useEffect, useState } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

/** 当前是否要求减少动态效果。非浏览器环境下保守返回 false。 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(QUERY).matches
}

type Listener = () => void

const listeners = new Set<Listener>()
let mediaQuery: MediaQueryList | null = null
let notify: (() => void) | null = null

function ensureAttached() {
  if (mediaQuery) return
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  const query = window.matchMedia(QUERY)
  notify = () => listeners.forEach((listener) => listener())
  // Safari < 14 only has the deprecated addListener.
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', notify)
  } else {
    query.addListener(notify)
  }
  mediaQuery = query
}

function detachIfUnused() {
  if (!mediaQuery || listeners.size > 0) return
  if (notify) {
    if (typeof mediaQuery.removeEventListener === 'function') {
      mediaQuery.removeEventListener('change', notify)
    } else {
      mediaQuery.removeListener(notify)
    }
  }
  mediaQuery = null
  notify = null
}

/** 订阅偏好变化。仅供 usePrefersReducedMotion 使用。 */
export function subscribeReducedMotion(listener: Listener): () => void {
  ensureAttached()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    detachIfUnused()
  }
}

/** 响应系统「减少动态效果」开关的 React 版本。 */
export function usePrefersReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion)

  useEffect(() => {
    const sync = () => setReducedMotion(prefersReducedMotion())
    // Re-sync on mount: the value may have changed between render and effect.
    sync()
    return subscribeReducedMotion(sync)
  }, [])

  return reducedMotion
}
