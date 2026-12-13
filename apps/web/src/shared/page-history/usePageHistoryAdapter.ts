import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { Location } from 'react-router-dom'
import { useRouteResidency } from '@/shared/routing/RouteResidency'
import { resolveHistoryKey, resolveHistorySection } from '@/shared/routing/routeManifest'
import { createPageHistorySnapshot, readPageHistorySnapshot, savePageHistorySnapshot } from './pageHistoryStore'
import { getPageHistoryWorkspaceId } from './pageHistoryWorkspace'
import { readResidentScroll } from '@/shared/navigation/residentScroll'

/**
 * 重开后恢复滚动：页面内容往往是异步加载的，第一帧高度不够，滚动会被夹到顶部。
 * 这里在 2 秒内逐帧重试，直到滚到位；用户自己一动滚轮/手指就立刻停手。
 */
function restoreWindowScroll(targetWindow: number) {
  const startedAt = performance.now()
  let cancelled = false
  const cancel = () => { cancelled = true }
  const userEvents = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
  for (const type of userEvents) window.addEventListener(type, cancel, { once: true, passive: true })
  const stop = () => { for (const type of userEvents) window.removeEventListener(type, cancel) }
  const step = () => {
    if (cancelled) { stop(); return }
    if (!navigator.userAgent.includes('jsdom')) window.scrollTo({ top: targetWindow, behavior: 'auto' })
    const reached = navigator.userAgent.includes('jsdom') || Math.abs(window.scrollY - targetWindow) < 2
    if (reached || performance.now() - startedAt > 2000) { stop(); return }
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

export function usePageHistoryAdapter(location: Location) {
  const { isActive } = useRouteResidency()
  const restored = useRef(false)
  const activeWindowScrollRef = useRef(0)
  const pageKey = resolveHistoryKey(location.pathname)
  const sectionKey = resolveHistorySection(location.pathname)
  const fullPath = `${location.pathname}${location.search}${location.hash}`

  const save = useCallback(() => {
    savePageHistorySnapshot(createPageHistorySnapshot({
      pageKey,
      sectionKey,
      fullPath,
      locationKey: location.key,
      workspaceId: getPageHistoryWorkspaceId(),
      scrollPositions: { window: readResidentScroll(location.pathname) ?? activeWindowScrollRef.current },
      uiState: {},
      entityRevisions: {},
      completionState: null,
    }))
  }, [fullPath, location.key, location.pathname, pageKey, sectionKey])

  useLayoutEffect(() => {
    if (!isActive || restored.current) return
    // 已经挂着的常驻页面再次出现时，页面本身原样还在，整窗滚动由 AppRouter 还原；
    // 只有第一次挂载（重开、被放掉后重新打开）才需要从快照恢复。
    restored.current = true
    const snapshot = readPageHistorySnapshot(location.key, pageKey)
    if (!snapshot) return
    activeWindowScrollRef.current = snapshot.scrollPositions.window ?? 0
    restoreWindowScroll(activeWindowScrollRef.current)
  }, [isActive, location.key, pageKey])

  useEffect(() => {
    if (!isActive) {
      save()
      return
    }
    activeWindowScrollRef.current = window.scrollY
    const handleScroll = () => { activeWindowScrollRef.current = window.scrollY }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') save()
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      save()
    }
  }, [isActive, save])
}
