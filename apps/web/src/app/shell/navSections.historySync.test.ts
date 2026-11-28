import { describe, expect, it } from 'vitest'
import {
  getNavigationSectionRoot,
  resolveNavigationSection,
} from '@/shared/page-history/navigationSection'
import { navSections } from './navSections'

/** Guard against drift between shell matchers and section-scoped history. */
const SAMPLE_PATHS = [
  '/export',
  '/freestyle',
  '/freestyle/quiz',
  '/palaces',
  '/palaces/list',
  '/palaces/42',
  '/knowledge',
  '/knowledge/tree/1',
  '/english',
  '/english/listening',
  '/palaces/new',
  '/palaces/42/edit',
  '/palaces/42/quiz',
  '/',
  '/dashboard',
  '/progress',
  '/progress/unknown',
  '/freestyle?palaceId=9',
  '/profile',
  '/profile/backups',
]

describe('navSections ↔ navigationSection sync', () => {
  it('resolves the same section key for primary shell routes', () => {
    for (const pathname of SAMPLE_PATHS) {
      const fromShell = navSections.find((section) => section.matches(pathname))?.key ?? null
      expect(resolveNavigationSection(pathname)).toBe(fromShell)
    }
  })

  it('groups progress, today plan, and exam routes in one section', () => {
    expect(navSections.find((section) => section.to === '/dashboard')).toMatchObject({
      key: 'progress', label: '进度', rememberLastVisited: true,
    })
    for (const pathname of ['/dashboard', '/progress', '/exam']) {
      expect(navSections.filter((section) => section.matches(pathname)).map((section) => section.key))
        .toEqual(['progress'])
      expect(resolveNavigationSection(pathname)).toBe('progress')
    }
    expect(resolveNavigationSection('/growth')).toBeNull()
  })

  it('places the quiz page directly after freestyle as an independent section', () => {
    const freestyleIndex = navSections.findIndex((section) => section.key === 'freestyle')
    expect(navSections[freestyleIndex + 1]).toMatchObject({
      key: 'freestyle-quiz', to: '/freestyle/quiz', label: '随心做题',
    })
    expect(navSections.filter((section) => section.matches('/freestyle/quiz')).map((section) => section.key))
      .toEqual(['freestyle-quiz'])
    expect(resolveNavigationSection('/freestyle/quiz')).toBe('freestyle-quiz')
  })

  it('keeps section home paths aligned with navSections[].to', () => {
    for (const section of navSections) {
      expect(getNavigationSectionRoot(section.key)).toBe(section.to)
    }
  })
})
