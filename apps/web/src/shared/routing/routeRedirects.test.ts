import { afterEach, describe, expect, it } from 'vitest'
import { EXACT_ROUTES, NAV_SECTION_ROOTS } from './routeManifest'
import { resolveConcreteTarget, resolveRouteRedirect, resolveStartupRedirectTarget } from './routeRedirects'
import { rememberEnglishZone } from './englishZone'

describe('route redirects', () => {
  afterEach(() => { window.localStorage.clear() })

  it('sends /english to the last English zone, never to itself', () => {
    expect(resolveRouteRedirect('/english')).toBe('/english/practice')
    rememberEnglishZone('cloze')
    expect(resolveRouteRedirect('/english')).toBe('/english/cloze')
  })

  it('resolves retired bookmarks and in-page redirects', () => {
    expect(resolveRouteRedirect('/dashboard')).toBe('/freestyle/quiz')
    expect(resolveRouteRedirect('/freestyle-2')).toBe('/freestyle')
    expect(resolveRouteRedirect('/palaces/quiz')).toBe('/palaces')
    expect(resolveRouteRedirect('/palaces/list')).toBe('/palaces')
    expect(resolveRouteRedirect('/palaces/new')).toBe('/palaces?new=1')
    expect(resolveRouteRedirect('/palaces/12/review')).toBe('/freestyle?palaceId=12')
  })

  it('sends unknown addresses to the nearest real page', () => {
    expect(resolveRouteRedirect('/no/such/page')).toBe('/freestyle')
    expect(resolveRouteRedirect('/palaces/12/whatever')).toBe('/palaces/12')
    expect(resolveRouteRedirect('/english/zzz')).toBe('/english/listening')
  })

  it('leaves real pages alone', () => {
    for (const path of ['/freestyle', '/freestyle/quiz', '/palaces', '/palaces/3', '/palaces/3/edit', '/english/cloze', '/profile']) {
      expect(resolveRouteRedirect(path)).toBeNull()
    }
  })

  it('never lands on another alias (every redirect ends on a real page)', () => {
    const candidates = [...EXACT_ROUTES.map((entry) => entry.path), ...Object.values(NAV_SECTION_ROOTS), '/palaces/1/review', '/x/y']
    for (const path of candidates) {
      const target = resolveConcreteTarget(path)
      expect(resolveRouteRedirect(target.split(/[?#]/, 1)[0])).toBeNull()
    }
  })

  it('startup restores the last real page and upgrades a stored alias', () => {
    expect(resolveStartupRedirectTarget(null)).toBe('/freestyle/quiz')
    expect(resolveStartupRedirectTarget('/')).toBe('/freestyle/quiz')
    expect(resolveStartupRedirectTarget('/palaces/3?x=1')).toBe('/palaces/3?x=1')
    rememberEnglishZone('listening')
    expect(resolveStartupRedirectTarget('/english')).toBe('/english/listening')
  })
})
