import { useEffect, useState } from 'react'
import { detectClientSource } from '@/shared/lib/clientSource'

/**
 * Activates the TikTok-style vertical swipe quiz deck exclusively on PWA / mobile clients.
 * Desktop Electron and desktop browsers keep the classic dialog/page layout unchanged.
 */
export function useIsPwaQuizFlow(): boolean {
  const [isPwa, setIsPwa] = useState(() => detectClientSource() === 'pwa')

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const queries = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(max-width: 767px)'),
      window.matchMedia('(pointer: coarse)'),
    ]
    const sync = () => setIsPwa(detectClientSource() === 'pwa')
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
