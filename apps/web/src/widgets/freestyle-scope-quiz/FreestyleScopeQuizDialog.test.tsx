// Must be imported before the widget: it registers the `vi.mock` calls for the
// dialog's module boundaries, and ESM imports run in source order.
import {
  deletePalaceQuizQuestionApiMock,
  ensureFreestyleOverlayQuizApiMock,
  getPalaceEditorApiMock,
  getPalaceQuizQuestionsByIdsApiMock,
  listQuestionNodeBindingsApiMock,
  progressFreestyleOverlayQuizApiMock,
} from './FreestyleScopeQuizDialog.mocks'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearQuizSessionProgress, readQuizSessionState } from '@/modules/quiz/public'
import { FreestyleScopeQuizDialog } from './FreestyleScopeQuizDialog'
import {
  buildScopeQuizProps,
  renderScopeQuizDialog,
} from './FreestyleScopeQuizDialog.testHelpers'

describe('FreestyleScopeQuizDialog', () => {
  beforeEach(() => {
    clearQuizSessionProgress()
    vi.clearAllMocks()
    progressFreestyleOverlayQuizApiMock.mockResolvedValue({} as never)
    deletePalaceQuizQuestionApiMock.mockResolvedValue({ ok: true })
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 2,
      plan: {
        overlay_quiz: {
          question_ids: [],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 0,
          kind_counts: { objective: 0, subjective: 0 },
        },
      },
    } as never)
  })

  it('returns from history without reloading or replacing the current setup', async () => {
    localStorage.setItem('memory_anki.freestyle_quiz_archive.v1', JSON.stringify([{
      id: 'historic', roundId: 'old-round', settledAt: 1000,
      palaceTitles: ['历史教育'], mainTotal: 0, mainAnswered: 0, mainWrongInitial: 0,
      aiRemediationRoundsDone: 0, unitSummary: { directPassed: 0, remediatedPassed: 0, stillWeak: 0, pending: 0 },
      wrongItems: [], status: 'incomplete', snapshot: { questions: [], questionStates: {}, currentIndex: 0 },
    }]))
    const onRoundSync = vi.fn()
    renderScopeQuizDialog({ presentation: 'page', onRoundSync })
    await waitFor(() => expect(ensureFreestyleOverlayQuizApiMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: '历史' }))
    fireEvent.click(await screen.findByRole('button', { name: '历史教育' }))
    expect(await screen.findByRole('button', { name: '历史题目' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '返回当前练习' })).toBeNull()
    const rail = screen.getAllByTestId('quiz-palace-ledger-rail').at(-1)!
    expect(rail).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'AI攻坚' }))
    expect(screen.getByRole('button', { name: 'AI攻坚' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByTestId('quiz-palace-ledger-rail').at(-1)).toBe(rail)
    fireEvent.click(screen.getByRole('button', { name: '历史题目' }))
    fireEvent.click(screen.getAllByRole('button', { name: '切换历史' }).at(-1)!)
    fireEvent.click(await screen.findByRole('button', { name: /返回当前练习/ }))
    expect(screen.getByRole('button', { name: '做题配置' })).toBeTruthy()
    expect(ensureFreestyleOverlayQuizApiMock).toHaveBeenCalledTimes(1)
    expect(onRoundSync).toHaveBeenCalledTimes(1)
    localStorage.removeItem('memory_anki.freestyle_quiz_archive.v1')
  })

  it('opens history and settings from the empty round without requiring settlement actions', async () => {
    renderScopeQuizDialog({ presentation: 'page' })
    await screen.findByText('当前做题范围内没有题目')
    fireEvent.click(screen.getByRole('button', { name: '历史记录与错题' }))
    expect(await screen.findByRole('heading', { name: '历史战绩与错题' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('heading', { name: '历史战绩与错题' })).toBeNull())
    expect(ensureFreestyleOverlayQuizApiMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '调整做题设置' }))
    expect(await screen.findByRole('radio', { name: /跨宫殿乱序/ })).toBeTruthy()
  })

  it('toggles wrong-answer priority from the quiz header', async () => {
    renderScopeQuizDialog()
    const toggle = await screen.findByRole('button', { name: '错题优先' })
    const before = toggle.getAttribute('aria-pressed')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).not.toBe(before)
  })

  it('shows a calm retry instead of the write-lock diagnostic when ensure is busy', async () => {
    const busy = Object.assign(new Error('数据正在写入中，请稍候重试。\n操作：同步刷题流会话'), { status: 503 })
    ensureFreestyleOverlayQuizApiMock.mockRejectedValue(busy)
    renderScopeQuizDialog({ roundReviewPalaceCount: 1 })
    expect(await screen.findByText('做题还在同步，请再点一次。')).toBeTruthy()
    expect(screen.queryByText(/HTTP 状态/)).toBeNull()
    expect(screen.getByRole('button', { name: '再试一次' })).toBeTruthy()
  })

  it('retries a picker replan conflict before loading questions from the new scope', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValueOnce({
      round_id: 'round-1',
      plan_version: 7,
      conflict: true,
      plan: { overlay_quiz: { question_ids: [99] } },
    } as never)
    renderScopeQuizDialog({ roundReviewPalaceCount: 1 })
    await waitFor(() => expect(ensureFreestyleOverlayQuizApiMock).toHaveBeenCalledTimes(2))
    expect(ensureFreestyleOverlayQuizApiMock.mock.calls[1][1].expected_version).toBe(7)
    expect(getPalaceQuizQuestionsByIdsApiMock).not.toHaveBeenCalled()
  })
  it('asks for palace order before the first session', async () => {
    const onConfirmSetup = vi.fn()
    renderScopeQuizDialog({ setupDone: false, onConfirmSetup })

    expect(screen.getByTestId('freestyle-scope-quiz-dialog')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /跨宫殿乱序/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /一个宫殿刷完再换/ }))
    const start = await screen.findByRole('button', { name: '开始做题' })
    await waitFor(() => expect((start as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(start)
    expect(onConfirmSetup).toHaveBeenCalledWith({
      quizScope: 'single_palace_random',
      overlayQuestionRange: 'round_units',
      overlayQuestionKinds: ['objective', 'subjective'],
      overlayTypeOrder: 'interleave',
      overlayTypePalaceNesting: 'palace_then_type',
      overlayRatingInherit: 'lowest_reviewed',
      overlayIncludeAiQuestions: false,
    })
  })
  it('switches the 做题 range between round units and the whole palace', async () => {
    const onConfirmSetup = vi.fn()
    renderScopeQuizDialog({ setupDone: false, onConfirmSetup })

    fireEvent.click(screen.getByRole('radio', { name: /整个宫殿/ }))
    await waitFor(() => expect(ensureFreestyleOverlayQuizApiMock).toHaveBeenCalledWith(
      'round-1',
      expect.objectContaining({
        config: expect.objectContaining({ overlay_question_range: 'whole_palace' }),
      }),
    ))
    const start = await screen.findByRole('button', { name: '开始做题' })
    await waitFor(() => expect((start as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(start)
    expect(onConfirmSetup).toHaveBeenCalledWith(
      expect.objectContaining({ overlayQuestionRange: 'whole_palace' }),
    )
  })
  it('shows kind checkboxes and nesting only for the selected combination', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 2,
      plan: {
        overlay_quiz: {
          question_ids: [],
          kind_counts: { objective: 4, subjective: 2 },
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          current_index: 0,
          completed_ids: [],
          states: {},
          limit_reached: false,
          candidate_count: 6,
        },
      },
    } as never)
    const onConfirmSetup = vi.fn()
    renderScopeQuizDialog({ setupDone: false, onConfirmSetup })

    const objective = await screen.findByRole('checkbox', { name: '客观（4）' })
    const subjective = screen.getByRole('checkbox', { name: '主观（2）' })
    expect((objective as HTMLInputElement).checked).toBe(true)
    expect((subjective as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('radio', { name: /混合插入/ })).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /这座宫殿两类都刷完再换/ })).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /一个宫殿刷完再换/ }))
    fireEvent.click(screen.getByRole('radio', { name: /先客观后主观/ }))
    expect(screen.getByRole('radio', { name: /这座宫殿两类都刷完再换/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /先刷完所有宫殿的一类/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: '主观（2）' }))
    expect(screen.queryByRole('radio', { name: /先客观后主观/ })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: '客观（4）' }))
    expect((screen.getByRole('checkbox', { name: '客观（4）' }) as HTMLInputElement).checked).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '开始做题' }))
    expect(onConfirmSetup).toHaveBeenCalledWith({
      quizScope: 'single_palace_random',
      overlayQuestionRange: 'round_units',
      overlayQuestionKinds: ['objective'],
      overlayTypeOrder: 'objective_then_subjective',
      overlayTypePalaceNesting: 'type_then_palace',
      overlayRatingInherit: 'lowest_reviewed',
      overlayIncludeAiQuestions: false,
    })
  })
  it('opens palace lookup centered on the current question binding', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 1,
      plan: {
        overlay_quiz: {
          question_ids: [42],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 1,
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [
        {
          id: 42,
          palace_id: 7,
          sort_order: 0,
          correct_count: 16,
          incorrect_count: 13,
          attempt_count: 29,
          question_type: 'multiple_choice',
          stem: '本题绑定节点',
          options: [{ id: 'A', text: 'A' }],
          answer_payload: { correct_option_id: 'A' },
          analysis: '',
          source_meta: {},
          created_at: null,
          updated_at: null,
        },
      ],
      item_count: 1,
    } as never)
    listQuestionNodeBindingsApiMock.mockResolvedValue({
      question_id: 42,
      items: [{ question_id: 42, node_uid: 'bound-9', palace_id: 7, target_palace_id: 7 }],
      item_count: 1,
    })

    renderScopeQuizDialog()

    expect(await screen.findByRole('button', { name: '查看宫殿' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '查看宫殿' }))
    await waitFor(() => {
      const lookup = screen.getByTestId('palace-memory-lookup')
      expect(lookup.getAttribute('data-palace-id')).toBe('7')
      expect(lookup.getAttribute('data-focus-node')).toBe('bound-9')
    })
  })
  it('copies the question palace mind map as a plain-text outline', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 1,
      plan: {
        overlay_quiz: {
          question_ids: [42],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 1,
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [
        {
          id: 42,
          palace_id: 7,
          sort_order: 0,
          correct_count: 16,
          incorrect_count: 13,
          attempt_count: 29,
          question_type: 'multiple_choice',
          stem: '本题绑定节点',
          options: [{ id: 'A', text: 'A' }],
          answer_payload: { correct_option_id: 'A' },
          analysis: '',
          source_meta: {},
          created_at: null,
          updated_at: null,
        },
      ],
      item_count: 1,
    } as never)
    getPalaceEditorApiMock.mockResolvedValue({
      palace: { id: 7, title: '第一节新教育运动' },
      editor_doc: {
        root: {
          data: { text: '第一节新教育运动' },
          children: [{ data: { text: '新教育运动', note: '19世纪末欧美' }, children: [] }],
        },
      },
      editor_config: {},
      editor_local_config: {},
      lang: 'zh',
    } as never)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })

    renderScopeQuizDialog()

    const [more] = await screen.findAllByRole('button', { name: '更多操作' })
    await act(async () => {
      fireEvent.keyDown(more, { key: ' ' })
    })
    const copyOutline = await screen.findByRole('menuitem', { name: '复制导图' })
    await act(async () => {
      fireEvent.click(copyOutline)
    })

    await waitFor(() => {
      expect(getPalaceEditorApiMock).toHaveBeenCalledWith(7)
      expect(writeText).toHaveBeenCalled()
    })
    expect(writeText.mock.calls.at(-1)?.[0]).toBe([
      '- 第一节新教育运动',
      '  - 新教育运动',
      '    备注：19世纪末欧美',
    ].join('\n'))
  })
  it('shows historical attempt stats left of the question type badge', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 1,
      plan: {
        overlay_quiz: {
          question_ids: [42],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 1,
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [
        {
          id: 42,
          palace_id: 7,
          sort_order: 0,
          correct_count: 16,
          incorrect_count: 13,
          attempt_count: 29,
          question_type: 'multiple_choice',
          stem: '本题绑定节点',
          options: [{ id: 'A', text: 'A' }],
          answer_payload: { correct_option_id: 'A' },
          analysis: '',
          source_meta: {},
          created_at: null,
          updated_at: null,
        },
      ],
      item_count: 1,
    } as never)

    renderScopeQuizDialog()

    const stats = await screen.findByTestId('quiz-attempt-stats')
    const typeBadge = screen.getByText('选择题')
    expect(stats.textContent).toBe('16/29')
    expect(
      stats.compareDocumentPosition(typeBadge) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('pages the question index twenty at a time', async () => {
    const questionIds = Array.from({ length: 21 }, (_, index) => index + 1)
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 1,
      plan: {
        overlay_quiz: {
          question_ids: questionIds,
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 21,
          // Scope-list rendering is covered by OverlayQuizScopeList.test.tsx;
          // this only needs the palace name for the header.
          scope_palaces: {
            scheduled_count: 1,
            in_pool_count: 1,
            question_count: 21,
            palaces: [{
              palace_id: 7, title: '第一节英国近代教育', question_count: 21,
              objective: 21, subjective: 0, in_pool: true, reason: '' as const,
            }],
          },
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: questionIds.map((id) => ({
        id,
        palace_id: 7,
        sort_order: id,
        correct_count: 0,
        incorrect_count: 0,
        attempt_count: 0,
        question_type: 'multiple_choice',
        stem: `第 ${id} 题干`,
        options: [{ id: 'A', text: 'A' }],
        answer_payload: { correct_option_id: 'A' },
        analysis: '',
        source_meta: {},
        created_at: null,
        updated_at: null,
      })),
      item_count: 21,
    } as never)

    renderScopeQuizDialog()

    expect(await screen.findByRole('button', { name: '1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '20' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '21' })).toBeNull()
    expect(screen.getByText('第 1/2 页 · 已完成 0 / 21 题')).toBeTruthy()
    // The palace is named, not shown as a bare id: 「宫殿 7」 was unreadable
    // mid-session and disagreed with the name on the card and in the scope list.
    expect(screen.getAllByText('第一节英国近代教育').length).toBeGreaterThan(0)
    expect(screen.getByTestId('quiz-palace-ledger-rail').textContent).toContain('第一节英国近代教育')
    expect(screen.queryByText('宫殿 7')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    expect(screen.getByRole('button', { name: '21' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '1' })).toBeNull()
  })

  it('restores answered progress and index from overlay_quiz after reopen', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 4,
      version: 4,
      plan: {
        overlay_quiz: {
          question_ids: [11, 12, 13],
          current_index: 2,
          completed_ids: [11, 12],
          states: {
            11: { resolved: true, correct: true, selectedOptionId: 'A' },
            12: { resolved: true, correct: false, selectedOptionId: 'B' },
          },
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 3,
          question_palace_ids: { 11: 7, 12: 7, 13: 7 },
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [11, 12, 13].map((id) => ({
        id,
        palace_id: 7,
        sort_order: id,
        correct_count: 0,
        incorrect_count: 0,
        attempt_count: 0,
        question_type: 'multiple_choice',
        stem: `第 ${id} 题干`,
        options: [{ id: 'A', text: 'A' }, { id: 'B', text: 'B' }],
        answer_payload: { correct_option_id: 'A' },
        analysis: '',
        source_meta: {},
        created_at: null,
        updated_at: null,
      })),
      item_count: 3,
    } as never)

    renderScopeQuizDialog()

    expect(await screen.findByText(/已完成 2 \/ 3 题/)).toBeTruthy()
    expect(screen.getByText(/已答 2 \/ 3/)).toBeTruthy()
  })

  it('puts 清除进度 to the right of 查看宫殿 and clears overlay answers', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 4,
      version: 4,
      plan: {
        overlay_quiz: {
          question_ids: [11, 12, 13],
          current_index: 0,
          completed_ids: [11, 12],
          states: {
            11: { resolved: true, correct: true, selectedOptionId: 'A' },
            12: { resolved: true, correct: false, selectedOptionId: 'B' },
          },
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 3,
          question_palace_ids: { 11: 7, 12: 7, 13: 7 },
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [11, 12, 13].map((id) => ({
        id,
        palace_id: 7,
        sort_order: id,
        correct_count: 3,
        incorrect_count: 1,
        attempt_count: 4,
        question_type: 'multiple_choice',
        stem: `第 ${id} 题干`,
        options: [{ id: 'A', text: 'A' }, { id: 'B', text: 'B' }],
        answer_payload: { correct_option_id: 'A' },
        analysis: '',
        source_meta: {},
        created_at: null,
        updated_at: null,
      })),
      item_count: 3,
    } as never)

    renderScopeQuizDialog()

    expect(await screen.findByText(/已答 2 \/ 3/)).toBeTruthy()
    const lookup = screen.getByRole('button', { name: '查看宫殿' })
    const clear = screen.getByRole('button', { name: '清除进度' })
    expect(lookup.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(clear)
    expect(screen.getByRole('radio', { name: '当前宫殿' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: '全部宫殿' })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: '全部宫殿' }))
    fireEvent.click(screen.getByRole('button', { name: '清除' }))

    expect(screen.getByText(/已答 0 \/ 3/)).toBeTruthy()
    expect(readQuizSessionState(11)).toEqual({})
    expect(readQuizSessionState(12)).toEqual({})
    await waitFor(() => {
      expect(progressFreestyleOverlayQuizApiMock).toHaveBeenCalledWith(
        'round-1',
        expect.objectContaining({
          completed_ids: [],
          states: {},
        }),
      )
    })
    expect(screen.getByText('3/4')).toBeTruthy()
  })

  it('deletes the current question and re-ensures the overlay to drop the dead id', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 1,
      version: 1,
      plan: {
        overlay_quiz: {
          question_ids: [42, 43],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 2,
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [42, 43].map((id) => ({
        id,
        palace_id: 7,
        sort_order: id,
        correct_count: 0,
        incorrect_count: 0,
        attempt_count: 0,
        question_type: 'multiple_choice',
        stem: `第 ${id} 题干`,
        options: [{ id: 'A', text: 'A' }],
        answer_payload: { correct_option_id: 'A' },
        analysis: '',
        source_meta: {},
        created_at: null,
        updated_at: null,
      })),
      item_count: 2,
    } as never)

    renderScopeQuizDialog()

    expect(await screen.findByText('第 42 题干')).toBeTruthy()
    ensureFreestyleOverlayQuizApiMock.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '删除本题' }))

    await waitFor(() => {
      expect(deletePalaceQuizQuestionApiMock).toHaveBeenCalledWith(42)
      expect(screen.getByText('第 43 题干')).toBeTruthy()
      expect(screen.queryByText('第 42 题干')).toBeNull()
      // progress_overlay_quiz never rewrites question_ids, so the round must be
      // re-ensured to drop the deleted id.
      expect(ensureFreestyleOverlayQuizApiMock).toHaveBeenCalled()
    })
  })

  it('drops a question the server already deleted and ignores a later reload of that id', async () => {
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-1',
      plan_version: 1,
      version: 1,
      plan: {
        overlay_quiz: {
          question_ids: [42, 43],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 2,
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [42, 43].map((id) => ({
        id,
        palace_id: 7,
        sort_order: id,
        correct_count: 0,
        incorrect_count: 0,
        attempt_count: 0,
        question_type: 'multiple_choice',
        stem: `第 ${id} 题干`,
        options: [{ id: 'A', text: 'A' }],
        answer_payload: { correct_option_id: 'A' },
        analysis: '',
        source_meta: {},
        created_at: null,
        updated_at: null,
      })),
      item_count: 2,
    } as never)
    deletePalaceQuizQuestionApiMock.mockRejectedValue(new Error('题目不存在。'))
    const toastModule = await import('@/shared/feedback/toast')
    const errorSpy = vi.spyOn(toastModule.toast, 'error').mockImplementation(() => undefined)

    const view = renderScopeQuizDialog()

    expect(await screen.findByText('第 42 题干')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '删除本题' }))
    await waitFor(() => {
      expect(screen.queryByText('第 42 题干')).toBeNull()
      expect(screen.getByText('第 43 题干')).toBeTruthy()
    })
    expect(errorSpy).not.toHaveBeenCalled()

    view.rerender(
      <MemoryRouter>
        <FreestyleScopeQuizDialog {...buildScopeQuizProps({ roundId: 'round-2', planVersion: 2 })} />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByText('第 43 题干')).toBeTruthy()
    })
    expect(screen.queryByText('第 42 题干')).toBeNull()
    errorSpy.mockRestore()
  })

  it('keeps header title and palace lookup synced to preview track instead of main track palace', async () => {
    const roundId = 'round-preview-sync'
    listQuestionNodeBindingsApiMock.mockResolvedValue({
      items: [{ question_id: 101, palace_id: 10, node_uid: 'node-minguo' }],
    } as never)
    localStorage.setItem(
      `memory_anki.freestyle_remediation.v1:${roundId}`,
      JSON.stringify({
        rounds: [],
        activeRoundNumber: 1,
        activeIndex: 0,
        activeTrack: 'preview',
        previewSession: {
          items: [{
            id: -501,
            palace_id: 42,
            sort_order: 1,
            correct_count: 0,
            incorrect_count: 0,
            attempt_count: 0,
            question_type: 'true_false',
            stem: '皮亚杰认为形式运算阶段能进行假设演绎推理。',
            options: [
              { id: 'true', text: '正确' },
              { id: 'false', text: '错误' },
            ],
            answer_payload: { correct_option_id: 'true' },
            analysis: '形式运算阶段特征。',
            source_meta: { source_kind: 'external_ai_remediation' },
            created_at: null,
            updated_at: null,
            remediationMeta: {
              round: 1,
              tier: 'L1_anchor',
              derivedFromQuestionId: null,
              targetNodeId: 'node-piaget',
              unitId: 'quiz-palace:42',
              cardId: '',
              palaceId: 42,
              trapNote: '',
              promptStrategy: 'anchor_breakdown',
              savedQuestionId: null,
              coveredNodes: ['形式运算阶段'],
              isPreview: true,
            },
          }],
          states: {},
          activeIndex: 0,
          selectedUnitIds: ['quiz-palace:42'],
          unitNodes: { 'quiz-palace:42': ['具体运算阶段', '形式运算阶段'] },
          coveredByUnit: { 'quiz-palace:42': ['形式运算阶段'] },
        },
      }),
    )

    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: roundId,
      plan_version: 2,
      version: 2,
      plan: {
        overlay_quiz: {
          question_ids: [101, 202],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 2,
          scope_palaces: {
            palaces: [
              { palace_id: 10, title: '第一节 民国初年的教育改革', question_count: 1, subject_name: '中国教育史' },
              { palace_id: 42, title: '第二节 认知发展理论与教育', question_count: 1, subject_name: '教育心理学' },
            ],
          },
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({
      items: [
        {
          id: 101,
          palace_id: 10,
          sort_order: 1,
          correct_count: 0,
          incorrect_count: 0,
          attempt_count: 0,
          question_type: 'single_choice',
          stem: '民国初年教育改革的主线真题',
          options: [{ id: 'A', text: '壬子癸丑学制' }, { id: 'B', text: '壬戌学制' }],
          answer_payload: { correct_option_id: 'A' },
          analysis: '',
          source_meta: {},
          created_at: null,
          updated_at: null,
        },
        {
          id: 202,
          palace_id: 42,
          sort_order: 2,
          correct_count: 0,
          incorrect_count: 0,
          attempt_count: 0,
          question_type: 'single_choice',
          stem: '教育心理学主线真题',
          options: [{ id: 'A', text: '皮亚杰' }, { id: 'B', text: '维果茨基' }],
          answer_payload: { correct_option_id: 'A' },
          analysis: '',
          source_meta: {},
          created_at: null,
          updated_at: null,
        },
      ],
      item_count: 2,
    } as never)

    renderScopeQuizDialog({ roundId, presentation: 'page' })

    expect(await screen.findByText('皮亚杰认为形式运算阶段能进行假设演绎推理。')).toBeTruthy()
    expect(screen.getByText('预习 · 已练 0/1 · 第二节 认知发展理论与教育')).toBeTruthy()
    expect(screen.queryByText(/预习 .* 第一节 民国初年的教育改革/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '查看宫殿' }))
    const previewLookup = await screen.findByTestId('palace-memory-lookup')
    expect(previewLookup.getAttribute('data-palace-id')).toBe('42')
    expect(previewLookup.getAttribute('data-focus-node')).toBe('node-piaget')

    fireEvent.click(screen.getByTestId('desktop-main-toggle'))
    expect(await screen.findByText('民国初年教育改革的主线真题')).toBeTruthy()
    expect(screen.getAllByText('第一节 民国初年的教育改革').length).toBeGreaterThanOrEqual(1)

    const mainLookup = screen.getByTestId('palace-memory-lookup')
    expect(mainLookup.getAttribute('data-palace-id')).toBe('10')

    localStorage.removeItem(`memory_anki.freestyle_remediation.v1:${roundId}`)
  })
})
