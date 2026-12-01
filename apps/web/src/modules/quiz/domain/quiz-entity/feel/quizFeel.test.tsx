import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '../model/quizRuntime'
import { QuizQuestionInteraction } from '../ui/QuizQuestionInteraction'
import { useQuizCombo } from '../model/quizComboStore'
import { QuizFeelProvider } from './QuizFeelContext'
import { __resetQuizRewardsForTests, comboMilestoneLevel, rollQuizEgg } from './quizRewards'
import { __resetQuizFeelSettingsForTests, updateQuizFeelSettings } from './quizFeelSettings'

const SOURCE = {
  source_kind: 'manual',
  page_numbers: null,
  image_names: null,
  extra_prompt: '',
  ai_call_log_id: null,
  generated_at: '2026-11-30T00:00:00',
  generation_mode: 'manual',
}

const MULTI: PalaceQuizQuestionDraft = {
  question_type: 'multiple_choice',
  stem: '哪些属于细胞结构？',
  options: [
    { id: 'A', text: '细胞膜' },
    { id: 'B', text: '细胞核' },
    { id: 'C', text: '细胞壁' },
  ],
  answer_payload: { correct_option_id: 'A', correct_option_ids: ['A', 'B'] },
  analysis: '',
  source_meta: SOURCE,
} as PalaceQuizQuestionDraft

function ComboProbe() {
  return <span data-testid="combo">{useQuizCombo('feel-test')}</span>
}

function setup(question: PalaceQuizQuestionDraft) {
  let state: QuizRuntimeState = {}
  const ui = () => (
    <QuizFeelProvider flavor="real" result="none">
      <QuizQuestionInteraction
        question={question}
        state={state}
        comboScopeKey="feel-test"
        onStateChange={(updater) => {
          state = updater(state)
        }}
      />
      <ComboProbe />
    </QuizFeelProvider>
  )
  const view = render(ui())
  return { rerender: () => view.rerender(ui()) }
}

describe('做题手感外壳', () => {
  beforeEach(() => {
    __resetQuizRewardsForTests()
    __resetQuizFeelSettingsForTests()
    localStorage.clear()
  })

  it('多选：选中项打上 picked，提交后逐项标出对 / 错 / 漏选，并记一次连对', async () => {
    const { rerender } = setup(MULTI)
    fireEvent.click(screen.getByRole('button', { name: 'A. 细胞膜' }))
    rerender()
    expect(screen.getByRole('button', { name: 'A. 细胞膜' }).dataset.feelPicked).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'C. 细胞壁' }))
    rerender()
    fireEvent.click(screen.getByRole('button', { name: '提交答案' }))
    rerender()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(screen.getByRole('button', { name: 'A. 细胞膜' }).dataset.feelVerdict).toBe('ok')
    expect(screen.getByRole('button', { name: 'B. 细胞核' }).dataset.feelVerdict).toBe('miss')
    expect(screen.getByRole('button', { name: 'C. 细胞壁' }).dataset.feelVerdict).toBe('bad')
    expect(screen.getByText('漏选')).toBeTruthy()
    // 答错：连对清零（不会是负数，也不惩罚）
    expect(screen.getByTestId('combo').textContent).toBe('0')
  })

  it('限时速答开着时，真题客观题显示倒计时', () => {
    updateQuizFeelSettings({ timed: true, timedSeconds: 15 })
    setup(MULTI)
    expect(screen.getByRole('timer')).toBeTruthy()
  })

  it('连击里程碑与彩蛋冷却', () => {
    expect(comboMilestoneLevel(3)).toBe(1)
    expect(comboMilestoneLevel(4)).toBe(0)
    expect(comboMilestoneLevel(10)).toBe(3)
    const always = () => 0
    expect(rollQuizEgg({ random: always })).not.toBeNull()
    // 刚掉过一次：至少再答对 3 题才可能再掉
    expect(rollQuizEgg({ random: always })).toBeNull()
    expect(rollQuizEgg({ random: always })).toBeNull()
    expect(rollQuizEgg({ random: always })).not.toBeNull()
  })
})
