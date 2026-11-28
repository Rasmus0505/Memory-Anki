import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppRoutes } from './appRoutes'

vi.mock('@/modules/practice/public', () => ({
  ImmersiveFreestylePage: ({ quizOnly, workspace }: { quizOnly?: boolean; workspace?: string }) => (
    <section data-testid="freestyle-feature" data-quiz-only={String(Boolean(quizOnly))} data-workspace={workspace ?? 'default'}>
      <h1>{quizOnly ? '随心做题' : '随心'}</h1>
    </section>
  ),
}))

function PathProbe() {
  return <output data-testid="path">{useLocation().pathname}</output>
}

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <PathProbe />
    </MemoryRouter>,
  )
}

describe('freestyle quiz route', () => {
  it('renders the quiz page on a direct link and refresh without selecting another workspace', async () => {
    const first = renderRoute('/freestyle/quiz')
    expect(await screen.findByRole('heading', { name: '随心做题' })).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/freestyle/quiz')
    expect(screen.getByTestId('freestyle-feature').getAttribute('data-quiz-only')).toBe('true')
    expect(screen.getByTestId('freestyle-feature').getAttribute('data-workspace')).toBe('default')
    first.unmount()

    renderRoute('/freestyle/quiz')
    expect(await screen.findByRole('heading', { name: '随心做题' })).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/freestyle/quiz')
  })

  it('keeps the normal freestyle route in feed mode', async () => {
    renderRoute('/freestyle')
    expect(await screen.findByRole('heading', { name: '随心' })).toBeTruthy()
    expect(screen.getByTestId('freestyle-feature').getAttribute('data-quiz-only')).toBe('false')
  })
})
