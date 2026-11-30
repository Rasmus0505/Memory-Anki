import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QuizLedgerPalaceSection } from './QuizLedgerPalaceSection'
import { PalaceSupplementQuestionsDialog } from './PalaceSupplementQuestionsDialog'
import {
  buildSupplementPalacePrompt,
  DEFAULT_SUPPLEMENT_CONFIG,
  parseSupplementQuestionsJson,
} from './supplementQuestionsModel'
import type { PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

const batchCreateMock = vi.fn()
const requestMock = vi.fn()

vi.mock('@/shared/api/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api/http')>()
  return { ...actual, request: (...args: unknown[]) => requestMock(...args) }
})

vi.mock('@/modules/quiz/domain/quiz-entity/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/quiz/domain/quiz-entity/api')>()
  return {
    ...actual,
    batchCreatePalaceQuizQuestionsApi: (...args: unknown[]) => batchCreateMock(...args),
    getPalaceQuizQuestionsApi: vi.fn().mockResolvedValue({ items: [] }),
  }
})

vi.mock('@/modules/content/public', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/content/public')>()
  return {
    ...actual,
    getPalaceEditorApi: vi.fn().mockResolvedValue({
      palace: { id: 10, title: '第一节 民国初年的教育改革' },
      editor_doc: null,
    }),
  }
})

function makeUnit(overrides: Partial<UnitLiveSnapshot> = {}): UnitLiveSnapshot {
  return {
    unitId: 'u-1',
    cardId: 'c-1',
    palaceId: 10,
    palaceTitle: '第一节 民国初年的教育改革',
    title: '第一节 民国初年的教育改革',
    hasQuestions: true,
    mainTotal: 8,
    mainAnswered: 0,
    mainWrong: 0,
    questionIds: [1, 2, 3],
    wrongQuestionIds: [],
    remediationRound: 0,
    remediationTotal: 0,
    remediationAnswered: 0,
    remediationWrong: 0,
    phase: 'untested',
    disposition: null,
    effectiveRating: null,
    syncedRating: null,
    syncedSource: null,
    ackedSchedule: null,
    canUndoSync: false,
    syncError: null,
    needsSync: false,
    syncState: 'unsynced',
    finalizedBy: null,
    finalizedRound: null,
    ...overrides,
  }
}

function makePalace(units: UnitLiveSnapshot[], overrides: Partial<PalaceLiveSnapshot> = {}): PalaceLiveSnapshot {
  return {
    palaceId: 10,
    title: '第一节 民国初年的教育改革',
    units,
    totalUnitCount: units.length,
    finalizedCount: 0,
    rememberedCount: 0,
    remediatedCount: 0,
    noQuestionCount: 0,
    syncedPassedCount: 0,
    syncedCount: 0,
    unsyncedReadyCount: 0,
    weakCount: 0,
    cleared: false,
    scheduleCleared: false,
    ...overrides,
  }
}

describe('QuizLedgerPalaceSection single-unit collapse', () => {
  it('renders a single-unit palace in one row without duplicating the title', () => {
    const palace = makePalace([makeUnit()])
    const onSupplementPalace = vi.fn()

    render(
      <QuizLedgerPalaceSection
        palace={palace}
        isOpen={true}
        onToggleOpen={() => {}}
        hasScheduleTracking={true}
        isHistory={false}
        disabled={false}
        onSupplementPalace={onSupplementPalace}
      />,
    )

    expect(screen.getAllByText('第一节 民国初年的教育改革')).toHaveLength(1)
    expect(screen.getByText('8 题')).toBeTruthy()
    expect(screen.getByRole('button', { name: '第一节 民国初年的教育改革 宫殿操作' })).toBeTruthy()
  })
})

describe('supplementQuestionsModel', () => {
  it('builds a prompt with difficulty, count, type, extra instruction and existing stems', () => {
    const prompt = buildSupplementPalacePrompt({
      material: {
        palaceId: 10,
        palaceTitle: '第一节 民国初年的教育改革',
        units: [{ unitId: 'u-1', unitTitle: '蔡元培教育方针', outline: '- 五育并举\n- 壬子癸丑学制' }],
        existingQuestions: [
          {
            id: 1,
            palace_id: 10,
            question_type: 'multiple_choice',
            stem: '蔡元培提出五育并举的年份是？',
            options: [],
            answer_payload: {},
            analysis: '',
            source_meta: {},
          } as never,
        ],
      },
      config: {
        ...DEFAULT_SUPPLEMENT_CONFIG,
        difficultyMode: 'L1',
        countMode: 'fixed_total',
        fixedTotalCount: 6,
        typeMode: 'classic_only',
        extraInstruction: '多考人名和学制对比',
      },
    })

    expect(prompt).toContain('L1 基础扫盲')
    expect(prompt).toContain('恰好 6 道')
    expect(prompt).toContain('传统选判')
    expect(prompt).toContain('多考人名和学制对比')
    expect(prompt).toContain('蔡元培提出五育并举的年份是？')
  })

  it('routes multi-palace JSON items to their respective palaceId', () => {
    const p1 = makePalace([makeUnit({ palaceId: 10 })], { palaceId: 10, title: '宫殿一' })
    const p2 = makePalace([makeUnit({ unitId: 'u-2', palaceId: 20, palaceTitle: '宫殿二', title: '宫殿二' })], {
      palaceId: 20,
      title: '宫殿二',
    })
    const raw = JSON.stringify({
      q: [
        { p: 20, u: '宫殿二', tier: 'L2', type: 'single_choice', stem: '测试题干', options: ['甲', '乙', '丙', '丁'], answer: 'A', exp: '解析' },
      ],
    })
    const parsed = parseSupplementQuestionsJson(raw, {
      selectedPalaces: [p1, p2],
      cards: [],
      bindingData: null,
      fallbackPalaceId: 10,
    })

    expect(parsed.items).toHaveLength(1)
    expect(parsed.items[0].palace_id).toBe(20)
    expect(parsed.items[0].remediationMeta.tier).toBe('L2_discriminate')
  })
})

describe('PalaceSupplementQuestionsDialog', () => {
  beforeEach(() => {
    batchCreateMock.mockReset()
    requestMock.mockReset()
    localStorage.clear()
  })

  it('parses pasted JSON, allows preview/import and syncs into current stream by default', async () => {
    const p1 = makePalace([makeUnit()])
    const onImported = vi.fn()
    const onOpenChange = vi.fn()
    batchCreateMock.mockResolvedValueOnce({
      items: [
        {
          id: 999,
          palace_id: 10,
          question_type: 'multiple_choice',
          stem: '新补充的题目',
          options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }],
          answer_payload: { correct_option_ids: ['A'] },
          analysis: '核心解析',
          source_meta: {},
        },
      ],
    })

    render(
      <PalaceSupplementQuestionsDialog
        open={true}
        onOpenChange={onOpenChange}
        palaces={[p1]}
        initialPalaceId={10}
        cards={[]}
        bindingData={null}
        resolveAiConfig={async () => null}
        onOpenAiSettings={() => {}}
        onImported={onImported}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '导入外部 JSON' }))
    fireEvent.change(screen.getByPlaceholderText(/粘贴外部 AI 返回的 JSON/), {
      target: {
        value: JSON.stringify({
          q: [
            {
              p: 10,
              u: '第一节 民国初年的教育改革',
              tier: 'L1',
              type: 'single_choice',
              stem: '新补充的题目',
              options: ['甲', '乙', '丙', '丁'],
              answer: 'A',
              exp: '核心解析',
            },
          ],
        }),
      },
    })
    fireEvent.click(screen.getByRole('button', { name: '解析并预览' }))

    expect(await screen.findByText('新补充的题目')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '确定导入（1）' }))

    await waitFor(() => {
      expect(batchCreateMock).toHaveBeenCalledTimes(1)
      expect(batchCreateMock.mock.calls[0][0]).toBe(10)
      expect(onImported).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ id: 999 })]),
        { addToCurrentStream: true },
      )
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })
})

function supplementProps(palaces = [makePalace([makeUnit()])]) {
  return {
    open: true, onOpenChange: vi.fn(), palaces, initialPalaceId: 10,
    cards: [], bindingData: null, resolveAiConfig: vi.fn(async () => null),
    onOpenAiSettings: vi.fn(), onImported: vi.fn(),
  }
}
function enterSupplementPreview(items: Array<{ p: number; stem: string }>) {
  fireEvent.click(screen.getByRole('button', { name: '导入外部 JSON' }))
  fireEvent.change(screen.getByPlaceholderText(/粘贴外部 AI 返回的 JSON/), {
    target: { value: JSON.stringify({ q: items.map((item) => ({
      ...item, type: 'single_choice', options: ['甲', '乙'], answer: 'A',
    })) }) },
  })
  fireEvent.click(screen.getByRole('button', { name: '解析并预览' }))
}

describe('supplement dialog session safety', () => {
  beforeEach(() => { batchCreateMock.mockReset(); requestMock.mockReset(); localStorage.clear() })

  it('keeps the preview when live palace telemetry changes', () => {
    const props = supplementProps()
    const view = render(<PalaceSupplementQuestionsDialog {...props} />)
    enterSupplementPreview([{ p: 10, stem: '保留中的预览题' }])
    view.rerender(<PalaceSupplementQuestionsDialog {...props} palaces={[{ ...props.palaces[0], finalizedCount: 1 }]} />)
    expect(screen.getByText('保留中的预览题')).toBeTruthy()
    expect(screen.getByRole('button', { name: '确定导入（1）' })).toBeTruthy()
  })

  it('imports successful palace batches once and only retries remaining candidates', async () => {
    const props = supplementProps([
      makePalace([makeUnit()]),
      makePalace([makeUnit({ unitId: 'u-2', palaceId: 20 })], { palaceId: 20, title: '第二宫殿' }),
    ])
    batchCreateMock.mockResolvedValueOnce({ items: [{ id: 901, palace_id: 10 }] })
      .mockRejectedValueOnce(new Error('第二宫殿暂时不可用'))
      .mockResolvedValueOnce({ items: [{ id: 902, palace_id: 20 }] })
    render(<PalaceSupplementQuestionsDialog {...props} />)
    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    enterSupplementPreview([{ p: 10, stem: '第一宫殿新题' }, { p: 20, stem: '第二宫殿新题' }])
    fireEvent.click(screen.getByRole('button', { name: '确定导入（2）' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '确定导入（1）' }).hasAttribute('disabled')).toBe(false))
    expect(screen.queryByText('第一宫殿新题')).toBeNull()
    expect(props.onImported).toHaveBeenCalledTimes(1)
    expect(props.onOpenChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '确定导入（1）' }))
    await waitFor(() => expect(props.onOpenChange).toHaveBeenCalledWith(false))
    expect(batchCreateMock.mock.calls.map(([palaceId]) => palaceId)).toEqual([10, 20, 20])
    expect(props.onImported).toHaveBeenCalledTimes(2)
  })

  it('does not start generation after a pending AI configuration resolves for a closed dialog', async () => {
    let finish!: (value: never) => void
    const pending = new Promise<never>((resolve) => { finish = resolve })
    const props = { ...supplementProps(), resolveAiConfig: vi.fn(() => pending) }
    const view = render(<PalaceSupplementQuestionsDialog {...props} />)
    fireEvent.click(screen.getByRole('button', { name: '内置 AI 生成' }))
    view.rerender(<PalaceSupplementQuestionsDialog {...props} open={false} />)
    await act(async () => { finish({ options: {} } as never); await pending })
    expect(requestMock).not.toHaveBeenCalled()
  })

  it('keeps cancellation from an older generation from clearing a newer in-flight run', async () => {
    const resolvers: Array<(value: never) => void> = []
    requestMock.mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)))
    const props = { ...supplementProps(), resolveAiConfig: vi.fn(async () => ({ options: {} })) }
    render(<PalaceSupplementQuestionsDialog {...props} />)
    fireEvent.click(screen.getByRole('button', { name: '内置 AI 生成' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: /取消 \(0\/1\)/ }))
    fireEvent.click(screen.getByRole('button', { name: '内置 AI 生成' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2))
    await act(async () => { resolvers[0]({ text: JSON.stringify({ q: [{ p: 10, stem: '迟来的题', type: 'true_false', answer: true }] }) } as never) })
    expect(screen.queryByText('迟来的题')).toBeNull()
    expect(screen.getByRole('button', { name: /取消 \(0\/1\)/ })).toBeTruthy()
    await act(async () => { resolvers[1]({ text: JSON.stringify({ q: [{ p: 10, stem: '新请求的题', type: 'true_false', answer: true }] }) } as never) })
    expect(screen.getByText('新请求的题')).toBeTruthy()
  })
})
