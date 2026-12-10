import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { describeNavigationPath, resolveSectionHierarchicalParent } from '@/shared/page-history/sectionRouteHierarchy'
import { resolveConcreteTarget } from '@/shared/routing/routeRedirects'
import { readLastPageHistoryWorkspacePath } from '@/shared/page-history/pageHistoryStore'
import { isStandalonePwa, LAUNCH_RESTORED_KEY } from '@/shared/page-history/PageHistoryCoordinator'

/**
 * 全应用的「后退 / 前进」：和浏览器、手机返回手势是同一条历史，
 * 所以 ← 永远回到「我刚才待的那个页面」，不管它在哪个区。
 *
 * React Router 把每条历史的序号写在 history.state.idx 里；这里按序号记下
 * 每条对应的地址（存 sessionStorage，刷新后还在），用来判断能不能后退、
 * 以及在按钮提示里说清「返回到哪」。
 */
const STORAGE_KEY = 'memory-anki.app-history.v1'

interface AppHistoryTrail { entries: Record<number, string>; maxIndex: number }

function readTrail(): AppHistoryTrail {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppHistoryTrail>
      if (parsed.entries && typeof parsed.maxIndex === 'number') return { entries: parsed.entries, maxIndex: parsed.maxIndex }
    }
  } catch { /* storage unavailable */ }
  return { entries: {}, maxIndex: 0 }
}

function writeTrail(trail: AppHistoryTrail) {
  try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(trail)) } catch { /* storage unavailable */ }
}

export function readHistoryIndex(): number {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : 0
}

/** 记一笔：当前序号对应当前地址；新推入的页面会截断「前进」部分。 */
export function recordAppHistoryEntry(index: number, fullPath: string, pushed: boolean): AppHistoryTrail {
  const trail = readTrail()
  trail.entries[index] = fullPath
  if (pushed) {
    for (const key of Object.keys(trail.entries)) if (Number(key) > index) delete trail.entries[Number(key)]
    trail.maxIndex = index
  } else {
    trail.maxIndex = Math.max(trail.maxIndex, index)
  }
  writeTrail(trail)
  return trail
}

/**
 * 直接打开一个深层页面（书签、刷新、PWA 冷启动）时，历史里只有它自己。
 * 在它下面垫一层所在区的上级页面，这样 ← 和手机返回手势都会先回到上一级，
 * 而不是直接退出应用。必须在路由器创建之前调用。
 */
export function seedHistoryForDeepLanding() {
  try {
    const state = window.history.state as { idx?: unknown; key?: unknown; usr?: unknown } | null
    if (state && typeof state.idx === 'number') return // 刷新或已有历史：不动
    restoreLaunchLocation()
    const { pathname, search, hash } = window.location
    const current = `${pathname}${search}${hash}`
    const concrete = resolveConcreteTarget(pathname)
    if (concrete !== pathname) return // 别名会被换掉，换完再说
    const parent = resolveSectionHierarchicalParent(`${pathname}${search}`)
    if (!parent) return
    const key = () => Math.random().toString(36).slice(2, 10)
    window.history.replaceState({ usr: null, key: key(), idx: 0 }, '', parent)
    window.history.pushState({ usr: state?.usr ?? null, key: key(), idx: 1 }, '', current)
    writeTrail({ entries: { 0: parent, 1: current }, maxIndex: 1 })
  } catch { /* history API unavailable */ }
}

/**
 * 冷启动回到上次的位置（原来在 PageHistoryCoordinator 里，路由器起来之后才换地址，
 * 来不及在下面垫上级页面）。这里在路由器创建前就把地址换好；同一会话只做一次。
 */
function restoreLaunchLocation() {
  try {
    if (window.sessionStorage.getItem(LAUNCH_RESTORED_KEY)) return
    const { pathname } = window.location
    const canRestore = pathname === '/' || ((pathname === '/freestyle' || pathname === '/freestyle/quiz') && isStandalonePwa())
    if (!canRestore) return
    window.sessionStorage.setItem(LAUNCH_RESTORED_KEY, '1')
    const target = readLastPageHistoryWorkspacePath()
    if (!target) return
    const concrete = resolveConcreteTarget(target)
    if (concrete !== `${pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(null, '', concrete)
  } catch { /* storage or history unavailable */ }
}

export function useAppHistory() {
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const fullPath = `${location.pathname}${location.search}${location.hash}`
  const [snapshot, setSnapshot] = useState(() => ({ index: readHistoryIndex(), trail: readTrail() }))

  useEffect(() => {
    // 别名地址会被马上替换掉，不记。
    if (resolveConcreteTarget(location.pathname) !== location.pathname) return
    const index = readHistoryIndex()
    setSnapshot({ index, trail: recordAppHistoryEntry(index, fullPath, navigationType === 'PUSH') })
  }, [fullPath, location.key, location.pathname, navigationType])

  return useMemo(() => {
    const { index, trail } = snapshot
    const backPath = index > 0 ? trail.entries[index - 1] ?? null : null
    const parentPath = resolveSectionHierarchicalParent(fullPath)
    const forwardPath = index < trail.maxIndex ? trail.entries[index + 1] ?? null : null
    const canGoBack = index > 0 || parentPath != null
    const canGoForward = forwardPath != null
    const backTarget = index > 0 ? backPath : parentPath
    return {
      canGoBack,
      canGoForward,
      backTargetLabel: backTarget ? describeNavigationPath(backTarget) : null,
      forwardTargetLabel: forwardPath ? describeNavigationPath(forwardPath) : null,
      goBack: () => {
        if (index > 0) navigate(-1)
        else if (parentPath) navigate(parentPath, { replace: true })
      },
      goForward: () => { if (forwardPath) navigate(1) },
    }
  }, [fullPath, navigate, snapshot])
}

/**
 * 页面里自带的「← 返回」按钮用：上一页还在应用里就真正后退（和 ← 一致），
 * 否则去给定的上级页面（替换当前记录，不制造来回跳的历史）。
 */
export function useBackOr(fallbackPath: string) {
  const navigate = useNavigate()
  return useCallback(() => {
    if (readHistoryIndex() > 0) navigate(-1)
    else navigate(fallbackPath, { replace: true })
  }, [fallbackPath, navigate])
}
