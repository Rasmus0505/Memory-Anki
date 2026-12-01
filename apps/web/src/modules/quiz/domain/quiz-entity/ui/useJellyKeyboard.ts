import { useEffect, useRef, type RefObject } from 'react'

/**
 * 连线 / 排序 / 归类题的窗口级键盘：只在题目未作答时挂载。
 * 处理函数返回 true 表示按键已被消费（阻止冒泡，避免被其他快捷键再处理）。
 * 修饰键组合、输入框里打字、以及焦点在按钮上的 Enter（浏览器会自己点击）都不处理。
 */
export function useJellyKeyboard(
  enabled: boolean,
  rootRef: RefObject<HTMLElement | null>,
  onKey: (event: KeyboardEvent, root: HTMLElement) => boolean,
) {
  const handlerRef = useRef(onKey)
  handlerRef.current = onKey

  useEffect(() => {
    if (!enabled) return undefined
    const listener = (event: KeyboardEvent) => {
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
  }, [enabled, rootRef])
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
