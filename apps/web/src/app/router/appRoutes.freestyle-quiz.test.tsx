import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppRoutes } from './appRoutes'

vi.mock('@/widgets/card-flow', () => ({
  CardFlowWorkspace: () => (
    <section data-testid="card-flow-workspace">
      <h1>思维导图</h1>
    </section>
  ),
}))

vi.mock('@/widgets/quiz-flow', () => ({
  QuizFlowWorkspace: () => (
    <section data-testid="quiz-flow-workspace">
      <h1>刷题流</h1>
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
  it('renders the new quiz flow on a direct link and refresh without selecting another workspace', async () => {
    const first = renderRoute('/freestyle/quiz')
    expect(await screen.findByRole('heading', { name: '刷题流' })).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/freestyle/quiz')
    expect(screen.getByTestId('quiz-flow-workspace')).toBeTruthy()
    first.unmount()

    renderRoute('/freestyle/quiz')
    expect(await screen.findByRole('heading', { name: '刷题流' })).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/freestyle/quiz')
  })

  it('sends old bookmarks of the retired pages to the new ones', async () => {
    const first = renderRoute('/freestyle/quiz-legacy')
    expect(await screen.findByTestId('quiz-flow-workspace')).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/freestyle/quiz')
    first.unmount()
    renderRoute('/freestyle-legacy')
    expect(await screen.findByTestId('card-flow-workspace')).toBeTruthy()
    expect(screen.getByTestId('path').textContent).toBe('/freestyle')
  })

  it('routes freestyle to the new card flow', async () => {
    renderRoute('/freestyle')
    expect(await screen.findByTestId('card-flow-workspace')).toBeTruthy()
  })
})
