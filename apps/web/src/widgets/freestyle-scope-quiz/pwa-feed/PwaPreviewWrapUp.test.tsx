import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { MemoryRouter } from 'react-router-dom'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import { PwaPreviewSwipePanel, PwaRemediationSwipePanel, type PwaPreviewDeckProps, type PwaRemediationDeckProps } from './PwaStagePanels'

const item = {
  id: 9001,
  palace_id: 1,
  question_type: 'multiple_choice',
  stem: '预习题：工作记忆容量大约是多少？',
  options: [{ id: 'A', text: '7±2 组块' }, { id: 'B', text: '100 组块' }],
  answer_payload: { correct_option_id: 'A' },
  analysis: '米勒定律。',
  marked: false,
  attempt_count: 0,
  correct_count: 0,
  remediationMeta: { unitId: 'u1', palaceId: 1, round: 1, tier: 'R1', derivedFromQuestionId: null, savedQuestionId: null },
} as unknown as RemediationQuestionItem

describe('手机预习做完', () => {
  it('最后一题点「完成」先出预习小结，不自动跳真题', () => {
    const onEnterMainExam = vi.fn()
    const onPreviewNextSection = vi.fn()
    const deck: PwaPreviewDeckProps = {
      items: [item],
      states: { 9001: { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] } },
      activeIndex: 0,
      collectingId: null,
      importOpen: false,
      onImportOpenChange: vi.fn(),
      onSelectIndex: vi.fn(),
      onUpdateState: vi.fn(),
      onCollectItem: vi.fn(),
      onEnterMainExam,
      selectedUnitIds: ['u1'],
      nextSectionTitle: '第四节',
      onPreviewNextSection,
      unitTitleById: () => '第三节',
    }
    render(
      <MemoryRouter>
        <PwaPreviewSwipePanel
          previewDeck={deck}
          currentItem={item}
          currentState={deck.states[9001]}
          answeredCount={1}
          direction={0}
          fontScalePercent={100}
          fallbackInteractionRef={createRef<HTMLDivElement>()}
          comboScopeKey="t"
          onSaveEdit={vi.fn() as never}
          onCancelEdit={vi.fn()}
          getDurationMs={() => null}
          onMoveBy={vi.fn()}
          onSelectMain={vi.fn()}
        />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /完成/ }))
    expect(onEnterMainExam).not.toHaveBeenCalled()
    expect(screen.getByTestId('preview-wrap-up')).toBeTruthy()
    expect(screen.getByText('第三节')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /预习下一节 · 第四节/ }))
    expect(onPreviewNextSection).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('preview-wrap-up')).toBeNull()
  })

  it('预习页还有未完成题时点底部按钮跳去未完成，不弹预习小结', () => {
    const item2 = { ...item, id: 9002, stem: '第二道预习题' } as unknown as RemediationQuestionItem
    const onSelectIndex = vi.fn()
    const deck: PwaPreviewDeckProps = {
      items: [item, item2],
      states: { 9002: { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] } },
      activeIndex: 1,
      collectingId: null,
      importOpen: false,
      onImportOpenChange: vi.fn(),
      onSelectIndex,
      onUpdateState: vi.fn(),
      onCollectItem: vi.fn(),
      selectedUnitIds: ['u1'],
    }
    render(
      <MemoryRouter>
        <PwaPreviewSwipePanel
          previewDeck={deck}
          currentItem={item2}
          currentState={deck.states[9002]}
          answeredCount={1}
          direction={0}
          fontScalePercent={100}
          fallbackInteractionRef={createRef<HTMLDivElement>()}
          comboScopeKey="t-preview-open"
          onSaveEdit={vi.fn() as never}
          onCancelEdit={vi.fn()}
          getDurationMs={() => null}
          onMoveBy={vi.fn()}
          onSelectMain={vi.fn()}
        />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /去未完成（剩 1 题）/ }))
    expect(onSelectIndex).toHaveBeenCalledWith(0)
    expect(screen.queryByTestId('preview-wrap-up')).toBeNull()
  })

  it('手机补漏页还有未完成题时点底部按钮跳去未完成，不进入下一轮或退出', () => {
    const item2 = { ...item, id: 9002, stem: '第二道补漏题' } as unknown as RemediationQuestionItem
    const onSelectIndex = vi.fn()
    const onStartNextRound = vi.fn()
    const onSelectMain = vi.fn()
    const remediationDeck: PwaRemediationDeckProps = {
      rounds: [],
      currentRound: null,
      activeRoundNumber: 1,
      activeIndex: 1,
      collectingId: null,
      importOpen: false,
      onImportOpenChange: vi.fn(),
      onSelectTrack: vi.fn(),
      onSelectRound: vi.fn(),
      onSelectIndex,
      onUpdateState: vi.fn(),
      onCollectItem: vi.fn(),
      onStartNextRound,
    }
    const states = { 9002: { resolved: true, correct: true, selectedOptionId: 'A', selectedOptionIds: ['A'] } }
    render(
      <MemoryRouter>
        <PwaRemediationSwipePanel
          remediationDeck={remediationDeck}
          items={[item, item2]}
          states={states}
          currentItem={item2}
          currentState={states[9002]}
          wrongCount={0}
          roundFinished={false}
          direction={0}
          fontScalePercent={100}
          fallbackInteractionRef={createRef<HTMLDivElement>()}
          comboScopeKey="t-rem-open"
          activeReceipt={null}
          diagnosisEntries={[]}
          onSaveEdit={vi.fn() as never}
          onCancelEdit={vi.fn()}
          getDurationMs={() => null}
          onMoveBy={vi.fn()}
          onSelectMain={onSelectMain}
        />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /去未完成（剩 1 题）/ }))
    expect(onSelectIndex).toHaveBeenCalledWith(0)
    expect(onStartNextRound).not.toHaveBeenCalled()
    expect(onSelectMain).not.toHaveBeenCalled()
  })
})
