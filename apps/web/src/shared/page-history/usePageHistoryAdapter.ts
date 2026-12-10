import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { Location } from 'react-router-dom'
import { toast } from 'sonner'
import { useRouteResidency } from '@/shared/routing/RouteResidency'
import { resolvePageHistoryKey, resolvePageHistorySection } from './pageHistoryRoute'
import { createPageHistorySnapshot, readPageHistorySnapshot, savePageHistorySnapshot } from './pageHistoryStore'
import type { PageHistoryCapture, PageHistorySnapshot } from './pageHistoryTypes'
import { getPageHistoryWorkspaceId } from './pageHistoryWorkspace'
import { readResidentScroll } from '@/shared/navigation/residentScroll'

export interface PageHistoryAdapterOptions {
  location: Location
  ready?: boolean
  capture?: () => PageHistoryCapture
  restore?: (snapshot: PageHistorySnapshot) => void
  validate?: (snapshot: PageHistorySnapshot) => boolean
}

function routeRoot(pathname: string) {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-page-history-route]'))
    .find((element) => element.dataset.pageHistoryRoute === pathname) ?? null
}

function captureMarkedScrollPositions(pathname: string, windowScrollY: number) {
  const positions: Record<string, number> = { window: windowScrollY }
  routeRoot(pathname)?.querySelectorAll<HTMLElement>('[data-page-history-scroll-key]').forEach((element) => {
    const key = element.dataset.pageHistoryScrollKey
    if (key) positions[key] = element.scrollTop
  })
  return positions
}

/**
 * 重开后恢复滚动：页面内容往往是异步加载的，第一帧高度不够，滚动会被夹到顶部。
 * 这里在 2 秒内逐帧重试，直到滚到位；用户自己一动滚轮/手指就立刻停手。
 */
function restoreMarkedScrollPositions(pathname: string, positions: Record<string, number>) {
  const targetWindow = positions.window ?? 0
  const startedAt = performance.now()
  let cancelled = false
  const cancel = () => { cancelled = true }
  const userEvents = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
  for (const type of userEvents) window.addEventListener(type, cancel, { once: true, passive: true })
  const stop = () => { for (const type of userEvents) window.removeEventListener(type, cancel) }
  const step = () => {
    if (cancelled) { stop(); return }
    if (!navigator.userAgent.includes('jsdom')) window.scrollTo({ top: targetWindow, behavior: 'auto' })
    routeRoot(pathname)?.querySelectorAll<HTMLElement>('[data-page-history-scroll-key]').forEach((element) => {
      const key = element.dataset.pageHistoryScrollKey
      if (key && Number.isFinite(positions[key])) element.scrollTop = positions[key]
    })
    const reached = navigator.userAgent.includes('jsdom') || Math.abs(window.scrollY - targetWindow) < 2
    if (reached || performance.now() - startedAt > 2000) { stop(); return }
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

export function usePageHistoryAdapter({ location, ready = true, capture, restore, validate }: PageHistoryAdapterOptions) {
  const { isActive } = useRouteResidency()
  const restoredKeyRef = useRef<string | null>(null)
  const activeWindowScrollRef = useRef(0)
  const captureRef = useRef(capture)
  const restoreRef = useRef(restore)
  const validateRef = useRef(validate)
  captureRef.current = capture
  restoreRef.current = restore
  validateRef.current = validate

  const pageKey = resolvePageHistoryKey(location.pathname)
  const sectionKey = resolvePageHistorySection(location.pathname)
  const fullPath = `${location.pathname}${location.search}${location.hash}`

  const save = useCallback(() => {
    const captured = captureRef.current?.() ?? {}
    savePageHistorySnapshot(createPageHistorySnapshot({
      pageKey,
      sectionKey,
      fullPath,
      locationKey: location.key,
      workspaceId: getPageHistoryWorkspaceId(),
      scrollPositions: {
        ...captureMarkedScrollPositions(location.pathname, readResidentScroll(location.pathname) ?? activeWindowScrollRef.current),
        ...captured.scrollPositions,
      },
      uiState: captured.uiState ?? {},
      entityRevisions: captured.entityRevisions ?? {},
      completionState: captured.completionState ?? null,
    }))
  }, [fullPath, location.key, location.pathname, pageKey, sectionKey])

  useLayoutEffect(() => {
    if (!isActive || !ready || restoredKeyRef.current === location.key) return
    // 已经挂着的常驻页面再次出现时，页面本身原样还在，整窗滚动由 AppRouter 还原；
    // 只有第一次挂载（重开、被放掉后重新打开）才需要从快照恢复。
    const firstActivation = restoredKeyRef.current === null
    restoredKeyRef.current = location.key
    if (!firstActivation) return
    const snapshot = readPageHistorySnapshot(location.key, pageKey)
    if (!snapshot) return
    if (validateRef.current && !validateRef.current(snapshot)) {
      toast.info('部分历史状态未能恢复，已回到当前页面的有效位置。')
      return
    }
    restoreRef.current?.(snapshot)
    activeWindowScrollRef.current = snapshot.scrollPositions.window ?? 0
    restoreMarkedScrollPositions(location.pathname, snapshot.scrollPositions)
  }, [isActive, location.key, location.pathname, pageKey, ready])

  useEffect(() => {
    if (!isActive) {
      save()
      return
    }
    activeWindowScrollRef.current = window.scrollY
    const handleScroll = () => { activeWindowScrollRef.current = window.scrollY }
    const handlePageHide = () => save()
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') save()
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      save()
    }
  }, [isActive, save])

  return { save, pageKey }
}
