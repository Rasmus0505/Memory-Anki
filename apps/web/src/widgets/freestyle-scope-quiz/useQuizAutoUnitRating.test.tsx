import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { useQuizAutoUnitRating } from './useQuizAutoUnitRating'

const mocks = vi.hoisted(() => ({
  getPalaceEditorApi: vi.fn(),
  listPalaceQuizNodeBindingsApi: vi.fn(),
  listPalaceUnitPassStatesApi: vi.fn(),
  saveClientPreference: vi.fn(),
  getCachedClientPreference: vi.fn(),
  toastSuccess: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/modules/content/public', () => ({
  getPalaceEditorApi: mocks.getPalaceEditorApi,
}))

vi.mock('@/modules/quiz/public', () => ({
  listPalaceQuizNodeBindingsApi: mocks.listPalaceQuizNodeBindingsApi,
  listPalaceUnitPassStatesApi: mocks.listPalaceUnitPassStatesApi,
}))

vi.mock('@/shared/preferences/clientPreferences', () => ({
  CLIENT_PREFERENCES_UPDATED_EVENT: 'client-preferences:updated',
  getCachedClientPreference: mocks.getCachedClientPreference,
  saveClientPreference: mocks.saveClientPreference,
}))

vi.mock('@/shared/feedback/toast', () => ({
  toast: {
    success: mocks.toastSuccess,
    info: mocks.toastInfo,
    error: mocks.toastError,
  },
}))

const cards: FreestyleCard[] = [
  {
    id: 'card-a',
    type: 'mindmap_branch',
    content_type: 'mindmap_branch',
    palace_id: 1,
    palace_title: '测试宫殿',
    unit_id: 'unit-a',
    unit_revision: 1,
    anchor_uid: 'a',
    node_uids: ['a'],
    node_count: 1,
    context_path: [{ uid: 'a', text: '单元 A' }],
  } as FreestyleCard,
  {
    id: 'card-b',
    type: 'mindmap_branch',
    content_type: 'mindmap_branch',
    palace_id: 1,
    palace_title: '测试宫殿',
    unit_id: 'unit-b',
    unit_revision: 1,
    anchor_uid: 'b',
    node_uids: ['b'],
    node_count: 1,
    context_path: [{ uid: 'b', text: '单元 B' }],
  } as FreestyleCard,
]

const questions: PalaceQuizQuestion[] = [1, 2, 3, 4, 5].map((id) => ({
  id,
  palace_id: 1,
} as PalaceQuizQuestion))

describe('useQuizAutoUnitRating', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getCachedClientPreference.mockReturnValue({ auto_sync: false, strict: false })
    mocks.saveClientPreference.mockResolvedValue({ persisted: true })
    mocks.getPalaceEditorApi.mockResolvedValue({
      editor_doc: { root: { data: { uid: 'root' } } },
    })
    mocks.listPalaceQuizNodeBindingsApi.mockResolvedValue({
      items: [
        { question_id: 1, palace_id: 1, node_uid: 'a' },
        { question_id: 2, palace_id: 1, node_uid: 'a' },
        { question_id: 3, palace_id: 1, node_uid: 'a' },
        { question_id: 4, palace_id: 1, node_uid: 'b' },
        { question_id: 5, palace_id: 1, node_uid: 'b' },
      ],
    })
    mocks.listPalaceUnitPassStatesApi.mockResolvedValue({
      items: [
        { unit_id: 'unit-a', node_uids: ['a'] },
        { unit_id: 'unit-b', node_uids: ['b'] },
      ],
    })
  })

  it('catches up eligible units on enable and updates live as more answers arrive', async () => {
    const onSync = vi.fn().mockResolvedValue(undefined)
    const initialStates: Record<number, QuizRuntimeState> = {
      1: { resolved: true, correct: false },
      4: { resolved: true, correct: true },
    }
    const view = renderHook(
      ({ states }) => useQuizAutoUnitRating({
        enabled: true,
        roundId: 'round-1',
        questions,
        states,
        cards,
        onSync,
      }),
      { initialProps: { states: initialStates } },
    )

    expect(onSync).not.toHaveBeenCalled()

    // Turning on auto-sync immediately catches up unit-a (1 wrong -> 1), while unit-b (1/2 correct) waits.
    act(() => {
      view.result.current.setAutoSync(true)
    })

    await waitFor(() => expect(onSync).toHaveBeenCalledTimes(1))
    expect(onSync).toHaveBeenLastCalledWith([{ cardId: 'card-a', rating: 1 }])
    expect(mocks.saveClientPreference).toHaveBeenCalledWith('freestyle_quiz_rating_settings', {
      auto_sync: true,
      strict: false,
    })
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith(
      '已自动同步 1 个单元评分',
      expect.any(Object),
    ))

    // Answering remaining unit-a questions right promotes 1 -> 2 (light mistake in 3-tier mode),
    // and completing unit-b error-free syncs unit-b -> 3.
    view.rerender({
      states: {
        1: { resolved: true, correct: false },
        2: { resolved: true, correct: true },
        3: { resolved: true, correct: true },
        4: { resolved: true, correct: true },
        5: { resolved: true, correct: true },
      },
    })

    await waitFor(() => expect(onSync).toHaveBeenCalledTimes(2))
    expect(onSync).toHaveBeenLastCalledWith([
      { cardId: 'card-a', rating: 2 },
      { cardId: 'card-b', rating: 3 },
    ])

    // Switching to strict two-tier mode downgrades unit-a back to 1 and persists strict preference.
    act(() => {
      view.result.current.setStrict(true)
    })

    await waitFor(() => expect(onSync).toHaveBeenCalledTimes(3))
    expect(onSync).toHaveBeenLastCalledWith([{ cardId: 'card-a', rating: 1 }])
    expect(mocks.saveClientPreference).toHaveBeenLastCalledWith('freestyle_quiz_rating_settings', {
      auto_sync: true,
      strict: true,
    })
  })

  it('does not overwrite a manual dialog override until the computed rating changes', async () => {
    mocks.getCachedClientPreference.mockReturnValue({ auto_sync: true, strict: false })
    const onSync = vi.fn().mockResolvedValue(undefined)
    const states: Record<number, QuizRuntimeState> = {
      1: { resolved: true, correct: false },
    }
    const view = renderHook(() => useQuizAutoUnitRating({
      enabled: true,
      roundId: 'round-1',
      questions,
      states,
      cards,
      onSync,
    }))

    await waitFor(() => expect(onSync).toHaveBeenCalledTimes(1))

    // User manually overrode card-a in the dialog while computed rating was 1.
    act(() => {
      view.result.current.markManualSynced([{ cardId: 'card-a', computedRating: 1 }])
    })
    view.rerender()
    expect(onSync).toHaveBeenCalledTimes(1)
  })
})
