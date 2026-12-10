import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, type Location } from 'react-router-dom'
import { RouteResidencyProvider } from '@/shared/routing/RouteResidency'
import { AppRoutes } from '@/app/router/appRoutes'
import { usePageHistoryAdapter } from '@/shared/page-history/usePageHistoryAdapter'
import { resolveRouteRedirect } from '@/shared/routing/routeRedirects'
import { listUnfinishedPathnames, readUnfinishedWork, useUnfinishedWorkVersion } from '@/shared/navigation/unfinishedWork'
import { toast } from '@/shared/feedback/toast'
import { forgetResidentScroll, readResidentScroll, rememberResidentScroll } from '@/shared/navigation/residentScroll'

/** 普通页面最多同时常驻几个（超出的按最久没用的先放掉）。 */
const MAX_RESIDENT_ROUTE_COUNT = 6
/** 「做到一半」的页面额外保活的上限，防止无限占内存。 */
const MAX_UNFINISHED_PINNED = 4

/** 两个主学习流永远常驻：切走再切回来必须原样。 */
const ALWAYS_RESIDENT_ROUTE_PATTERNS: readonly RegExp[] = [/^\/freestyle$/, /^\/freestyle\/quiz$/]

export function isAlwaysResidentRoute(pathname: string) {
  return ALWAYS_RESIDENT_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname))
}

interface ResidentRoute {
  location: Location
  becameActiveAt: number
  lastActiveOrder: number
}

export function withActiveResidentRoute(
  routes: Record<string, ResidentRoute>,
  location: Location,
  nextActiveOrder: number,
  now = Date.now(),
) {
  const existing = routes[location.pathname]
  if (existing?.location === location) return routes
  // Spread keeps the identity of every other entry, so only the route that
  // actually changed re-renders its subtree.
  return {
    ...routes,
    [location.pathname]: {
      location,
      becameActiveAt: existing?.becameActiveAt ?? now,
      lastActiveOrder: existing?.lastActiveOrder ?? nextActiveOrder,
    },
  }
}

function ResidentRouteHistory({ location }: { location: Location }) {
  usePageHistoryAdapter({ location })
  return <AppRoutes location={location} />
}

export function pruneResidentRoutes(
  routes: Record<string, ResidentRoute>,
  activePathname: string,
  unfinished: ReadonlySet<string> = new Set(),
) {
  const entries = Object.entries(routes)
  // 常驻页面和「做到一半」的页面不占普通名额，也不会被挤掉。
  const pinnedUnfinished = new Set(
    entries
      .filter(([pathname]) => unfinished.has(pathname) && !isAlwaysResidentRoute(pathname))
      .sort(([, left], [, right]) => right.lastActiveOrder - left.lastActiveOrder)
      .slice(0, MAX_UNFINISHED_PINNED)
      .map(([pathname]) => pathname),
  )
  const isPinned = (pathname: string) => isAlwaysResidentRoute(pathname) || pinnedUnfinished.has(pathname)
  const evictable = entries.filter(([pathname]) => !isPinned(pathname))
  if (evictable.length <= MAX_RESIDENT_ROUTE_COUNT) return routes
  const retained = new Set(
    evictable.filter(([pathname]) => pathname !== activePathname)
      .sort(([, left], [, right]) => right.lastActiveOrder - left.lastActiveOrder)
      .slice(0, MAX_RESIDENT_ROUTE_COUNT - 1)
      .map(([pathname]) => pathname),
  )
  retained.add(activePathname)
  const next: Record<string, ResidentRoute> = {}
  let changed = false
  for (const [pathname, route] of entries) {
    if (!retained.has(pathname) && !isPinned(pathname)) {
      changed = true
      continue
    }
    next[pathname] = route
  }
  return changed ? next : routes
}

/**
 * 别名路径（/english、/、旧书签、未知地址）在渲染前就换成真实地址，
 * 永远不进常驻表。换地址的那一帧，继续显示目标页（已常驻时）或上一页，
 * 所以不会闪白、也不会停在空白页。
 */
function useRedirectAliases(location: Location) {
  const navigate = useNavigate()
  const target = resolveRouteRedirect(location.pathname)
  // 必须是 useEffect：路由器自己在 layout 阶段才开始监听地址变化，
  // 首次渲染时在 layout 阶段跳转会被它漏掉（停在别名上）。这一帧照样显示目标页或上一页。
  useEffect(() => {
    if (!target) return
    const keepsQuery = !/[?#]/.test(target)
    navigate(keepsQuery ? `${target}${location.search}${location.hash}` : target, { replace: true, state: location.state })
  }, [location, navigate, target])
  return target
}

/**
 * 每个常驻页面记住自己的整窗滚动位置：切走时存，切回时还原；
 * 第一次打开的页面从顶部开始（不再继承上一页的滚动位置）。
 */
function useResidentScrollMemory(shownPathname: string, residentPathnames: readonly string[]) {
  const shownRef = useRef(shownPathname)

  useEffect(() => {
    const onScroll = () => { rememberResidentScroll(shownRef.current, window.scrollY) }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // 被放掉的页面下次是重新打开，它的位置交给页面历史快照恢复。
  const previousResidentRef = useRef<readonly string[]>(residentPathnames)
  useEffect(() => {
    const alive = new Set(residentPathnames)
    for (const pathname of previousResidentRef.current) if (!alive.has(pathname)) forgetResidentScroll(pathname)
    previousResidentRef.current = residentPathnames
  }, [residentPathnames])

  useLayoutEffect(() => {
    const previous = shownRef.current
    if (previous === shownPathname) return
    shownRef.current = shownPathname
    if (navigator.userAgent.includes('jsdom')) return
    const saved = readResidentScroll(shownPathname) ?? 0
    window.scrollTo({ top: saved, behavior: 'auto' })
    // 新页面内容可能晚一帧才撑开高度，滚动会被夹住，再补一次。
    if (saved) requestAnimationFrame(() => { if (shownRef.current === shownPathname) window.scrollTo({ top: saved, behavior: 'auto' }) })
  }, [shownPathname])
}

/** 页面切到后台时停掉它的视频、音频和朗读，不然人走了声音还在放。 */
function usePauseBackgroundMedia(shownPathname: string) {
  const previousRef = useRef(shownPathname)
  useLayoutEffect(() => {
    const previous = previousRef.current
    previousRef.current = shownPathname
    if (previous === shownPathname) return
    for (const slot of Array.from(document.querySelectorAll<HTMLElement>('[data-page-history-route]'))) {
      if (slot.dataset.pageHistoryRoute === shownPathname) continue
      slot.querySelectorAll<HTMLMediaElement>('video, audio').forEach((media) => { if (!media.paused) media.pause() })
    }
    try { window.speechSynthesis?.cancel() } catch { /* not supported */ }
  }, [shownPathname])
}

/** 离开一个「做到一半」的页面时，轻提示进度已保存，并给「回去继续」。 */
function useLeaveReminder(shownPathname: string, fullPathByPathname: Record<string, string>) {
  const navigate = useNavigate()
  const previousRef = useRef(shownPathname)
  const fullPathsRef = useRef(fullPathByPathname)
  fullPathsRef.current = fullPathByPathname

  useEffect(() => {
    const previous = previousRef.current
    previousRef.current = shownPathname
    if (previous === shownPathname) return
    const work = readUnfinishedWork(previous)
    if (!work) return
    const returnTo = fullPathsRef.current[previous] ?? previous
    toast.message(`${work.label}：进度已保存`, {
      id: 'unfinished-work-left',
      description: '随时回来，从刚才的位置接着做。',
      duration: 5_000,
      action: { label: '回去继续', onClick: () => navigate(returnTo) },
    })
  }, [navigate, shownPathname])
}

export function AppRouter() {
  const location = useLocation()
  const redirectTarget = useRedirectAliases(location)
  const activationOrderRef = useRef(0)
  const lastShownRef = useRef(location.pathname)
  const unfinishedVersion = useUnfinishedWorkVersion()
  const [residentRoutes, setResidentRoutes] = useState<Record<string, ResidentRoute>>(() => (
    redirectTarget ? {} : { [location.pathname]: { location, becameActiveAt: Date.now(), lastActiveOrder: 0 } }
  ))

  // 正在跳别名时：目标页已常驻就直接显示它，否则继续显示上一页。
  const activePathname = redirectTarget
    ? (residentRoutes[redirectTarget.split(/[?#]/, 1)[0]] ? redirectTarget.split(/[?#]/, 1)[0] : lastShownRef.current)
    : location.pathname

  const lastActivatedRef = useRef<string | null>(redirectTarget ? null : location.pathname)
  useEffect(() => {
    if (redirectTarget) return
    const pathname = location.pathname
    const pathnameChanged = lastActivatedRef.current !== pathname
    lastActivatedRef.current = pathname
    const order = pathnameChanged ? ++activationOrderRef.current : null
    const now = Date.now()
    setResidentRoutes((current) => {
      const existing = current[pathname]
      const activeRoute = {
        location,
        becameActiveAt: pathnameChanged || !existing ? now : existing.becameActiveAt,
        lastActiveOrder: order ?? existing?.lastActiveOrder ?? activationOrderRef.current,
      }
      const next = pruneResidentRoutes({ ...current, [pathname]: activeRoute }, pathname, new Set(listUnfinishedPathnames()))
      if (
        existing?.location === location && existing.becameActiveAt === activeRoute.becameActiveAt &&
        existing.lastActiveOrder === activeRoute.lastActiveOrder &&
        Object.keys(next).length === Object.keys(current).length
      ) { return current }
      return next
    })
  }, [location, redirectTarget])

  // 「做到一半」解除后，之前多保活的页面可以按普通规则让位。
  useEffect(() => {
    setResidentRoutes((current) => pruneResidentRoutes(current, lastShownRef.current, new Set(listUnfinishedPathnames())))
  }, [unfinishedVersion])

  const routesForRender = useMemo(
    () => (redirectTarget ? residentRoutes : withActiveResidentRoute(residentRoutes, location, activationOrderRef.current + 1)),
    [location, redirectTarget, residentRoutes],
  )
  const entries = useMemo(() => Object.entries(routesForRender), [routesForRender])
  const residentPathnames = useMemo(() => entries.map(([pathname]) => pathname), [entries])
  const fullPathByPathname = useMemo(
    () => Object.fromEntries(entries.map(([pathname, route]) => [pathname, `${route.location.pathname}${route.location.search}${route.location.hash}`])),
    [entries],
  )

  useLayoutEffect(() => { lastShownRef.current = activePathname }, [activePathname])
  useResidentScrollMemory(activePathname, residentPathnames)
  useLeaveReminder(activePathname, fullPathByPathname)
  usePauseBackgroundMedia(activePathname)

  return (
    <>
      {entries.map(([pathname, residentRoute]) => (
        <ResidentRouteSlot
          key={pathname}
          pathname={pathname}
          residentRoute={residentRoute}
          isActive={pathname === activePathname}
        />
      ))}
    </>
  )
}

const ResidentRouteSlot = memo(
  function ResidentRouteSlot({ pathname, residentRoute, isActive }: { pathname: string; residentRoute: ResidentRoute; isActive: boolean }) {
    const residency = useMemo(
      () => ({
        isActive,
        pathname,
        fullPath: `${residentRoute.location.pathname}${residentRoute.location.search}${residentRoute.location.hash}`,
        becameActiveAt: residentRoute.becameActiveAt,
      }),
      [isActive, pathname, residentRoute],
    )

    return (
      <div
        data-page-history-route={pathname}
        aria-hidden={!isActive}
        inert={!isActive}
        className="flex h-full min-h-0 flex-1 flex-col"
        style={{ display: isActive ? 'flex' : 'none' }}
      >
        <RouteResidencyProvider value={residency}>
          <ResidentRouteHistory location={residentRoute.location} />
        </RouteResidencyProvider>
      </div>
    )
  },
  (previous, next) => (
    previous.isActive === next.isActive && previous.pathname === next.pathname
    && previous.residentRoute.becameActiveAt === next.residentRoute.becameActiveAt
    && previous.residentRoute.location.pathname === next.residentRoute.location.pathname
    && previous.residentRoute.location.search === next.residentRoute.location.search
    && previous.residentRoute.location.hash === next.residentRoute.location.hash
    && previous.residentRoute.location.key === next.residentRoute.location.key
  ),
)
