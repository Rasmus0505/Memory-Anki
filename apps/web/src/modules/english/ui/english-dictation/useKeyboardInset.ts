import { useEffect, type RefObject } from 'react'

/**
 * iOS 的 PWA 里软键盘不会缩小页面，只会缩小 visualViewport。
 * 这里把被键盘盖住的高度写成 --ed-kb，并打上 data-kb，让布局把内容整体顶到键盘上方。
 */
export function useKeyboardInset(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const viewport = window.visualViewport
    const el = ref.current
    if (!active || !viewport || !el) return
    const update = () => {
      const covered = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
      const open = covered > 120
      el.style.setProperty('--ed-kb', open ? `${covered}px` : '0px')
      el.dataset.kb = open ? 'open' : 'closed'
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [ref, active])
}
