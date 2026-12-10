import { afterEach, describe, expect, it } from 'vitest'
import { recordAppHistoryEntry, seedHistoryForDeepLanding } from './appHistory'

describe('app history trail', () => {
  afterEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState(null, '', '/')
  })

  it('a new page cuts off the old forward entries, like a browser', () => {
    recordAppHistoryEntry(0, '/freestyle/quiz', true)
    recordAppHistoryEntry(1, '/english/cloze', true)
    recordAppHistoryEntry(2, '/palaces', true)
    // went back twice, then opened something new
    const trail = recordAppHistoryEntry(1, '/profile', true)
    expect(trail.maxIndex).toBe(1)
    expect(trail.entries).toEqual({ 0: '/freestyle/quiz', 1: '/profile' })
  })

  it('going back keeps the forward entries', () => {
    recordAppHistoryEntry(0, '/a', true)
    recordAppHistoryEntry(1, '/b', true)
    const trail = recordAppHistoryEntry(0, '/a', false)
    expect(trail.maxIndex).toBe(1)
  })

  it('a deep landing gets its parent underneath, so back goes up instead of out of the app', () => {
    window.history.replaceState(null, '', '/palaces/5/edit')
    seedHistoryForDeepLanding()
    expect(window.location.pathname).toBe('/palaces/5/edit')
    expect((window.history.state as { idx: number }).idx).toBe(1)
  })

  it('a section home is left as is', () => {
    window.history.replaceState(null, '', '/palaces')
    seedHistoryForDeepLanding()
    expect(window.history.state).toBeNull()
  })
})
