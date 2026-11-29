import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import { QuizQuestionStem, QuizStemText } from './QuizQuestionStem'

function makeQuestion(stem: string): PalaceQuizQuestionDraft {
  return {
    question_type: 'multiple_choice',
    stem,
    options: [
      { id: 'A', text: '选项A' },
      { id: 'B', text: '选项B' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '解析',
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-06-15T00:00:00',
      generation_mode: 'manual',
    },
  }
}

describe('QuizQuestionStem', () => {
  it('hides leading bracketed metadata behind an exclamation icon and reveals it on hover/focus', async () => {
    render(
      <QuizQuestionStem
        question={makeQuestion('【丹丹老师｜自命题】以下关于西周时期的辟雍建制，说法正确的有（）')}
      />,
    )

    expect(screen.getByText('以下关于西周时期的辟雍建制，说法正确的有（）')).toBeTruthy()
    expect(screen.queryByText(/丹丹老师｜自命题/)).toBeNull()

    const trigger = screen.getByRole('note', { name: '【丹丹老师｜自命题】' })
    fireEvent.focus(trigger)

    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).toContain('【丹丹老师｜自命题】')
  })

  it('renders plain stem without an indicator when there is no leading metadata tag', () => {
    render(<QuizStemText stem="细胞的控制中心是？" />)

    expect(screen.getByText('细胞的控制中心是？')).toBeTruthy()
    expect(screen.queryByRole('note')).toBeNull()
  })
})
