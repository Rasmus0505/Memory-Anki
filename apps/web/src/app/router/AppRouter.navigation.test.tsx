import { useEffect } from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useNavigate, type Location, type NavigateFunction } from 'react-router-dom'
import { AppRouter, pruneResidentRoutes } from './AppRouter'
import { rememberEnglishZone } from '@/shared/routing/englishZone'
import { resetUnfinishedWorkForTest, setUnfinishedWork } from '@/shared/navigation/unfinishedWork'

// 真实页面很重；这里只关心外壳怎么摆放页面，每个页面显示自己的地址即可。
vi.mock('./appRoutes', () => ({
  AppRoutes: ({ location }: { location: Location }) => <div data-testid="page">{location.pathname}</div>,
}))
vi.mock('@/shared/feedback/toast', () => ({ toast: { message: vi.fn() } }))

const navigation: { current: NavigateFunction } = { current: () => {} }
function NavigateProbe() {
  const navigate = useNavigate()
  useEffect(() => { navigation.current = navigate }, [navigate])
  return null
}
const navigateRef = (to: string) => navigation.current(to)

function renderRouter(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <NavigateProbe />
      <AppRouter />
    </MemoryRouter>,
  )
}

function slots(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-page-history-route]')).map((slot) => ({
    path: slot.dataset.pageHistoryRoute,
    shown: slot.style.display !== 'none',
  }))
}

function shownPage(container: HTMLElement) {
  return slots(container).filter((slot) => slot.shown).map((slot) => slot.path)
}

describe('AppRouter navigation', () => {
  afterEach(() => {
    window.localStorage.clear()
    resetUnfinishedWorkForTest()
  })

  it('re-entering /english from inside English never leaves a blank page (black-screen regression)', () => {
    rememberEnglishZone('cloze')
    const { container } = renderRouter('/english/cloze')
    for (let round = 0; round < 3; round += 1) {
      act(() => { navigateRef('/english') })
      expect(shownPage(container)).toEqual(['/english/cloze'])
      expect(slots(container).some((slot) => slot.path === '/english')).toBe(false)
    }
  })

  it('aliases never become resident pages, from anywhere', () => {
    const { container } = renderRouter('/palaces')
    act(() => { navigateRef('/palaces/7/review') })
    expect(shownPage(container)).toEqual(['/freestyle'])
    act(() => { navigateRef('/palaces') })
    act(() => { navigateRef('/palaces/7/review') })
    expect(shownPage(container)).toEqual(['/freestyle'])
    expect(slots(container).map((slot) => slot.path)).not.toContain('/palaces/7/review')
  })

  it('starting on an alias shows the real page', () => {
    const { container } = renderRouter('/dashboard')
    expect(shownPage(container)).toEqual(['/freestyle/quiz'])
  })

  it('shows exactly one page at a time while switching sections', () => {
    const { container } = renderRouter('/freestyle/quiz')
    for (const path of ['/palaces', '/english/cloze', '/profile', '/freestyle', '/palaces']) {
      act(() => { navigateRef(path) })
      expect(shownPage(container)).toEqual([path])
    }
  })

  it('keeps both study flows and unfinished pages alive while evicting the oldest ordinary page', () => {
    const route = (order: number) => ({
      location: { pathname: '', search: '', hash: '', state: null, key: String(order) } as Location,
      becameActiveAt: order,
      lastActiveOrder: order,
    })
    const routes = Object.fromEntries([
      '/freestyle', '/freestyle/quiz', '/english/listening/courses/1',
      '/a', '/b', '/c', '/d', '/e', '/f', '/g',
    ].map((path, index) => [path, route(index)]))
    const pruned = pruneResidentRoutes(routes, '/g', new Set(['/english/listening/courses/1']))
    expect(Object.keys(pruned)).toContain('/freestyle')
    expect(Object.keys(pruned)).toContain('/freestyle/quiz')
    expect(Object.keys(pruned)).toContain('/english/listening/courses/1')
    expect(Object.keys(pruned)).not.toContain('/a')
    expect(Object.keys(pruned)).toContain('/g')
  })

  it('reminds that progress is saved when leaving unfinished work', async () => {
    const { toast } = await import('@/shared/feedback/toast')
    renderRouter('/english/listening/courses/1')
    act(() => { setUnfinishedWork('/english/listening/courses/1', { label: '听写 · Unit 1' }) })
    act(() => { navigateRef('/palaces') })
    expect(toast.message).toHaveBeenCalledWith('听写 · Unit 1：进度已保存', expect.objectContaining({
      action: expect.objectContaining({ label: '回去继续' }),
    }))
  })
})
