import { useEffect, useState } from 'react'
import { detectClientSource } from '@/shared/lib/clientSource'

/**
 * Activates the TikTok-style vertical swipe quiz deck exclusively on mobile / narrow PWA clients.
 * Desktop Electron, desktop browsers, and wide-screen desktop installed PWAs keep the classic
 * two-column dialog/page layout.
 */
export function shouldUseMobilePwaQuizDeck(): boolean {
  if (detectClientSource() !== 'pwa') return false
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false

  const isMobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPod|IEMobile|Mobile/i.test(navigator.userAgent || '')
  const narrowViewport = window.matchMedia('(max-width: 900px)').matches
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches
  const wideFineDesktop = window.matchMedia('(min-width: 1024px)').matches && !coarsePointer

  return isMobileUa || narrowViewport || (coarsePointer && !wideFineDesktop)
}

export function useIsPwaQuizFlow(): boolean {
  const [isPwa, setIsPwa] = useState(() => shouldUseMobilePwaQuizDeck())

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const queries = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(max-width: 900px)'),
      window.matchMedia('(min-width: 1024px)'),
      window.matchMedia('(pointer: coarse)'),
    ]
    const sync = () => setIsPwa(shouldUseMobilePwaQuizDeck())
    sync()
    for (const mq of queries) {
      mq.addEventListener?.('change', sync)
    }
    return () => {
      for (const mq of queries) {
        mq.removeEventListener?.('change', sync)
      }
    }
  }, [])

  return isPwa
}
