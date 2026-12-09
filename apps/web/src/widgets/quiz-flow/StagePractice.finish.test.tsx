import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { StagePractice } from './StagePractice'

function mkQuestion(id: number): PalaceQuizQuestion {
  return {
    id,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem: `测试题 ${id}`,
    options: [{ id: 'A', text: '选项甲' }, { id: 'B', text: '选项乙' }],
    answer_payload: { correct_option_id: 'A' },
    analysis: '解析',
    marked: false,
    sort_order: id,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    created_at: null,
    updated_at: null,
  } as PalaceQuizQuestion
}

describe('StagePractice 未完成时点底部完成按钮', () => {
  it('还有未完成题目时跳到第一道未完成题，不触发结算完成回调', () => {
    const questions = [mkQuestion(1), mkQuestion(2)]
    const states = [
      undefined, // 第 1 题未完成
      { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] }, // 当前在第 2 题且已完成
    ]
    const onJump = vi.fn()
    const onFinish = vi.fn()

    render(
      <StagePractice
        variant="desktop"
        flavor="remediation"
        question={questions[1]}
        state={states[1]}
        questionAt={(i) => questions[i]}
        stateAt={(i) => states[i]}
        count={2}
        cursor={1}
        direction={0}
        backLabel="结束"
        backTitle="结束"
        onBack={vi.fn()}
        progressText="1 / 2"
        context="测试宫殿"
        aiPalace={{ id: 1, title: '测试宫殿' }}
        comboScopeKey="test"
        finish={{ label: '做完了', onClick: onFinish }}
        fontScalePercent={100}
        interactionRef={createRef<HTMLDivElement>()}
        editing={false}
        onEdit={undefined}
        onCancelEdit={vi.fn()}
        onSaveEdit={vi.fn()}
        onStateChange={vi.fn()}
        onJump={onJump}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onToggleMark={vi.fn()}
        onDelete={vi.fn()}
        onReset={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /去未完成（剩 1 题）/ }))
    expect(onJump).toHaveBeenCalledWith(0)
    expect(onFinish).not.toHaveBeenCalled()
  })

  it('全部题目已完成时才触发完成回调', () => {
    const questions = [mkQuestion(1), mkQuestion(2)]
    const states = [
      { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] },
      { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] },
    ]
    const onJump = vi.fn()
    const onFinish = vi.fn()

    render(
      <StagePractice
        variant="desktop"
        flavor="remediation"
        question={questions[1]}
        state={states[1]}
        questionAt={(i) => questions[i]}
        stateAt={(i) => states[i]}
        count={2}
        cursor={1}
        direction={0}
        backLabel="结束"
        backTitle="结束"
        onBack={vi.fn()}
        progressText="2 / 2"
        context="测试宫殿"
        aiPalace={{ id: 1, title: '测试宫殿' }}
        comboScopeKey="test"
        finish={{ label: '做完了', onClick: onFinish }}
        fontScalePercent={100}
        interactionRef={createRef<HTMLDivElement>()}
        editing={false}
        onEdit={undefined}
        onCancelEdit={vi.fn()}
        onSaveEdit={vi.fn()}
        onStateChange={vi.fn()}
        onJump={onJump}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onToggleMark={vi.fn()}
        onDelete={vi.fn()}
        onReset={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /做完了/ }))
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(onJump).not.toHaveBeenCalled()
  })

  it('手机补漏页还有未完成题时点底部按钮跳到未完成题，不触发结算回调', () => {
    const questions = [mkQuestion(1), mkQuestion(2)]
    const states = [
      undefined,
      { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] },
    ]
    const onJump = vi.fn()
    const onFinish = vi.fn()

    render(
      <StagePractice
        variant="phone"
        flavor="remediation"
        question={questions[1]}
        state={states[1]}
        questionAt={(i) => questions[i]}
        stateAt={(i) => states[i]}
        count={2}
        cursor={1}
        direction={0}
        backLabel="结束"
        backTitle="结束"
        onBack={vi.fn()}
        progressText="2 / 2"
        context="测试宫殿"
        aiPalace={{ id: 1, title: '测试宫殿' }}
        comboScopeKey="test"
        finish={{ label: '做完了，看下一步', onClick: onFinish }}
        fontScalePercent={100}
        interactionRef={createRef<HTMLDivElement>()}
        editing={false}
        onEdit={undefined}
        onCancelEdit={vi.fn()}
        onSaveEdit={vi.fn()}
        onStateChange={vi.fn()}
        onJump={onJump}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onToggleMark={vi.fn()}
        onDelete={vi.fn()}
        onReset={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /去未完成（剩 1 题）/ }))
    expect(onJump).toHaveBeenCalledWith(0)
    expect(onFinish).not.toHaveBeenCalled()
  })
})
