import { useEffect } from 'react'

let openCount = 0

/**
 * 手机上弹层打开时锁住下面的界面（样式见 foundation.css 的 data-phone-overlay）。
 * iOS 会把手指滑动交给弹层下面带 transform / will-change 的滚动层，
 * 表现为"侧栏滑不动、滑的是后面的题卡"，所以要把下层的滑动整个停掉。
 */
export function usePhoneOverlayLock(active: boolean) {
  useEffect(() => {
    if (!active) return
    openCount += 1
    document.documentElement.setAttribute('data-phone-overlay', '')
    return () => {
      openCount -= 1
      if (openCount === 0) document.documentElement.removeAttribute('data-phone-overlay')
    }
  }, [active])
}
