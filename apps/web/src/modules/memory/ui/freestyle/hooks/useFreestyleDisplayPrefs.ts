import { useCallback, useEffect, useState } from 'react'
import {
  FREESTYLE_DISPLAY_SETTINGS_UPDATED_EVENT,
  readFreestyleDisplaySettings,
  sanitizeFreestyleDisplaySettings,
  saveFreestyleDisplaySettings,
  type FreestyleDisplaySettings,
  type FreestyleFlipMode,
} from '@/modules/memory/public'
import { onAppEvent } from '@/shared/events/appEvents'

/** Same width the map canvas uses to pick its phone camera. */
const NARROW_VIEWPORT_QUERY = '(max-width: 767px)'

function readNarrowViewport() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(NARROW_VIEWPORT_QUERY).matches
}

export function useFreestyleDisplayPrefs() {
  const [settings, setSettings] = useState<FreestyleDisplaySettings>(() => readFreestyleDisplaySettings())
  const [narrowViewport, setNarrowViewport] = useState(readNarrowViewport)

  useEffect(() => {
    return onAppEvent(FREESTYLE_DISPLAY_SETTINGS_UPDATED_EVENT, (detail) => {
      setSettings(sanitizeFreestyleDisplaySettings(detail))
    })
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(NARROW_VIEWPORT_QUERY)
    const sync = () => setNarrowViewport(query.matches)
    sync()
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', sync)
      return () => query.removeEventListener('change', sync)
    }
    query.addListener(sync)
    return () => query.removeListener(sync)
  }, [])

  const flipMode = settings.flip_mode
  const mindmapZoom = narrowViewport ? settings.mindmap_zoom_phone ?? undefined : settings.mindmap_zoom

  const updateFlipMode = useCallback((next: FreestyleFlipMode) => {
    setSettings((current) => ({ ...current, flip_mode: next }))
    saveFreestyleDisplaySettings({ flip_mode: next })
  }, [])

  const updateMindmapZoom = useCallback((next: number) => {
    const saved = narrowViewport
      ? saveFreestyleDisplaySettings({ mindmap_zoom_phone: next })
      : saveFreestyleDisplaySettings({ mindmap_zoom: next })
    setSettings(saved)
  }, [narrowViewport])

  const updateAutoAdvance = useCallback((next: boolean) => {
    setSettings((current) => ({ ...current, auto_advance: next }))
    saveFreestyleDisplaySettings({ auto_advance: next })
  }, [])

  return {
    flipMode,
    mindmapZoom,
    updateFlipMode,
    updateMindmapZoom,
    autoAdvance: settings.auto_advance,
    updateAutoAdvance,
  }
}
