import { useEffect } from 'react'

let openCount = 0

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
