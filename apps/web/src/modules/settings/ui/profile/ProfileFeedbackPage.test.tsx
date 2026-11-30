import * as React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfileFeedbackPage from '@/modules/settings/ui/profile/ProfileFeedbackPage'

const playEvent = vi.fn()

vi.mock('@/shared/feedback/mindmap-audio/useMindMapFeedback', () => ({
  useMindMapFeedbackAudio: () => ({
    playEvent: (...args: unknown[]) => playEvent(...args),
    playComboMilestone: vi.fn(),
  }),
}))

describe('ProfileFeedbackPage', () => {
  beforeEach(() => {
    window.localStorage.clear()
    playEvent.mockReset()
  })

  function renderPage() {
    return render(
      <MemoryRouter initialEntries={['/profile/feedback']}>
        <ProfileFeedbackPage />
      </MemoryRouter>,
    )
  }

  it('keeps only the sound switch, plain-language previews and volume', () => {
    renderPage()

    expect(screen.getByRole('heading', { name: '反馈中心', level: 1 })).toBeTruthy()
    expect(screen.getByRole('switch', { name: '声音反馈' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: '全局音量' })).toBeTruthy()
    for (const label of ['点一下', '翻页展开', '答对', '答错', '全部完成']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy()
    }
    // 统一音效引擎后不再有音色池，也不暴露 L1–L4 内部分层
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryByText(/L[1-4] /)).toBeNull()
  })

  it('previews a sound without changing any setting', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '答错' }))
    expect(playEvent).toHaveBeenCalledWith('quiz_result_incorrect', { audioScope: 'global' })
    expect(screen.queryByText('正在保存…')).toBeNull()
  })

  it('disables previews while sound is off', () => {
    renderPage()
    fireEvent.click(screen.getByRole('switch', { name: '声音反馈' }))
    expect((screen.getByRole('button', { name: '答对' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('autosaves the sound-only draft without a save button', async () => {
    renderPage()

    fireEvent.click(screen.getByRole('switch', { name: '声音反馈' }))
    expect(screen.getByText('正在保存…')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '保存设置' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('已保存'), { timeout: 2000 })
  })
})
