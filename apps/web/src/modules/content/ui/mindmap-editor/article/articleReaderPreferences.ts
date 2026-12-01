import type { ArticleFontScale } from './mindMapArticleModel'

const FONT_SCALE_STORAGE_KEY = 'memory-anki:mindmap-article:font-scale:v1'
const TOC_OPEN_STORAGE_KEY = 'memory-anki:mindmap-article:toc-open:v1'

export const ARTICLE_FONT_SCALE_OPTIONS: ReadonlyArray<{
  value: ArticleFontScale
  label: string
  shortLabel: string
}> = [
  { value: 'compact', label: '紧凑字号', shortLabel: '小' },
  { value: 'comfortable', label: '舒适字号', shortLabel: '中' },
  { value: 'large', label: '大号阅读', shortLabel: '大' },
]

export function isArticleFontScale(value: unknown): value is ArticleFontScale {
  return value === 'compact' || value === 'comfortable' || value === 'large'
}

export function readArticleFontScale(): ArticleFontScale {
  if (typeof window === 'undefined') return 'comfortable'
  try {
    const raw = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY)
    return isArticleFontScale(raw) ? raw : 'comfortable'
  } catch {
    return 'comfortable'
  }
}

export function saveArticleFontScale(scale: ArticleFontScale): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, scale)
  } catch {
    // Ignore private-mode storage failures.
  }
}

export function readArticleTocOpen(): boolean {
  if (typeof window === 'undefined') return true
  try {
    const raw = window.localStorage.getItem(TOC_OPEN_STORAGE_KEY)
    if (raw === '0' || raw === 'false') return false
    if (raw === '1' || raw === 'true') return true
    return true
  } catch {
    return true
  }
}

export function saveArticleTocOpen(open: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(TOC_OPEN_STORAGE_KEY, open ? '1' : '0')
  } catch {
    // Ignore storage quota errors.
  }
}
