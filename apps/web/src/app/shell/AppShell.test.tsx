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

vi.mock('@/app/providers/useClientPreferenceBootstrap', () => ({ useClientPreferenceBootstrap: () => undefined }))

describe('AppShell', () => {
  it('renders the four study areas plus settings, without removed chrome', () => {
    render(<MemoryRouter initialEntries={['/palaces']}><AppShell><div>main content</div></AppShell></MemoryRouter>)

    for (const label of ['刷题', '刷卡', '知识库', '英语']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
    // 创建 lives inside 知识库 now, and 英语刷题流 inside 英语.
    expect(screen.queryByText('创建')).toBeNull()
    expect(screen.queryByText('英语刷题流')).toBeNull()
    expect(screen.getAllByText('我的').length).toBeGreaterThan(0)
    expect(screen.getAllByText('设置').length).toBeGreaterThan(0)
    expect(screen.queryByText('进度')).toBeNull()
    expect(screen.queryByText('调用与错误日志')).toBeNull()
    expect(screen.getByText('main content')).toBeTruthy()
  })
})
