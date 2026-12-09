import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
      roots: mainWrong,
      docReady: true,
      redo: vi.fn().mockResolvedValue(undefined),
      previewImport: vi.fn(() => null),
      commitImport: vi.fn().mockResolvedValue([]),
      copyPrompt: vi.fn().mockResolvedValue(true),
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
      carryForNextRound: vi.fn(() => emptyRemediationDoc()),
      aiLabel: null,
      refreshJobs: vi.fn().mockResolvedValue(undefined),
      switchMode: vi.fn().mockResolvedValue(true),
      changeModel: vi.fn().mockResolvedValue(undefined),
      aiModelText: null,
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

  it('做题时嵌在刷题流里（不是全屏浮层），列表让位给题目；还没开始做时点结束直接退出', () => {
    const { store, snapshot, buildController } = makeHarness()
    render(
      <RemediationStage controller={buildController(() => undefined)} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    // 和真题一样嵌在中间这一栏：不再盖住顶栏和章节地图；补漏的设置与错题列表让位给题目
    expect(screen.getByTestId('remediation-practice').className).not.toContain('fixed')
    expect(screen.queryByTestId('remediation-chain-browser')).toBeNull()
    // 两道都没做：结束时先问剩下的怎么处理
    fireEvent.click(screen.getByRole('button', { name: /^结束$/ }))
    expect(screen.getByRole('dialog', { name: '结束这次补漏' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /留着，下次接着做/ }))
    expect(screen.queryByTestId('remediation-practice')).toBeNull()
  })

  it('提前结束时可以把剩下的错题先跳过', () => {
    const { store, snapshot, buildController } = makeHarness()
    const controller = buildController(() => undefined)
    render(<RemediationStage controller={controller} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    fireEvent.click(screen.getByRole('button', { name: /^结束$/ }))
    fireEvent.click(screen.getByRole('button', { name: /剩下的先跳过/ }))
    expect(controller.dispose).toHaveBeenCalledWith([101, 102], 'deferred')
    expect(screen.queryByTestId('remediation-practice')).toBeNull()
  })

  it('多选错题后批量处理', () => {
    const { store, snapshot, buildController } = makeHarness()
    const controller = buildController(() => undefined)
    render(<RemediationStage controller={controller} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /多选/ }))
    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    const bar = screen.getByTestId('remediation-select-bar')
    expect(bar.textContent).toContain('已选 2')
    fireEvent.click(within(bar).getByRole('button', { name: '不补了' }))
    expect(controller.dispose).toHaveBeenCalledWith([101, 102], 'let_go')
  })

  it('重来：弹窗写明会去掉几道题，选让 AI 重出', async () => {
    const { store, snapshot, buildController } = makeHarness()
    const controller = buildController(() => undefined)
    render(<RemediationStage controller={controller} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /多选/ }))
    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    fireEvent.click(within(screen.getByTestId('remediation-select-bar')).getByRole('button', { name: '重来' }))
    const dialog = screen.getByRole('dialog', { name: '重来这组补漏题' })
    expect(dialog.textContent).toContain('R1')
    fireEvent.click(within(dialog).getByRole('button', { name: '删掉，让 AI 重出' }))
    await waitFor(() => expect(controller.redo).toHaveBeenCalledWith([101, 102], 'ai'))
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
    const rows = screen.getAllByTestId('remediation-chain-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('民国教育宫')
    expect(rows[0].textContent).toContain('国民政府时期的教育')
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    expect(screen.getByText(/民国教育宫 · 国民政府时期的教育/)).toBeTruthy()
    expect(screen.getByText('补的是这道错题：')).toBeTruthy()
  })
})

describe('RemediationStage AI 问', () => {
  it('补漏列表页和做题时都有「AI 问」按钮，和真题一样对着当前这道补漏题', () => {
    const { store, snapshot, buildController } = makeHarness()
    render(<RemediationStage controller={buildController(() => undefined)} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />)
    const overviewButton = screen.getByTestId('quiz-ai-ask-button')
    expect(overviewButton.hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    expect(screen.getAllByTestId('quiz-ai-ask-button').length).toBeGreaterThan(0)
  })

  it('手机端做补漏题时「AI 问」按钮带文字标签，不再只是一个易被忽略的问号图标', () => {
    const { store, snapshot, buildController } = makeHarness()
    render(<RemediationStage variant="phone" controller={buildController(() => undefined)} store={store} snapshot={snapshot} onBackToMain={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    const askButton = screen.getByTestId('quiz-ai-ask-button')
    expect(askButton.textContent).toContain('AI 问')
  })
})

describe('RemediationStage 后台 AI 生成不打乱当前做题顺序', () => {
  it('做补漏题期间，后台为更靠前错题根或更低级别生成新题时，当前题不跳走且新题只追加到队尾', async () => {
    // 3 道错题根：101（还在后台出题）、102（已有 R1）、103（已有 R2）
    let doc: RemediationDoc = {
      ...emptyRemediationDoc(),
      questions: {
        '-1': {
          question: makeMcq(-1, '已有补漏题-102-R1'),
          level: 1,
          rootId: 102,
          parentId: 102,
          unitId: 'u1',
          palaceId: 1,
          jobId: null,
          createdAt: '2026-12-07T00:00:00Z',
        },
        '-2': {
          question: makeMcq(-2, '已有补漏题-103-R2'),
          level: 2,
          rootId: 103,
          parentId: -99,
          unitId: 'u1',
          palaceId: 1,
          jobId: null,
          createdAt: '2026-12-07T00:01:00Z',
        },
      },
    }
    const mainWrong = [
      { id: 101, unitId: 'u1', palaceId: 1 },
      { id: 102, unitId: 'u1', palaceId: 1 },
      { id: 103, unitId: 'u1', palaceId: 1 },
    ]
    const snapshot = {
      status: 'ready',
      sync: 'idle',
      pendingCount: 0,
      error: null,
      session: {
        round: { round_id: 'r1' },
        map: { units: [{ unit_id: 'u1', title: '国民政府时期的教育', palace_id: 1, question_ids: [101, 102, 103], answered: 3 }], subjects: [] },
        settings: { flow: { auto_schedule: false, batch_unit_ids: [], deferred_unit_ids: [], manual_ratings: {}, wrong_first: false } },
        progress: { question_ids: [101, 102, 103], completed_ids: [101, 102, 103], current_index: 0, states: {} },
      },
      progress: { question_ids: [101, 102, 103], completed_ids: [101, 102, 103], current_index: 0, states: {} },
      questions: new Map<number, PalaceQuizQuestion>([
        [101, makeMcq(101, '原错题101')],
        [102, makeMcq(102, '原错题102')],
        [103, makeMcq(103, '原错题103')],
      ]),
    } as unknown as QuizFlowSnapshot
    const store = { ensureQuestions: vi.fn().mockResolvedValue(undefined) } as unknown as QuizFlowStore

    const buildController = (onChange: () => void): RemediationController => {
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
        roots: mainWrong,
        docReady: true,
        redo: vi.fn().mockResolvedValue(undefined),
        previewImport: vi.fn(() => null),
        commitImport: vi.fn().mockResolvedValue([]),
        copyPrompt: vi.fn().mockResolvedValue(true),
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
        carryForNextRound: vi.fn(() => emptyRemediationDoc()),
        aiLabel: null,
        refreshJobs: vi.fn().mockResolvedValue(undefined),
        switchMode: vi.fn().mockResolvedValue(true),
        changeModel: vi.fn().mockResolvedValue(undefined),
        aiModelText: null,
      }
    }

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

    // 进入补漏并翻到第 2 题（已有补漏题-103-R2）
    fireEvent.click(screen.getByRole('button', { name: '开始补漏' }))
    expect(screen.getByText('已有补漏题-102-R1')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    await waitFor(() => {
      expect(screen.getByText('已有补漏题-103-R2')).toBeTruthy()
    })

    // 模拟后台 AI 第一波完成：为更靠前的 root 101 生成 R1（按旧逻辑会插到第 1 位，把当前题挤走）
    doc = {
      ...doc,
      questions: {
        ...doc.questions,
        '-3': {
          question: makeMcq(-3, '后台新题-101-R1'),
          level: 1,
          rootId: 101,
          parentId: 101,
          unitId: 'u1',
          palaceId: 1,
          jobId: 'job-1',
          createdAt: '2026-12-07T00:02:00Z',
        },
      },
    }
    view.rerender(renderStage())

    // 仍然稳稳停在正在做的第 2 题，且总题数更新为 2 / 3
    expect(screen.getByText('已有补漏题-103-R2')).toBeTruthy()
    expect(screen.getAllByText('2 / 3').length).toBeGreaterThan(0)

    // 模拟后台 AI 第二波完成：又来一道更靠前错题根的 R1
    doc = {
      ...doc,
      questions: {
        ...doc.questions,
        '-4': {
          question: makeMcq(-4, '后台第二波-101-R1'),
          level: 1,
          rootId: 101,
          parentId: 101,
          unitId: 'u1',
          palaceId: 1,
          jobId: 'job-2',
          createdAt: '2026-12-07T00:03:00Z',
        },
      },
    }
    view.rerender(renderStage())

    // 当前题依然不变，且第 1、2、3、4 题严格保持冻结顺序 + 尾部按到达顺序追加
    expect(screen.getByText('已有补漏题-103-R2')).toBeTruthy()
    expect(screen.getAllByText('2 / 4').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /第 1 题/ }))
    expect(screen.getByText('已有补漏题-102-R1')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /第 3 题/ }))
    expect(screen.getByText('后台新题-101-R1')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /第 4 题/ }))
    expect(screen.getByText('后台第二波-101-R1')).toBeTruthy()
  })
})
