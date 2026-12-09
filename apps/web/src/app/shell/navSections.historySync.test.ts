import { describe, expect, it } from 'vitest'
import {
  getNavigationSectionRoot,
  resolveNavigationSection,
} from '@/shared/page-history/navigationSection'
import { navSections } from './navSections'

/** Guard against drift between shell matchers and section-scoped history. */
const SAMPLE_PATHS = [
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
  '/exam',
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

  it('treats retired progress/dashboard/exam routes as outside primary sections', () => {
    for (const pathname of ['/dashboard', '/progress', '/exam', '/growth']) {
      expect(resolveNavigationSection(pathname)).toBeNull()
    }
  })

  it('places the quiz page as the first section and keeps it independent', () => {
    expect(navSections[0]).toMatchObject({
      key: 'freestyle-quiz', to: '/freestyle/quiz', label: '刷题流',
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
