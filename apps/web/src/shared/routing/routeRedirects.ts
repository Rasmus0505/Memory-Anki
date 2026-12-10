import { readLastPageHistoryWorkspacePath } from '@/shared/page-history/pageHistoryStore'
import { readLastEnglishZoneTarget } from '@/shared/routing/englishZone'
import { resolveRouteFallbackTarget } from '@/shared/routing/routeManifest'

/**
 * 别名路径：它们自己没有页面，只负责把人送到真正的页面。
 *
 * 所有跳转统一在这里解析，由 AppRouter 在渲染前完成。别名绝不能变成
 * 常驻页面：常驻页面里的 <Navigate> 只会触发一次，第二次进入就停在空白页
 * （「在英语里再点英语 → 黑屏」就是这么来的）。
 */
const STATIC_ALIASES: Record<string, () => string> = {
  '/': () => resolveStartupRedirectTarget(readLastPageHistoryWorkspacePath()),
  '/dashboard': () => '/freestyle/quiz',
  '/progress': () => '/freestyle/quiz',
  '/growth': () => '/freestyle/quiz',
  '/today': () => '/freestyle/quiz',
  '/exam': () => '/profile',
  '/freestyle-legacy': () => '/freestyle',
  '/freestyle-2': () => '/freestyle',
  '/freestyle/quiz-legacy': () => '/freestyle/quiz',
  '/english': () => readLastEnglishZoneTarget(),
  // /palaces/quiz 会被 /palaces/:id 误捕获成 NaN 坏页，必须在这里拦下。
  '/palaces/quiz': () => '/palaces',
  // 学科列表已并进知识库（带上 ?subjectId 原样过去）。
  '/palaces/list': () => '/palaces',
  // 新建宫殿在知识库里用弹窗完成。
  '/palaces/new': () => '/palaces?new=1',
}

/** 带参数的别名。 */
const PATTERN_ALIASES: Array<{ pattern: RegExp; target: (match: RegExpMatchArray) => string }> = [
  // 书架「复习这个宫殿」= 进随心刷卡，只看这个宫殿。
  { pattern: /^\/palaces\/(\d+)\/review$/, target: (match) => `/freestyle?palaceId=${match[1]}` },
]

function pathnameOf(fullPath: string) {
  return fullPath.split(/[?#]/, 1)[0] || '/'
}

export function resolveStartupRedirectTarget(lastWorkspacePath: string | null) {
  const pathname = lastWorkspacePath ? pathnameOf(lastWorkspacePath) : null
  if (!pathname || pathname === '/') return '/freestyle/quiz'
  // 旧版本可能把别名记成「上次位置」：换成它指向的真实页面。
  if (pathname in STATIC_ALIASES) return STATIC_ALIASES[pathname]()
  return lastWorkspacePath as string
}

function resolveOnce(pathname: string): string | null {
  const alias = STATIC_ALIASES[pathname]
  if (alias) return alias()
  for (const { pattern, target } of PATTERN_ALIASES) {
    const match = pathname.match(pattern)
    if (match) return target(match)
  }
  const fallback = resolveRouteFallbackTarget(pathname)
  return fallback !== pathname ? fallback : null
}

/**
 * 别名或未知路径 → 真正要去的地址；已经是真实页面则返回 null。
 * 结果保证本身不再是别名（最多追三跳，防止配置写成环）。
 */
export function resolveRouteRedirect(pathname: string): string | null {
  let target = resolveOnce(pathname)
  if (target == null) return null
  for (let hop = 0; hop < 3; hop += 1) {
    const next = resolveOnce(pathnameOf(target))
    if (next == null) return target
    target = next
  }
  return '/freestyle/quiz'
}

/** 把一个可能是别名的地址解析成真实页面地址（真实地址原样返回）。 */
export function resolveConcreteTarget(fullPath: string): string {
  const redirected = resolveRouteRedirect(pathnameOf(fullPath))
  return redirected ?? fullPath
}
