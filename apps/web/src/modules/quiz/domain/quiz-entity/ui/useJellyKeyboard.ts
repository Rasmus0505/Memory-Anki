import { useEffect, useRef, type RefObject } from 'react'
import { useRouteActiveRef } from '@/shared/routing/RouteResidency'

export function useJellyKeyboard(
  enabled: boolean,
  rootRef: RefObject<HTMLElement | null>,
  onKey: (event: KeyboardEvent, root: HTMLElement) => boolean,
) {
  const handlerRef = useRef(onKey)
  handlerRef.current = onKey

  const routeActiveRef = useRouteActiveRef()
  useEffect(() => {
    if (!enabled) return undefined
    const listener = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return // 页面在后台常驻时不响应键盘
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return
      if (event.key === 'Enter' && target instanceof HTMLElement && target.closest('button, [role="button"], a')) return
      const root = rootRef.current
      if (!root) return
      if (handlerRef.current(event, root)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [routeActiveRef, enabled, rootRef])
}

/** 按下 Enter 时点击本题的提交按钮（未禁用时）。 */
export function clickJellySubmit(root: HTMLElement) {
  const submit = root.querySelector<HTMLButtonElement>('[data-jelly-submit="true"]')
  if (!submit || submit.disabled) return false
  submit.click()
  return true
}

/** 数字 1–9 对应的下标（1 → 0），不是数字键则 null。 */
export function digitIndex(key: string) {
  return /^[1-9]$/.test(key) ? Number(key) - 1 : null
}

/** 字母 a–z 对应的下标（a → 0），不是字母则 null。 */
export function letterIndex(key: string) {
  return /^[a-z]$/i.test(key) ? key.toLowerCase().charCodeAt(0) - 97 : null
}
