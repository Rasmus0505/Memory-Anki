import { useCallback, useEffect, useState } from 'react'

/** Fullscreen via the browser Fullscreen API (browser app window and PWA). */
export function useFreestyleFullscreen() {
  const [freestyleFullscreen, setFreestyleFullscreen] = useState(false)

  useEffect(() => {
    if (!freestyleFullscreen) return
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setFreestyleFullscreen(false)
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [freestyleFullscreen])

  useEffect(() => {
    if (freestyleFullscreen) {
      if (document.fullscreenElement) return
      if (typeof document.documentElement.requestFullscreen === 'function') {
        void document.documentElement.requestFullscreen().catch(() => undefined)
      }
      return
    }
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => undefined)
    }
  }, [freestyleFullscreen])

  useEffect(() => {
    const handleDocumentFullscreenChange = () => {
      setFreestyleFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', handleDocumentFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleDocumentFullscreenChange)
  }, [])

  const toggleFreestyleFullscreen = useCallback((next?: boolean) => {
    setFreestyleFullscreen((current) => next ?? !current)
  }, [])

  return { freestyleFullscreen, toggleFreestyleFullscreen }
}
