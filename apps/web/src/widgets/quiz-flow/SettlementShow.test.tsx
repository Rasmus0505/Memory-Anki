import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SettlementSummary } from '@/modules/quiz-flow/public'
import { SettlementShow } from './SettlementShow'

vi.mock('@/modules/quiz/public', () => ({ soundCorrect: () => undefined, soundComboMilestone: () => undefined }))

const summary: SettlementSummary = {
  title: '中国教育史', scope_kind: '学科', questions: 10, answered: 0, correct: 0, wrong: 0, wrong_cleared: 0, units: 3, rated: [], unrated_touched: 0,
}

describe('SettlementShow 撤销', () => {
  it('范围结算给「撤销结算」按钮，Ctrl+Z 也能撤销', () => {
    const onUndo = vi.fn()
    render(<SettlementShow kind="range" summary={summary} onClose={() => undefined} onUndo={onUndo} />)
    fireEvent.click(screen.getByRole('button', { name: /撤销结算/ }))
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(onUndo).toHaveBeenCalledTimes(2)
  })

  it('没有撤销入口时不显示按钮', () => {
    render(<SettlementShow kind="round" summary={summary} onClose={() => undefined} />)
    expect(screen.queryByRole('button', { name: /撤销结算/ })).toBeNull()
  })
})
