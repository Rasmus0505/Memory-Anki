import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QuizHistoryArchiveDialog } from './QuizHistoryArchiveDialog'

const api = vi.hoisted(() => ({ history: vi.fn(), wrongs: vi.fn() }))
vi.mock('@/modules/practice/public', () => ({ getFreestyleRoundQuizHistoryApi: api.history }))
vi.mock('@/modules/quiz/public', async (original) => ({
  ...await original<typeof import('@/modules/quiz/public')>(),
  getWrongPalaceQuizQuestionsApi: api.wrongs,
}))
vi.mock('./QuizArchivePracticeView', () => ({ QuizArchivePracticeView: () => null }))

const record = {
  id: 'archive-1', roundId: 'old-round', settledAt: 1000,
  palaceTitles: ['第一节 国民政府时期的教育'], mainTotal: 8, mainAnswered: 3,
  mainWrongInitial: 0, aiRemediationRoundsDone: 0,
  unitSummary: { directPassed: 0, remediatedPassed: 0, stillWeak: 0, pending: 1 },
  wrongItems: [], status: 'incomplete',
}

describe('history record navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    localStorage.setItem('memory_anki.freestyle_quiz_archive.v1', JSON.stringify([record]))
    api.history.mockResolvedValue({ items: [] })
    api.wrongs.mockResolvedValue({ items: [] })
  })
  it('selects the exact archive using a full-card button and closes the picker', async () => {
    const onSelectRecord = vi.fn()
    const onOpenChange = vi.fn()
    render(<QuizHistoryArchiveDialog open onOpenChange={onOpenChange} onSelectRecord={onSelectRecord} />)
    const card = await screen.findByRole('button', { name: record.palaceTitles[0] })
    expect(card.className).toContain('absolute inset-0')
    fireEvent.click(card)
    expect(onSelectRecord).toHaveBeenCalledWith(expect.objectContaining({ id: record.id, roundId: 'old-round' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
  it('keeps return to current practice above the history list', async () => {
    const onReturnToCurrent = vi.fn()
    render(<QuizHistoryArchiveDialog open onOpenChange={vi.fn()} onReturnToCurrent={onReturnToCurrent} />)
    const currentCard = screen.getByRole('button', { name: '返回当前练习' })
    const historyCard = await screen.findByRole('button', { name: record.palaceTitles[0] })
    expect(currentCard.parentElement).toBe(historyCard.parentElement?.parentElement)
    expect(currentCard.className).toContain('sticky top-0')
    expect(currentCard.compareDocumentPosition(historyCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(currentCard)
    expect(onReturnToCurrent).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(api.history).toHaveBeenCalledTimes(1))
  })
  it('removes round action buttons and keeps deletion separate from selection', async () => {
    const onSelectRecord = vi.fn()
    const onOpenChange = vi.fn()
    render(<QuizHistoryArchiveDialog open onOpenChange={onOpenChange} onSelectRecord={onSelectRecord} />)
    await screen.findByRole('button', { name: record.palaceTitles[0] })
    expect(screen.queryByRole('button', { name: '进入记录' })).toBeNull()
    expect(screen.queryByRole('button', { name: /重练/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'AI 攻坚' })).toBeNull()
    expect(screen.queryByRole('button', { name: /展开错题|收起错题/ })).toBeNull()
    expect(screen.queryByRole('button', { name: '返回当前练习' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '删除轮次记录' }))
    expect(onSelectRecord).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: record.palaceTitles[0] })).toBeNull()
  })
  it('does not continuously reload an empty global wrong list', async () => {
    render(<QuizHistoryArchiveDialog open onOpenChange={vi.fn()} />)
    fireEvent.mouseDown(screen.getByRole('tab', { name: '全库历史错题' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('tab', { name: '全库历史错题' }))
    await waitFor(() => expect(api.wrongs).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByText('加载中…')).toBeNull())
    expect(api.wrongs).toHaveBeenCalledTimes(1)
  })
})
