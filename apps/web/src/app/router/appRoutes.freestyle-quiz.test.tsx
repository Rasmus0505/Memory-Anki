import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppRoutes } from './appRoutes'

vi.mock('@/modules/practice/public', () => ({
  ImmersiveFreestylePage: ({ quizOnly, workspace }: { quizOnly?: boolean; workspace?: string }) => (
    <section data-testid="freestyle-feature" data-quiz-only={String(Boolean(quizOnly))} data-workspace={workspace ?? 'default'}>
      <h1>{quizOnly ? '刷题流' : '随心'}</h1>
    </section>
  ),
}))

vi.mock('@/widgets/card-flow', () => ({
  CardFlowWorkspace: () => (
    <section data-testid="card-flow-workspace">
      <h1>随心</h1>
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

  it('keeps the legacy quiz page for side-by-side comparison', async () => {
    renderRoute('/freestyle/quiz-legacy')
    expect(await screen.findByRole('heading', { name: '刷题流' })).toBeTruthy()
    expect(screen.getByTestId('freestyle-feature').getAttribute('data-quiz-only')).toBe('true')
  })

  it('routes freestyle to the new card flow and keeps the old feed for comparison', async () => {
    const first = renderRoute('/freestyle')
    expect(await screen.findByTestId('card-flow-workspace')).toBeTruthy()
    first.unmount()
    renderRoute('/freestyle-legacy')
    expect(await screen.findByRole('heading', { name: '随心' })).toBeTruthy()
    expect(screen.getByTestId('freestyle-feature').getAttribute('data-quiz-only')).toBe('false')
  })
})
