import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuizFlowProgress, QuizFlowSession } from './types'

const api = vi.hoisted(() => ({
  getQuizFlowSessionApi: vi.fn(),
  postQuizFlowEventsApi: vi.fn(),
  putQuizFlowSettingsApi: vi.fn(),
  startNextQuizFlowRoundApi: vi.fn(),
}))
vi.mock('../api/quizFlowApi', () => api)
vi.mock('@/modules/quiz/public', () => ({ getPalaceQuizQuestionsByIdsApi: vi.fn(async (ids: number[]) => ({ items: ids.map((id) => ({ id })) })) }))

import { applyQuizFlowEvent } from './roundReducer'
import { QuizFlowStore } from './quizFlowStore'
import { readOutbox } from './outbox'

function progress(ids: number[]): QuizFlowProgress {
  return {
    scope_signature: '', quiz_scope: 'cross_palace_random', seed: 0, question_ids: ids, current_index: 0,
    completed_ids: [], states: {}, excluded_ids: [], skipped_palace_ids: [],
    parked: { question_ids: [], completed_ids: [], states: {} },
  }
}

function session(ids: number[]): QuizFlowSession {
  return {
    round: { round_id: 'r1', workspace: 'primary', created_at: '', study_day: '2026-11-30' },
    last_seq: 0, progress: progress(ids), question_palace_ids: {}, kind_counts: { objective: ids.length, subjective: 0 },
    ai_question_count: 0,
    settings: {
      quiz: { range_mode: '', include_ai: false, kinds: ['objective'], quiz_scope: 'cross_palace_random', type_order: 'interleave', nesting: 'palace_then_type', seed: 1 },
      flow: { auto_schedule: false, strict: false, wrong_first: false, batch_unit_ids: [], deferred_unit_ids: [], manual_ratings: {}, stage: 'main' },
    },
    map: { subjects: [], units: [], roots: {}, question_nodes: {} }, questions: [],
  }
}

describe('quiz flow reducer', () => {
  it('answers, excludes and moves like the backend', () => {
    let p = progress([1, 2, 3])
    p = applyQuizFlowEvent(p, { event_id: 'a', kind: 'answered', question_id: 2, state: { resolved: true, correct: false } })
    expect(p.completed_ids).toEqual([2])
    p = applyQuizFlowEvent(p, { event_id: 'm', kind: 'moved', index: 2 })
    p = applyQuizFlowEvent(p, { event_id: 'x', kind: 'excluded', question_id: 1 })
    expect(p.question_ids).toEqual([2, 3])
    expect(p.question_ids[p.current_index]).toBe(3)
    expect(p.completed_ids).toEqual([2])
  })
})

describe('QuizFlowStore', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
    for (const fn of Object.values(api)) fn.mockReset()
  })

  it('applies an answer instantly, keeps it in the outbox until delivered, then adopts the server', async () => {
    api.getQuizFlowSessionApi.mockResolvedValue(session([1, 2]))
    let resolvePost: (value: unknown) => void = () => {}
    api.postQuizFlowEventsApi.mockReturnValue(new Promise((resolve) => { resolvePost = resolve }))
    const store = new QuizFlowStore()
    await store.load()
    store.dispatch({ kind: 'answered', question_id: 1, state: { resolved: true, correct: true } }, { immediate: true })
    expect(store.getSnapshot().progress?.completed_ids).toEqual([1])
    expect(readOutbox('r1')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    const sent = api.postQuizFlowEventsApi.mock.calls[0][1]
    resolvePost({ applied: [sent[0].event_id], last_seq: 2, progress: { ...progress([1, 2]), completed_ids: [1] }, unit_ratings: [] })
    await vi.advanceTimersByTimeAsync(1)
    expect(store.getSnapshot().pendingCount).toBe(0)
    expect(readOutbox('r1')).toHaveLength(0)
    expect(store.getSnapshot().progress?.completed_ids).toEqual([1])
  })

  it('keeps events and retries when the network fails', async () => {
    api.getQuizFlowSessionApi.mockResolvedValue(session([1]))
    api.postQuizFlowEventsApi.mockRejectedValueOnce(new Error('offline'))
    api.postQuizFlowEventsApi.mockResolvedValue({ applied: [], last_seq: 1, progress: { ...progress([1]), current_index: 0 }, unit_ratings: [] })
    const store = new QuizFlowStore()
    await store.load()
    store.dispatch({ kind: 'moved', index: 0 }, { immediate: true })
    await vi.advanceTimersByTimeAsync(1)
    expect(store.getSnapshot().sync).toBe('error')
    expect(store.getSnapshot().pendingCount).toBe(1)
    await vi.advanceTimersByTimeAsync(900)
    expect(api.postQuizFlowEventsApi).toHaveBeenCalledTimes(2)
    expect(store.getSnapshot().pendingCount).toBe(0)
  })

  it('resumes undelivered events from a previous page load', async () => {
    window.localStorage.setItem('quiz-flow:outbox:r1', JSON.stringify([{ event_id: 'old', kind: 'answered', question_id: 2, state: { resolved: true } }]))
    api.getQuizFlowSessionApi.mockResolvedValue(session([1, 2]))
    api.postQuizFlowEventsApi.mockResolvedValue({ applied: ['old'], last_seq: 1, progress: { ...progress([1, 2]), completed_ids: [2] }, unit_ratings: [] })
    const store = new QuizFlowStore()
    await store.load()
    expect(store.getSnapshot().progress?.completed_ids).toEqual([2])
    await vi.advanceTimersByTimeAsync(1)
    expect(api.postQuizFlowEventsApi.mock.calls[0][1][0].event_id).toBe('old')
  })

  it('ignores a session read that left before the latest upload landed', async () => {
    api.getQuizFlowSessionApi.mockResolvedValueOnce(session([1, 2]))
    const store = new QuizFlowStore()
    await store.load()
    // 重读会话先发出，答题上传后发先到：晚回来的旧会话（序号 0）不能把已做的题冲掉。
    let resolveStale: (value: QuizFlowSession) => void = () => {}
    api.getQuizFlowSessionApi.mockReturnValueOnce(new Promise((resolve) => { resolveStale = resolve }))
    const staleLoad = store.load()
    api.postQuizFlowEventsApi.mockResolvedValue({ applied: ['a'], last_seq: 3, progress: { ...progress([1, 2]), completed_ids: [1] }, unit_ratings: [] })
    store.dispatch({ kind: 'answered', question_id: 1, state: { resolved: true, correct: true } }, { immediate: true })
    await vi.advanceTimersByTimeAsync(1)
    resolveStale(session([1, 2]))
    await staleLoad
    expect(store.getSnapshot().progress?.completed_ids).toEqual([1])
  })

  it('puts the old settings back when the server refuses the change', async () => {
    api.getQuizFlowSessionApi.mockResolvedValue(session([1]))
    api.putQuizFlowSettingsApi.mockRejectedValue(new Error('down'))
    const store = new QuizFlowStore()
    await store.load()
    await expect(store.updateSettings({ flow: { wrong_first: true } })).rejects.toThrow('down')
    expect(store.getSnapshot().session?.settings.flow.wrong_first).toBe(false)
  })
})
