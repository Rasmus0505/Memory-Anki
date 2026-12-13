import { definePersonalPref } from '@/shared/preferences/personalPrefs'
import type { ArticleFontScale } from './mindMapArticleModel'

const FONT_SCALE_STORAGE_KEY = 'memory-anki:mindmap-article:font-scale:v1'
const TOC_OPEN_STORAGE_KEY = 'memory-anki:mindmap-article:toc-open:v1'

function isArticleFontScale(value: unknown): value is ArticleFontScale {
  return value === 'compact' || value === 'comfortable' || value === 'large'
}

const fontScaleStore = definePersonalPref<ArticleFontScale>({
  subKey: 'article_font_scale',
  localKey: FONT_SCALE_STORAGE_KEY,
  fallback: 'comfortable',
  sanitize: (value) => (isArticleFontScale(value) ? value : 'comfortable'),
  parseLocal: (raw) => raw,
})

const tocOpenStore = definePersonalPref<boolean>({
  subKey: 'article_toc_open',
  localKey: TOC_OPEN_STORAGE_KEY,
  fallback: true,
  sanitize: (value) => value !== false,
  parseLocal: (raw) => !(raw === '0' || raw === 'false'),
})

export function readArticleFontScale(): ArticleFontScale {
  return fontScaleStore.read()
}

export function saveArticleFontScale(scale: ArticleFontScale): void {
  fontScaleStore.write(scale)
}

export function readArticleTocOpen(): boolean {
  return tocOpenStore.read()
}

export function saveArticleTocOpen(open: boolean): void {
  tocOpenStore.write(open)
}
