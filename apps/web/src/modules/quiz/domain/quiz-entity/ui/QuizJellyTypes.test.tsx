import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  QuizQuestionInteraction,
  type QuizRuntimeState,
} from '@/modules/quiz/domain/quiz-entity'
import type { PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import { resetClientPreferenceCacheForTest } from '@/shared/preferences/clientPreferences'
import { clearMicroBubbles } from '@/shared/fx'

const MANUAL_SOURCE = {
  source_kind: 'manual' as const,
  page_numbers: null,
  image_names: null,
  extra_prompt: '',
  ai_call_log_id: null,
  generated_at: '2026-11-29T00:00:00',
  generation_mode: 'manual' as const,
}

function renderStatefulInteraction(
  question: PalaceQuizQuestionDraft,
  initialState: QuizRuntimeState = {},
) {
  let latestState: QuizRuntimeState = initialState

  function Harness() {
    const [state, setState] = useState<QuizRuntimeState>(initialState)
    return (
      <QuizQuestionInteraction
        question={question}
        state={state}
        onStateChange={(updater) => {
          setState((prev) => {
            const next = updater(prev)
            latestState = next
            return next
          })
        }}
      />
    )
  }

  const view = render(<Harness />)
  return {
    ...view,
    getLatestState: () => latestState,
  }
}

describe('QuizJellyStructuredTypes & QuizJellyAdvancedTypes', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetClientPreferenceCacheForTest()
  })

  afterEach(() => {
    clearMicroBubbles()
  })

  it('grades matching pairs and renders jelly pair feedback', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'matching',
      stem: '请将教育家与其主张连线',
      options: [],
      answer_payload: {
        pairs: [
          { left_id: 'L1', left: '蔡元培', right_id: 'R1', right: '五育并举' },
          { left_id: 'L2', left: '陶行知', right_id: 'R2', right: '生活教育' },
        ],
      },
      analysis: '蔡元培主张五育并举，陶行知主张生活教育。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    fireEvent.click(screen.getByRole('button', { name: '蔡元培' }))
    fireEvent.click(screen.getByRole('button', { name: '五育并举' }))
    fireEvent.click(screen.getByRole('button', { name: '陶行知' }))
    fireEvent.click(screen.getByRole('button', { name: '生活教育' }))
    fireEvent.click(screen.getByRole('button', { name: '提交连线' }))

    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(true)
    expect(screen.getByText('答对了')).toBeTruthy()
  })

  it('grades ordering sequence with jelly move buttons', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'ordering',
      stem: '按时间先后排序',
      options: [],
      answer_payload: {
        items: [
          { id: 'O1', text: '第一阶段' },
          { id: 'O2', text: '第二阶段' },
        ],
        correct_order_ids: ['O1', 'O2'],
      },
      analysis: '先第一阶段后第二阶段。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    // Ordering initializes in reversed order [O2, O1]
    fireEvent.click(screen.getAllByRole('button', { name: '上移' })[1]!)
    fireEvent.click(screen.getByRole('button', { name: '提交排序' }))

    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(true)
  })

  it('grades categorization buckets via tap-to-assign', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'categorization',
      stem: '把概念放进对应桶里',
      options: [],
      answer_payload: {
        categories: [
          { id: 'C1', name: '制度派' },
          { id: 'C2', name: '实践派' },
        ],
        items: [
          { id: 'I1', text: '学制改革', category_id: 'C1' },
          { id: 'I2', text: '晓庄师范', category_id: 'C2' },
        ],
      },
      analysis: '分类如上。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    fireEvent.click(screen.getByRole('button', { name: '学制改革' }))
    // Intentionally place into wrong bucket first, then move to 制度派, then test remove & re-add
    fireEvent.click(screen.getByRole('button', { name: '实践派' }))
    fireEvent.click(screen.getByRole('button', { name: '学制改革' }))
    fireEvent.click(screen.getByRole('button', { name: '制度派' }))

    fireEvent.click(screen.getByRole('button', { name: '晓庄师范' }))
    fireEvent.click(screen.getByRole('button', { name: '实践派' }))
    // Remove 晓庄师范 via inline × button and re-assign
    fireEvent.click(screen.getByRole('button', { name: '移出 晓庄师范' }))
    fireEvent.click(screen.getByRole('button', { name: '晓庄师范' }))
    fireEvent.click(screen.getByRole('button', { name: '实践派' }))
    fireEvent.click(screen.getByRole('button', { name: '提交归类' }))

    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(true)
  })

  it('sorts categorization items by keyboard: digit picks an unassigned item, letter drops it into that category', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'categorization',
      stem: '键盘归类',
      options: [],
      answer_payload: {
        categories: [
          { id: 'C1', name: '制度派' },
          { id: 'C2', name: '实践派' },
        ],
        items: [
          { id: 'I1', text: '学制改革', category_id: 'C1' },
          { id: 'I2', text: '晓庄师范', category_id: 'C2' },
        ],
      },
      analysis: '分类如上。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    // 1 = 第一个未归类的词（学制改革），B = 第二个分类（实践派）。按键与点选等价。
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' })
    expect(view.getLatestState().selectedCategorizationItemId).toBe('I1')
    fireEvent.keyDown(window, { key: 'b', code: 'KeyB' })
    expect(view.getLatestState().categorizationAssignments).toEqual({ I1: 'C2' })
    // 归完后未归类的只剩晓庄师范，它现在是 1 号
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' })
    fireEvent.keyDown(window, { key: 'a', code: 'KeyA' })
    expect(view.getLatestState().categorizationAssignments).toEqual({ I1: 'C2', I2: 'C1' })
    fireEvent.click(screen.getByRole('button', { name: '提交归类' }))
    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(false)
  })

  it('pairs matching items by keyboard (digit left, letter right) and submits with Enter', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'matching',
      stem: '键盘连线',
      options: [],
      answer_payload: {
        pairs: [
          { left_id: 'L1', left: '壬戌学制', right_id: 'R1', right: '1922 年' },
          { left_id: 'L2', left: '癸卯学制', right_id: 'R2', right: '1904 年' },
        ],
      },
      analysis: '按年份对应。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    // 右侧显示顺序是倒序：A = 第 2 对的右项（1904 年），B = 第 1 对的右项（1922 年）
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' })
    expect(view.getLatestState().selectedLeftId).toBe('L1')
    fireEvent.keyDown(window, { key: 'b', code: 'KeyB' })
    expect(view.getLatestState().matchingPairs).toEqual({ L1: 'R1' })
    fireEvent.keyDown(window, { key: '2', code: 'Digit2' })
    fireEvent.keyDown(window, { key: 'a', code: 'KeyA' })
    expect(view.getLatestState().matchingPairs).toEqual({ L1: 'R1', L2: 'R2' })
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(true)
  })

  it('reorders ordering rows by keyboard (digit selects, U/D moves) and submits with Enter', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'ordering',
      stem: '键盘排序',
      options: [],
      answer_payload: {
        items: [
          { id: 'O1', text: '壬戌学制' },
          { id: 'O2', text: '癸卯学制' },
          { id: 'O3', text: '壬寅学制' },
        ],
        correct_order_ids: ['O3', 'O2', 'O1'],
      },
      analysis: '按时间排。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    // 初始顺序 [O2, O1, O3]：选第 1 行（O2）后按 D 下移到第 2 行 → [O1, O2, O3]，再 U 上移到第 1 行 → [O2, O1, O3]
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' })
    fireEvent.keyDown(window, { key: 'd', code: 'KeyD' })
    expect(view.getLatestState().orderingIds).toEqual(['O1', 'O2', 'O3'])
    fireEvent.keyDown(window, { key: 'u', code: 'KeyU' })
    expect(view.getLatestState().orderingIds).toEqual(['O2', 'O1', 'O3'])
    // 把 O3 移到最前，再提交：[O3, O2, O1] 正确
    fireEvent.keyDown(window, { key: '3', code: 'Digit3' })
    fireEvent.keyDown(window, { key: 'u', code: 'KeyU' })
    fireEvent.keyDown(window, { key: 'u', code: 'KeyU' })
    expect(view.getLatestState().orderingIds).toEqual(['O3', 'O2', 'O1'])
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(true)
  })

  it('colors each statement_set row as it is judged, shows corrections once the set resolves', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'statement_set',
      stem: '快速判断以下陈述正误',
      options: [],
      answer_payload: {
        statements: [
          { id: 'S1', text: '壬戌学制采用六三三制', is_true: true, correction: '1922年颁布' },
          { id: 'S2', text: '癸卯学制是我国首个实施的现代学制', is_true: true },
        ],
      },
      analysis: '均为真命题。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    // First row wrong -> row is judged, but the correction waits (rows below must not jump while answering)
    fireEvent.click(screen.getByRole('button', { name: '第1条错' }))
    expect(view.getLatestState().resolved).toBeFalsy()
    expect(screen.queryByText(/1922年颁布/)).toBeNull()

    // Second row judged -> question auto-resolves as incorrect overall because S1 was wrong
    fireEvent.click(screen.getByRole('button', { name: '第2条对' }))
    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(false)
    expect(screen.getByText(/1922年颁布/)).toBeTruthy()
    expect(screen.getByText('这题记下来')).toBeTruthy()
  })

  it('fills inline blanks with word bank chips for cloze_choice and grades correctly', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'cloze_choice',
      stem: '完成句子填空',
      options: [],
      answer_payload: {
        template: '蔡元培提出{{b1}}，并主持了{{b2}}的改革。',
        blanks: [
          { id: 'b1', answer: '五育并举' },
          { id: 'b2', answer: '北京大学' },
        ],
        word_bank: ['五育并举', '北京大学', '干扰词'],
      },
      analysis: '蔡元培提出五育并举，主持北京大学改革。',
      source_meta: MANUAL_SOURCE,
    }

    const view = renderStatefulInteraction(question)
    fireEvent.click(screen.getByRole('button', { name: '五育并举' }))
    fireEvent.click(screen.getByRole('button', { name: '北京大学' }))
    fireEvent.click(screen.getByRole('button', { name: '提交填空' }))

    expect(view.getLatestState().resolved).toBe(true)
    expect(view.getLatestState().correct).toBe(true)
    expect(screen.getByText('答对了')).toBeTruthy()
  })

  it('after submit, shows each pair with the chosen right item; wrong pairs also show the correct answer', () => {
    const question: PalaceQuizQuestionDraft = {
      question_type: 'matching',
      stem: '请将教育家与其主张连线',
      options: [],
      answer_payload: {
        pairs: [
          { left_id: 'L1', left: '蔡元培', right_id: 'R1', right: '五育并举' },
          { left_id: 'L2', left: '陶行知', right_id: 'R2', right: '生活教育' },
        ],
      },
      analysis: '解析',
      source_meta: MANUAL_SOURCE,
    }

    renderStatefulInteraction(question)
    // 故意连错：蔡元培 ↔ 生活教育，陶行知 ↔ 五育并举
    fireEvent.click(screen.getByRole('button', { name: '蔡元培' }))
    fireEvent.click(screen.getByRole('button', { name: '生活教育' }))
    fireEvent.click(screen.getByRole('button', { name: '陶行知' }))
    fireEvent.click(screen.getByRole('button', { name: '五育并举' }))
    fireEvent.click(screen.getByRole('button', { name: '提交连线' }))

    const result = screen.getByTestId('matching-result')
    expect(result.textContent).toContain('蔡元培→生活教育')
    expect(result.textContent).toContain('陶行知→五育并举')
    expect(result.textContent).toContain('正确：五育并举')
    expect(result.textContent).toContain('正确：生活教育')
  })
})
