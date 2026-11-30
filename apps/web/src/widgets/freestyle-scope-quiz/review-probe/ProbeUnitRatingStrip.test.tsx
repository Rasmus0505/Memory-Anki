import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProbeUnitRatingStrip } from './ProbeUnitRatingStrip'
import type { ActiveUnitRatingPrompt } from './probeReviewModel'

function buildPrompt(allCorrect: boolean): ActiveUnitRatingPrompt {
  return {
    unit: {
      unitId: 'u1',
      cardId: 'card:u1',
      palaceId: 1,
      palaceTitle: '中教史',
      title: '孔子教育思想',
      hasQuestions: true,
      mainAnswered: 2,
      mainTotal: 16,
      mainWrong: allCorrect ? 0 : 1,
      remediationRound: 0,
      remediationAnswered: 0,
      remediationTotal: 0,
      remediationWrong: 0,
      phase: allCorrect ? 'in_progress' : 'weak_pending',
      effectiveRating: allCorrect ? null : 1,
      finalizedBy: null,
      finalizedRound: null,
      syncState: 'unsynced',
      syncedRating: null,
      syncedSource: null,
      ackedSchedule: null,
      canUndoSync: false,
      syncError: null,
      needsSync: false,
      questionIds: [1, 2],
      wrongQuestionIds: allCorrect ? [] : [2],
    },
    plan: {
      unitId: 'u1',
      palaceId: 1,
      title: '孔子教育思想',
      totalCount: 16,
      mainBankCount: 16,
      freshCondensedCount: 0,
      staleCondensedCount: 0,
      probeBudget: 2,
      probeIds: [1, 2],
      drilldownIds: [3, 4, 5],
      activeIds: allCorrect ? [1, 2] : [1, 2, 3, 4, 5],
      isDrilledDown: !allCorrect,
      skippedCount: allCorrect ? 14 : 11,
      answeredCount: allCorrect ? 2 : 5,
      wrongCount: allCorrect ? 0 : 1,
      allActiveAnswered: true,
      allActiveCorrect: allCorrect,
      isOldQuestionsStale: false,
    },
    allCorrect,
    wrongCount: allCorrect ? 0 : 1,
    answeredCount: allCorrect ? 2 : 5,
    savedCount: allCorrect ? 14 : 11,
    isDrilledDown: !allCorrect,
  }
}

describe('ProbeUnitRatingStrip', () => {
  it('shows 轻松 / 记得 / 困难 and saved count when probe passes', () => {
    const onRate = vi.fn()
    render(<ProbeUnitRatingStrip prompt={buildPrompt(true)} onRate={onRate} />)

    expect(screen.getByText(/探针 2\/2 过关 · 省 14 题/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('probe-rate-4'))
    expect(onRate).toHaveBeenCalledWith('u1', 'card:u1', 4)
  })

  it('shows 忘记 / 困难 / 记得 and remediation shortcut when wrong', () => {
    const onRate = vi.fn()
    const onGoToRemediation = vi.fn()
    render(
      <ProbeUnitRatingStrip
        prompt={buildPrompt(false)}
        onRate={onRate}
        onGoToRemediation={onGoToRemediation}
      />,
    )

    expect(screen.getByText(/追问 5\/5 · 错 1/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('probe-rate-1'))
    expect(onRate).toHaveBeenCalledWith('u1', 'card:u1', 1)
    fireEvent.click(screen.getByText('补漏'))
    expect(onGoToRemediation).toHaveBeenCalledTimes(1)
  })
})
