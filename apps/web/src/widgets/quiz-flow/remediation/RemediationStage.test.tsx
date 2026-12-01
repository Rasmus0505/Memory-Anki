import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { QuizFlowSnapshot, QuizFlowStore } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { RemediationStage } from './RemediationStage'
import { buildChains, chainSummary, currentBatch, emptyRemediationDoc, type RemediationDoc } from './remediationModel'
import type { RemediationController } from './useRemediationController'

vi.mock('react', async (importOriginal) => await importOriginal())

function makeMcq(id: number, stem: string): PalaceQuizQuestion {
  return {
    id,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem,
    options: [
      { id: 'A', text: `正确选项 ${id}` },
      { id: 'B', text: `干扰选项 ${id}` },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: `解析 ${id}`,
    marked: false,
    attempt_count: 0,
    correct_count: 0,
  } as PalaceQuizQuestion
}

function makeHarness() {
  let doc: RemediationDoc = {
    ...emptyRemediationDoc(),
    questions: {
      '-1': {
        question: makeMcq(-1, '补漏题一'),
        level: 1,
        rootId: 101,
        parentId: 101,
        unitId: 'u1',
        palaceId: 1,
        jobId: null,
        createdAt: '2026-11-30T00:00:00Z',
      },
      '-2': {
        question: makeMcq(-2, '补漏题二'),
        level: 1,
        rootId: 102,
        parentId: 102,
        unitId: 'u1',
        palaceId: 1,
        jobId: null,
        createdAt: '2026-11-30T00:01:00Z',
      },
    },
  }

  const mainWrong = [
    { id: 101, unitId: 'u1', palaceId: 1 },
    { id: 102, unitId: 'u1', palaceId: 1 },
  ]
  const snapshot = {
    status: 'ready',
    sync: 'idle',
    pendingCount: 0,
    error: null,
    session: {
      round: { round_id: 'r1' },
      map: { units: [{ unit_id: 'u1', title: '国民政府时期的教育', palace_id: 1, question_ids: [101, 102], answered: 2 }], subjects: [] },
      settings: { flow: { auto_schedule: false, batch_unit_ids: [], deferred_unit_ids: [], manual_ratings: {}, wrong_first: false } },
      progress: { question_ids: [101, 102], completed_ids: [101, 102], current_index: 0, states: {} },
    },
    progress: { question_ids: [101, 102], completed_ids: [101, 102], current_index: 0, states: {} },
    questions: new Map<number, PalaceQuizQuestion>([
      [101, makeMcq(101, '原错题一')],
      [102, makeMcq(102, '原错题二')],
    ]),
  } as unknown as QuizFlowSnapshot

  const store = {
    ensureQuestions: vi.fn().mockResolvedValue(undefined),
  } as unknown as QuizFlowStore

  function buildController(onChange: () => void): RemediationController {
    const chains = buildChains(doc, mainWrong, [])
    const batch = currentBatch(doc, chains)
    return {
      doc,
      mutate: vi.fn(async (change) => {
        doc = change(doc)
        onChange()
      }),
      changeSettings: vi.fn(),
      jobs: [],
      chains,
      allChains: chains,
      outOfScope: 0,
      scope: null,
      palaceTitle: () => '民国教育宫',
      batch,
      batchChains: batch.chains,
      summary: chainSummary(batch.chains),
      overall: chainSummary(chains),
      activeJobs: [],
      generate: vi.fn().mockResolvedValue(undefined),
      updateState: vi.fn((id, updater) => {
        doc = { ...doc, states: { ...doc.states, [id]: updater(doc.states[id] ?? {}) } }
        onChange()
      }),
      dispose: vi.fn(),
      advanceBatch: vi.fn(),
      carryForNextRound: vi.fn(() => null),
      aiLabel: null,
      refreshJobs: vi.fn().mockResolvedValue(undefined),
    }
  }

  return { store, snapshot, buildController, getDoc: () => doc }
}

describe('RemediationStage', () => {
  it('复用真题题号条并支持快捷键选答与翻页，答完击碎时当前题不消失', async () => {
    const { store, snapshot, buildController } = makeHarness()
    let rerenderSelf: (() => void) | null = null
    const renderStage = () => (
      <RemediationStage
        controller={buildController(() => rerenderSelf?.())}
        store={store}
        snapshot={snapshot}
        onBackToMain={vi.fn()}
      />
    )
    const view = render(renderStage())
    rerenderSelf = () => view.rerender(renderStage())

    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))

    // 复用 NumberStrip 题号条
    expect(screen.getByTestId('quiz-flow-number-strip')).toBeTruthy()
    expect(screen.getByText('补漏题一')).toBeTruthy()

    // 快捷键 1 选中选项 A（答对），击碎后仍停留在当前题可看解析，不跳走
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' })
    await waitFor(() => {
      expect(screen.getByText(/做对了：这一级全部做对时/)).toBeTruthy()
      expect(screen.getByText(/解析 -1/)).toBeTruthy()
    })
    expect(screen.getByText('补漏题一')).toBeTruthy()

    // 快捷键 Space（作答后固定翻页键）正常翻到下一题
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    await waitFor(() => {
      expect(screen.getByText('补漏题二')).toBeTruthy()
    })

    // 快捷键 ArrowLeft 正常翻回上一题
    fireEvent.keyDown(window, { key: 'ArrowLeft', code: 'ArrowLeft' })
    await waitFor(() => {
      expect(screen.getByText('补漏题一')).toBeTruthy()
    })

    // 快捷键 ArrowRight 正常翻到下一题
    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    await waitFor(() => {
      expect(screen.getByText('补漏题二')).toBeTruthy()
    })

    // 点击题号条第 1 题直接跳转
    fireEvent.click(screen.getByRole('button', { name: /第 1 题/ }))
    await waitFor(() => {
      expect(screen.getByText('补漏题一')).toBeTruthy()
    })
  })

  it('做题时铺满整个窗口（浮层），看补漏全貌可退出', () => {
    const { store, snapshot, buildController } = makeHarness()
    render(
      <RemediationStage controller={buildController(() => undefined)} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    // 浮层挂在 body 上，覆盖整个窗口，原来的设置与错题列表不再挤着题目
    expect(screen.getByTestId('remediation-practice').className).toContain('fixed inset-0')
    fireEvent.click(screen.getByRole('button', { name: /看补漏全貌/ }))
    expect(screen.queryByTestId('remediation-practice')).toBeNull()
  })

  it('Backspace 删除当前补漏题，之后的题照常做', async () => {
    const { store, snapshot, buildController, getDoc } = makeHarness()
    let rerenderSelf: (() => void) | null = null
    const renderStage = () => (
      <RemediationStage controller={buildController(() => rerenderSelf?.())} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />
    )
    const view = render(renderStage())
    rerenderSelf = () => view.rerender(renderStage())
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    fireEvent.keyDown(window, { key: 'Backspace', code: 'Backspace' })
    await waitFor(() => {
      expect(getDoc().questions['-1']).toBeUndefined()
    })
    expect(getDoc().questions['-2']).toBeDefined()
    expect(screen.getByText('补漏题二')).toBeTruthy()
  })

  it('↑ 标记当前补漏题，再按一次取消', async () => {
    const { store, snapshot, buildController, getDoc } = makeHarness()
    let rerenderSelf: (() => void) | null = null
    const renderStage = () => (
      <RemediationStage controller={buildController(() => rerenderSelf?.())} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />
    )
    const view = render(renderStage())
    rerenderSelf = () => view.rerender(renderStage())
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
    await waitFor(() => {
      expect(getDoc().questions['-1'].question.marked).toBe(true)
    })
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
    await waitFor(() => {
      expect(getDoc().questions['-1'].question.marked).toBe(false)
    })
  })
})

describe('RemediationStage 补的是哪里', () => {
  it('错题按宫殿分组，做题时题头写明宫殿与单元、补的是哪道错题', () => {
    const { store, snapshot, buildController } = makeHarness()
    render(<RemediationStage controller={buildController(() => undefined)} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />)
    const group = screen.getByTestId('remediation-palace-group')
    expect(group.textContent).toContain('民国教育宫')
    expect(group.textContent).toContain('2 道')
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    expect(screen.getByText('民国教育宫 · 国民政府时期的教育')).toBeTruthy()
    expect(screen.getByText('补的是这道错题：')).toBeTruthy()
  })
})
