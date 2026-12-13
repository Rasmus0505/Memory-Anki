import { NAV_SECTION_ROOTS, normalizePathname, pathnameOf, resolveNavSection } from '@/shared/routing/routeManifest'

/** Parse fullPath into pathname + search (hash ignored for hierarchy). */
function splitNavigationFullPath(fullPath: string) {
  const queryIndex = fullPath.indexOf('?')
  const hashIndex = fullPath.indexOf('#')
  const pathname = normalizePathname(pathnameOf(fullPath))
  const search = queryIndex < 0 ? '' : fullPath.slice(queryIndex, hashIndex > queryIndex ? hashIndex : undefined)
  return { pathname, search }
}

/**
 * Immediate parent path within the same primary section, or null at the
 * section home (or outside primary nav).
 */
export function resolveSectionHierarchicalParent(fullPath: string): string | null {
  const { pathname, search } = splitNavigationFullPath(fullPath)
  const section = resolveNavSection(pathname)
  if (!section) return null

  const root = NAV_SECTION_ROOTS[section]
  if (pathname === root) {
    // Query-only variants of the section home still count as "one level deep"
    // only when they meaningfully change the page (none today on roots).
    return null
  }

  // ── 随心 ─────────────────────────────────────
  if (section === 'freestyle') { return root }

  // ── 知识库：一页里左学科右宫殿；宫殿页（查看/编辑同一页）回到它所在的学科 ──
  if (section === 'palaces') {
    const subjectId = new URLSearchParams(search.slice(1)).get('subjectId')
    const shelf = subjectId && /^\d+$/.test(subjectId) ? `${root}?subjectId=${subjectId}` : root
    const child = pathname.match(/^\/palaces\/(\d+)\/(quiz|units)$/)
    if (child) return `/palaces/${child[1]}`
    if (/^\/palaces\/\d+(\/edit|\/review)?$/.test(pathname)) return shelf
    return root
  }

  // ── 英语：一个入口，刷题 / 听写 / 完形 三块平级（顶部切换），各自往下一层 ──
  if (section === 'english') {
    if (pathname === '/english/practice' || pathname === '/english/listening' || pathname === '/english/cloze') return null
    if (pathname === '/english/listening/drill') return '/english/listening/hard'
    if (pathname.startsWith('/english/practice/')) return '/english/practice'
    if (pathname.startsWith('/english/listening/')) return '/english/listening'
    return root
  }

  return null
}

/**
 * Full ancestor chain from section root to the current path (inclusive).
 * Used to seed section history on deep landings so 后退 can walk levels.
 */
function getSectionHierarchyChain(fullPath: string): string[] {
  const { pathname, search } = splitNavigationFullPath(fullPath)
  const section = resolveNavSection(pathname)
  let cursor = pathname + search
  if (!section) return [cursor]

  const chain: string[] = []
  while (chain.length < 10 && !chain.includes(cursor)) {
    chain.unshift(cursor)
    const parent = resolveSectionHierarchicalParent(cursor)
    if (!parent) break
    cursor = parent
  }

  const root = NAV_SECTION_ROOTS[section]
  if (chain[0] !== root) { chain.unshift(root) }
  return chain
}
/**
 * 两个页面是不是「上下级」（一个在另一个的层级链上）。
 * 上下级之间切换用纵深动画；平级切换（换区、英语三块之间）直接换，不做动画。
 */
export function isHierarchicalMove(fromPathname: string, toPathname: string): boolean {
  if (fromPathname === toPathname) return false
  const chainOf = (path: string) => getSectionHierarchyChain(path).map(pathnameOf)
  return chainOf(toPathname).includes(fromPathname) || chainOf(fromPathname).includes(toPathname)
}

/** Human-readable label for a full path (tooltips / history chrome). */
export function describeNavigationPath(fullPath: string): string {
  const pathname = pathnameOf(fullPath)
  if (pathname === '/palaces' || pathname === '/palaces/list') return '知识库'
  if (pathname === '/knowledge' || pathname.startsWith('/knowledge/')) return '知识结构'
  if (pathname === '/english/practice') return '英语刷题'
  if (pathname === '/english/practice/review') return '英语卡点回访池'
  if (pathname.startsWith('/english/practice/')) return '英语真题练习'
  if (pathname === '/english') return '英语总览'
  if (pathname === '/english/listening') return '听写'
  if (pathname === '/english/listening/hard') return '难句本'
  if (pathname === '/english/listening/drill') return '难句重练'
  if (pathname === '/english/cloze') return '完形阅读'
  if (/^\/english\/listening\/courses\/\d+$/.test(pathname)) { return '听力课程' }
  if (pathname === '/freestyle/quiz') return '刷题'
  if (pathname === '/freestyle') return '刷卡首页'
  if (pathname === '/palaces/new') return '新建宫殿'
  if (/^\/palaces\/\d+\/edit$/.test(pathname)) return '编辑宫殿'
  if (/^\/palaces\/\d+\/quiz$/.test(pathname)) return '配套习题'
  if (/^\/palaces\/\d+\/review$/.test(pathname)) return '宫殿复习'
  if (/^\/palaces\/\d+$/.test(pathname)) return '宫殿'
  if (pathname === '/profile') return '设置'
  if (pathname === '/profile/ai') return 'AI 设置'
  if (pathname === '/profile/backups') return '备份'
  if (pathname === '/profile/feedback') return '反馈'
  if (pathname === '/profile/growth') return '成长'
  if (pathname === '/profile/engine') return '学习引擎'
  if (/^\/palaces\/\d+\/units$/.test(pathname)) return '单元评分'
  if (pathname === '/progress') return '学习进度'
  if (pathname === '/exam') return '考试作战室'
  if (pathname === '/dashboard' || pathname === '/') return '今日学案'
  return pathname
}
