import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuizRoundArchiveRecord } from './quizRoundArchiveStore'
import { useQuizHistorySnapshot } from './QuizHistoryRoundView'
const api = vi.hoisted(() => ({ round: vi.fn(), questions: vi.fn(), save: vi.fn(), bindings: vi.fn() }))
vi.mock('@/modules/practice/ui/freestyle/api', () => ({ getFreestyleRoundApi: api.round }))
vi.mock('@/modules/quiz/domain/quiz-entity/api', () => ({ getPalaceQuizQuestionsByIdsApi: api.questions }))
vi.mock('../quizUnitBindingData', () => ({ loadQuizUnitBindingData: api.bindings }))
vi.mock('./quizRoundArchiveStore', () => ({ updateArchiveSnapshot: api.save }))
function record(extra = {}): QuizRoundArchiveRecord {
  return { id: 'archive', roundId: 'old-round', mainTotal: 3, wrongItems: [], ...extra } as QuizRoundArchiveRecord
}
beforeEach(() => { vi.resetAllMocks(); api.bindings.mockResolvedValue(null) })
describe('full history snapshot data source', () => {
  it('uses all saved questions and updates only selected archive progress', async () => {
    const saved = record({ mainTotal: 2, snapshot: { questions: [{ id: 2 }, { id: 1 }], questionStates: { 1: { resolved: true, correct: true } }, currentIndex: 1, bindingData: null, ratingCards: [] } })
    const { result } = renderHook(() => useQuizHistorySnapshot(saved))
    await waitFor(() => expect(result.current.snapshot?.currentIndex).toBe(1))
    expect(result.current.snapshot?.questions.map(q => q.id)).toEqual([2, 1])
    act(() => result.current.saveSnapshot(prev => ({ ...prev, currentIndex: 0 })))
    expect(api.save).toHaveBeenCalledWith('archive', expect.objectContaining({ currentIndex: 0 }))
    expect(api.round).not.toHaveBeenCalled()
  })
  it('restores correct, wrong and unanswered questions in original order', async () => {
    api.round.mockResolvedValue({ config: {}, plan: { original_cards: [], overlay_quiz: {
      question_ids: [3, 2, 1], current_index: 1, states: { 3: { resolved: true, correct: true }, 2: { resolved: true, correct: false } },
    } } })
    api.questions.mockResolvedValue({ items: [{ id: 1 }, { id: 2 }, { id: 3 }] })
    const saved = record()
    const { result } = renderHook(() => useQuizHistorySnapshot(saved))
    await waitFor(() => expect(result.current.snapshot?.questions.length).toBe(3))
    expect(result.current.snapshot?.questions.map(q => q.id)).toEqual([3, 2, 1])
    expect(result.current.snapshot?.questionStates[3].correct).toBe(true)
    expect(result.current.snapshot?.questionStates[2].correct).toBe(false)
    expect(result.current.snapshot?.questionStates[1]).toBeUndefined()
  })
  it('does not substitute a wrong-only practice when full history is unavailable', async () => {
    api.round.mockRejectedValue(new Error('offline'))
    const saved = record({ wrongItems: [{ question: { id: 2 } }] })
    const { result } = renderHook(() => useQuizHistorySnapshot(saved))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.snapshot).toBeNull()
    expect(result.current.warning).toContain('不会用错题列表替代')
    expect(api.save).not.toHaveBeenCalled()
  })
  it('retries old incomplete snapshots rather than treating them as complete', async () => {
    api.round.mockRejectedValue(new Error('offline'))
    const saved = record({ snapshot: { questions: [{ id: 2 }], questionStates: {}, currentIndex: 0, incomplete: true } })
    const { result } = renderHook(() => useQuizHistorySnapshot(saved))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(api.round).toHaveBeenCalledWith('old-round')
    expect(result.current.warning).toContain('不完整')
  })
  it('ignores a stale response after changing selected history', async () => {
    let resolve!: (value: unknown) => void
    api.round.mockReturnValue(new Promise(done => { resolve = done }))
    const first = record()
    const second = record({ id: 'new', snapshot: { questions: [{ id: 9 }], questionStates: {}, currentIndex: 0, bindingData: null, ratingCards: [] } })
    const { result, rerender } = renderHook(({ selected }) => useQuizHistorySnapshot(selected), { initialProps: { selected: first } })
    rerender({ selected: second })
    await act(async () => resolve({ plan: { overlay_quiz: { question_ids: [1] } } }))
    expect(result.current.snapshot?.questions[0].id).toBe(9)
    expect(api.questions).not.toHaveBeenCalled()
  })
})
