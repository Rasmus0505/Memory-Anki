import { useEffect, type MouseEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { resolveConcreteTarget } from '@/shared/routing/routeRedirects'
import { resolveSectionHierarchicalParent } from '@/shared/page-history/sectionRouteHierarchy'
import { readPageHistorySectionUrl, recordPageHistorySectionVisit } from '@/shared/page-history/pageHistoryStore'
import { navSections, type NavSectionDefinition, type NavSectionKey } from '@/app/shell/navSections'

const navSectionLastUrls: Partial<Record<NavSectionKey, string>> = {}
const warmedNavSections = new Set<NavSectionKey>()
function isRememberedPath(section: NavSectionDefinition, pathname: string) {
  return (section.rememberMatches ?? section.matches)(pathname)
}

function findRememberSection(pathname: string) {
  return navSections.find((section) => isRememberedPath(section, pathname)) ?? null
}

function normalizeRememberedSectionTarget(section: NavSectionDefinition, target: string) {
  try {
    const pathname = new URL(target, window.location.origin).pathname
    if (!isRememberedPath(section, pathname)) return section.to
    return target
  } catch {
    return section.to
  }
}

function toHistorySectionKey(sectionKey: NavSectionKey) {
  if (sectionKey === 'freestyle-quiz') return 'freestyle'
  return sectionKey
}

/**
 * 侧栏 / 底栏链接的目标，永远是真实页面（不会是 /english 这种别名）。
 * - 不在这个区：回到这个区上次待的位置（原封不动）。
 * - 已在这个区：回到这个区的首页，方便从深层页面一步出来。
 */
export function resolveNavSectionTarget(section: NavSectionDefinition, isActive = false, currentFullPath?: string) {
  // 已经在这个区的顶层页面（区首页、英语的刷题/听写/完形）：目标就是当前页，点了回到顶部。
  // 带筛选的首页（比如只刷某个宫殿 /freestyle?palaceId=…）不算，再点一下清掉筛选回到首页。
  if (isActive && currentFullPath && !/[?#]/.test(currentFullPath) && resolveSectionHierarchicalParent(currentFullPath) == null) {
    return currentFullPath
  }
  if (isActive || !section.rememberLastVisited) return resolveConcreteTarget(section.to)
  const rememberedTarget = navSectionLastUrls[section.key] ?? readPageHistorySectionUrl(toHistorySectionKey(section.key))
  if (!rememberedTarget) return resolveConcreteTarget(section.to)
  return resolveConcreteTarget(normalizeRememberedSectionTarget(section, rememberedTarget))
}

function samePage(target: string, current: string) {
  return target === current || (target.split(/[?#]/, 1)[0] === current.split(/[?#]/, 1)[0] && !/[?#]/.test(target))
}

/**
 * 点的就是当前页面：不重新进入（那会换掉历史记录、重置页面），只是平滑回到顶部。
 * 普通点击才拦；Ctrl/中键等「新窗口打开」照常交给浏览器。
 */
export function handleNavClickOnCurrentPage(event: MouseEvent<HTMLAnchorElement>, target: string, currentFullPath: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (!samePage(target, currentFullPath)) return
  event.preventDefault()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
export function warmNavSection(section: NavSectionDefinition) {
  if (warmedNavSections.has(section.key)) return
  warmedNavSections.add(section.key)
  section.warmup?.()
}

/** Records the current URL under its nav section so the section link can return to it. */
export function useRememberNavSectionVisit() {
  const { pathname, search, hash } = useLocation()
  useEffect(() => {
    // 别名地址（/english 等）马上会被换成真实页面，不记。
    if (resolveConcreteTarget(pathname) !== pathname) return
    const matchedSection = findRememberSection(pathname)
    if (!matchedSection?.rememberLastVisited) return
    const fullPath = `${pathname}${search}${hash}`
    const rememberedTarget = normalizeRememberedSectionTarget(matchedSection, fullPath)
    navSectionLastUrls[matchedSection.key] = rememberedTarget
    recordPageHistorySectionVisit(toHistorySectionKey(matchedSection.key), rememberedTarget)
  }, [hash, pathname, search])
}
