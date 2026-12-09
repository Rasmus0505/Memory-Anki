import { describe, expect, it } from 'vitest'
import { resolveNavigationSection } from './navigationSection'

describe('resolveNavigationSection', () => {
  it('maps the immersive feed to freestyle', () => {
    expect(resolveNavigationSection('/freestyle')).toBe('freestyle')
  })

  it('maps library and knowledge-tree routes to palaces (知识)', () => {
    expect(resolveNavigationSection('/palaces')).toBe('palaces')
    expect(resolveNavigationSection('/palaces/list')).toBe('palaces')
    expect(resolveNavigationSection('/palaces/42')).toBe('palaces')
    expect(resolveNavigationSection('/knowledge')).toBe('palaces')
    expect(resolveNavigationSection('/knowledge/tree/1')).toBe('palaces')
  })

  it('maps create/edit/quiz routes to knowledge (创建)', () => {
    expect(resolveNavigationSection('/palaces/new')).toBe('knowledge')
    expect(resolveNavigationSection('/palaces/42/edit')).toBe('knowledge')
    expect(resolveNavigationSection('/palaces/42/quiz')).toBe('knowledge')
  })

  it('maps english routes to english and leaves retired routes outside primary nav', () => {
    expect(resolveNavigationSection('/english')).toBe('english')
    expect(resolveNavigationSection('/english/listening')).toBe('english')
    expect(resolveNavigationSection('/freestyle/quiz')).toBe('freestyle-quiz')
    expect(resolveNavigationSection('/dashboard')).toBeNull()
    expect(resolveNavigationSection('/progress')).toBeNull()
    expect(resolveNavigationSection('/exam')).toBeNull()
    expect(resolveNavigationSection('/review')).toBeNull()
  })

  it('returns null outside primary nav sections', () => {
    expect(resolveNavigationSection('/profile')).toBeNull()
    expect(resolveNavigationSection('/profile/backups')).toBeNull()
  })
})
