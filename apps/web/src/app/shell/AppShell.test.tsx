import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppShell } from '@/app/shell/AppShell'

vi.mock('@/shared/study-text/studyTextLibrary', () => ({
  ensureStudyTextLibrary: () =>
    Promise.resolve({
      editors: new Map(),
      questionsByPalace: new Map(),
      bindingsByPalace: new Map(),
      grouped: null,
      subjects: null,
    }),
}))

vi.mock('@/app/shell/UsbCourier', () => ({
  UsbCourierButton: () => <button type="button">U盘</button>,
  UsbCourierDecision: () => null,
  useCourierStatus: () => ({ status: null, setStatus: vi.fn() }),
  useCourierDecisionPrompt: () => ({ open: false, setOpen: vi.fn() }),
}))

vi.mock('@/app/providers/useClientPreferenceBootstrap', () => ({
  useClientPreferenceBootstrap: () => undefined,
}))

describe('AppShell', () => {
  it('renders core navigation sections including English and Settings without removed progress/debug chrome', () => {
    render(
      <MemoryRouter initialEntries={['/palaces']}>
        <AppShell>
          <div>main content</div>
        </AppShell>
      </MemoryRouter>,
    )

    expect(screen.getAllByText('刷题流').length).toBeGreaterThan(0)
    expect(screen.getAllByText('思维导图').length).toBeGreaterThan(0)
    expect(screen.getAllByText('知识').length).toBeGreaterThan(0)
    expect(screen.getAllByText('英语刷题流').length).toBeGreaterThan(0)
    expect(screen.getAllByText('英语').length).toBeGreaterThan(0)
    expect(screen.getAllByText('创建').length).toBeGreaterThan(0)
    expect(screen.getAllByText('设置').length).toBeGreaterThan(0)
    expect(screen.queryByText('进度')).toBeNull()
    expect(screen.queryByText('调用与错误日志')).toBeNull()
    expect(screen.getByText('main content')).toBeTruthy()
  })
})
