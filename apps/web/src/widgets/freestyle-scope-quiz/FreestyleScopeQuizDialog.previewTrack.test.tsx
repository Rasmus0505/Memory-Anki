// Must be imported before the widget: it registers the `vi.mock` calls for the
// dialog's module boundaries, and ESM imports run in source order.
import {
  deletePalaceQuizQuestionApiMock,
  ensureFreestyleOverlayQuizApiMock,
  getPalaceQuizQuestionsByIdsApiMock,
  listQuestionNodeBindingsApiMock,
  progressFreestyleOverlayQuizApiMock,
} from './FreestyleScopeQuizDialog.mocks'
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearQuizSessionProgress } from '@/modules/quiz/public'
import {
  renderScopeQuizDialog,
} from './FreestyleScopeQuizDialog.testHelpers'

describe('FreestyleScopeQuizDialog 预习轨道', () => {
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
