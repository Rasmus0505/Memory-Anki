import { useLayoutEffect, useRef, useState } from 'react'
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deletePalaceQuizQuestionApi, restorePalaceQuizQuestionApi } from '@/modules/quiz/domain/quiz-entity/api'
import { ensureFreestyleOverlayQuizApi } from '@/modules/practice/ui/freestyle/api'
import { writeQuizSessionState, type QuizRuntimeState } from '@/modules/quiz/public'
import { toast } from '@/shared/feedback/toast'
import type { FreestyleFeedConfig, FreestyleOverlayQuizState, FreestyleRoundStatePayload, PalaceQuizQuestion } from '@/shared/api/contracts'
import { useFreestyleQuestionTrash } from './useFreestyleQuestionTrash'

vi.mock('@/modules/quiz/domain/quiz-entity/api', () => ({
  deletePalaceQuizQuestionApi: vi.fn(),
  restorePalaceQuizQuestionApi: vi.fn(),
}))
vi.mock('@/modules/practice/ui/freestyle/api', () => ({ ensureFreestyleOverlayQuizApi: vi.fn() }))
vi.mock('@/modules/quiz/public', () => ({ writeQuizSessionState: vi.fn() }))
vi.mock('@/shared/study-text/studyTextLibrary', () => ({ rememberPalaceQuestion: vi.fn() }))
vi.mock('@/shared/feedback/toast', () => ({
  UNDO_TOAST_DURATION_MS: 8000,
  toast: { success: vi.fn(), error: vi.fn() },
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const question = (id: number) => ({ id, palace_id: 1, stem: `Question ${id}` }) as PalaceQuizQuestion
const savedState: QuizRuntimeState = { resolved: true, correct: false, selectedOptionId: 'a' }
const answeredState: QuizRuntimeState = { resolved: true, correct: true, selectedOptionId: 'b' }
type HarnessProps = { open: boolean; roundId: string; sessionKey: string }

function setup(ids = [1, 2, 3], initialIndex = 0, initialStates: Record<number, QuizRuntimeState> = { 1: savedState }) {
  const persistProgress = vi.fn()
  const onQuestionDeleted = vi.fn()
  const onLastQuestionDeleted = vi.fn()
  const onRoundSync = vi.fn()
  const hook = renderHook(({ open, roundId, sessionKey }: HarnessProps) => {
    const [questions, setQuestions] = useState(ids.map(question))
    const [questionStates, setQuestionStates] = useState(initialStates)
    const [index, setIndex] = useState(initialIndex)
    const [overlay, setOverlay] = useState<FreestyleOverlayQuizState | null>(null)
    const questionStatesRef = useRef(questionStates)
    const indexRef = useRef(index)
    const roundIdRef = useRef(roundId)
    const planVersionRef = useRef(1)
    const storedConfigRef = useRef({} as FreestyleFeedConfig)
    const removedQuestionIdsRef = useRef(new Set<number>())
    useLayoutEffect(() => {
      questionStatesRef.current = questionStates
      indexRef.current = index
      roundIdRef.current = roundId
    }, [questionStates, index, roundId])
    const trash = useFreestyleQuestionTrash({
      current: questions[index] ?? null, questions, setQuestions, questionStates, setQuestionStates,
      questionStatesRef, index, setIndex, indexRef, persistProgress, roundIdRef, planVersionRef,
      storedConfigRef, onRoundSync, open, sessionKey, onQuestionDeleted, onLastQuestionDeleted,
      setOverlay, removedQuestionIdsRef,
    })
    return { ...trash, questions, questionStates, index, overlay, planVersionRef, removedQuestionIdsRef,
      answer: (id: number) => {
        const next = { ...questionStatesRef.current, [id]: answeredState }
        questionStatesRef.current = next
        setQuestionStates(next)
      },
      replaceQuestions: setQuestions,
    }
  }, { initialProps: { open: true, roundId: '', sessionKey: 'direct-1' } })
  return { ...hook, persistProgress, onQuestionDeleted, onLastQuestionDeleted, onRoundSync }
}

function undo(index = 0) {
  const call = vi.mocked(toast.success).mock.calls.filter(([message]) => message === '已移入回收站')[index]
  const options = call?.[1]
  if (!options?.action || typeof options.action !== 'object' || !('onClick' in options.action)) throw new Error('Missing undo action')
  options.action.onClick({} as never)
}
async function flush() { await act(async () => { await Promise.resolve() }) }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(deletePalaceQuizQuestionApi).mockResolvedValue({ ok: true } as Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>)
  vi.mocked(restorePalaceQuizQuestionApi).mockResolvedValue({ item: question(1) } as Awaited<ReturnType<typeof restorePalaceQuizQuestionApi>>)
  vi.mocked(ensureFreestyleOverlayQuizApi).mockResolvedValue({ version: 2 } as FreestyleRoundStatePayload)
})

describe('useFreestyleQuestionTrash', () => {
  it('deletes immediately without a dialog and offers 8-second undo restoring question and answer', async () => {
    const pending = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    vi.mocked(deletePalaceQuizQuestionApi).mockReturnValueOnce(pending.promise)
    const h = setup()
    expect(h.result.current.confirmDialog).toBeNull()
    act(() => h.result.current.openDeleteConfirm())
    expect(h.result.current.questions.map((q) => q.id)).toEqual([2, 3])
    expect(h.result.current.questionStates[1]).toBeUndefined()
    await act(async () => pending.resolve({ ok: true } as Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>))
    expect(toast.success).toHaveBeenCalledWith('已移入回收站', expect.objectContaining({ duration: 8000 }))
    act(() => undo())
    await flush()
    expect(h.result.current.questions.map((q) => q.id)).toEqual([1, 2, 3])
    expect(h.result.current.questionStates[1]).toEqual(savedState)
    expect(h.result.current.index).toBe(0)
    expect(writeQuizSessionState).toHaveBeenLastCalledWith(1, savedState)
  })

  it('persists latest answers and deletions when requests finish out of order', async () => {
    const first = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    const second = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    vi.mocked(deletePalaceQuizQuestionApi).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const h = setup()
    act(() => h.result.current.openDeleteConfirm())
    act(() => h.result.current.openDeleteConfirm())
    act(() => h.result.current.answer(3))
    await act(async () => second.resolve({ ok: true } as Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>))
    await act(async () => first.resolve({ ok: true } as Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>))
    expect(h.result.current.questions.map((q) => q.id)).toEqual([3])
    expect(h.persistProgress.mock.calls).toEqual([[0, { 3: answeredState }], [0, { 3: answeredState }]])
    expect(h.onLastQuestionDeleted).not.toHaveBeenCalled()
  })

  it('waits for all pending deletes before closing an empty window so a failure can restore its question', async () => {
    const first = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    const second = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    vi.mocked(deletePalaceQuizQuestionApi).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const h = setup([1, 2])
    act(() => h.result.current.openDeleteConfirm())
    act(() => h.result.current.openDeleteConfirm())
    await act(async () => second.resolve({ ok: true }))
    expect(h.onLastQuestionDeleted).not.toHaveBeenCalled()
    await act(async () => first.reject(new Error('delete failed')))
    expect(h.result.current.questions.map((q) => q.id)).toEqual([1])
    expect(h.onLastQuestionDeleted).not.toHaveBeenCalled()
  })

  it('rolls back only the failed deletion, preserving another deletion and new answer', async () => {
    const first = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    vi.mocked(deletePalaceQuizQuestionApi).mockReturnValueOnce(first.promise)
    const h = setup()
    act(() => h.result.current.openDeleteConfirm())
    act(() => h.result.current.openDeleteConfirm())
    act(() => h.result.current.answer(3))
    await flush()
    await act(async () => first.reject(new Error('delete failed')))
    expect(h.result.current.questions.map((q) => q.id)).toEqual([1, 3])
    expect(h.result.current.questionStates).toEqual({ 1: savedState, 3: answeredState })
    expect(h.result.current.questions[h.result.current.index]?.id).toBe(3)
    expect(h.result.current.removedQuestionIdsRef.current.has(2)).toBe(true)
    expect(h.persistProgress).toHaveBeenLastCalledWith(1, { 1: savedState, 3: answeredState })
  })

  it('uses the actual restored index after earlier questions have disappeared', async () => {
    const h = setup([1, 2, 3], 2, { 3: savedState })
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    vi.mocked(restorePalaceQuizQuestionApi).mockResolvedValueOnce({ item: question(3) } as Awaited<ReturnType<typeof restorePalaceQuizQuestionApi>>)
    act(() => undo(0))
    await flush()
    expect(h.result.current.questions.map((q) => q.id)).toEqual([1, 3])
    expect(h.result.current.index).toBe(1)
    expect(h.result.current.questionStates[3]).toEqual(savedState)
  })

  it('restores in the background after last-question close, without touching a reopened session', async () => {
    const h = setup([1])
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    expect(h.onLastQuestionDeleted).toHaveBeenCalledOnce()
    h.rerender({ open: false, roundId: '', sessionKey: 'direct-1' })
    h.rerender({ open: true, roundId: '', sessionKey: 'direct-1' })
    act(() => { h.result.current.replaceQuestions([question(9)]); h.result.current.answer(9) })
    h.persistProgress.mockClear()
    act(() => undo())
    await flush()
    expect(restorePalaceQuizQuestionApi).toHaveBeenCalledWith(1)
    expect(writeQuizSessionState).toHaveBeenLastCalledWith(1, savedState)
    expect(h.result.current.questions.map((q) => q.id)).toEqual([9])
    expect(h.result.current.questionStates).toEqual({ 9: answeredState })
    expect(h.persistProgress).not.toHaveBeenCalled()
  })

  it('ignores an undo response when the session changes while restoration is pending', async () => {
    const pending = deferred<Awaited<ReturnType<typeof restorePalaceQuizQuestionApi>>>()
    vi.mocked(restorePalaceQuizQuestionApi).mockReturnValueOnce(pending.promise)
    const h = setup()
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    act(() => { undo(); undo() })
    expect(restorePalaceQuizQuestionApi).toHaveBeenCalledTimes(1)
    h.rerender({ open: true, roundId: 'new-round', sessionKey: 'new-round' })
    act(() => h.result.current.replaceQuestions([question(9)]))
    h.persistProgress.mockClear()
    await act(async () => pending.resolve({ item: question(1) } as Awaited<ReturnType<typeof restorePalaceQuizQuestionApi>>))
    expect(h.result.current.questions.map((q) => q.id)).toEqual([9])
    expect(h.persistProgress).not.toHaveBeenCalled()
    expect(ensureFreestyleOverlayQuizApi).not.toHaveBeenCalled()
  })

  it('does not roll back into a new session when an old delete fails', async () => {
    const pending = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    vi.mocked(deletePalaceQuizQuestionApi).mockReturnValueOnce(pending.promise)
    const h = setup()
    act(() => h.result.current.openDeleteConfirm())
    h.rerender({ open: true, roundId: 'new-round', sessionKey: 'new-round' })
    act(() => h.result.current.replaceQuestions([question(9)]))
    await act(async () => pending.reject(new Error('old delete failed')))
    expect(h.result.current.questions.map((q) => q.id)).toEqual([9])
    expect(h.persistProgress).not.toHaveBeenCalled()
  })

  it('finishes an old deletion without persisting or closing the new session', async () => {
    const pending = deferred<Awaited<ReturnType<typeof deletePalaceQuizQuestionApi>>>()
    vi.mocked(deletePalaceQuizQuestionApi).mockReturnValueOnce(pending.promise)
    const h = setup([1])
    act(() => h.result.current.openDeleteConfirm())
    h.rerender({ open: true, roundId: 'round-2', sessionKey: 'round-2' })
    act(() => h.result.current.replaceQuestions([question(9)]))
    await act(async () => pending.resolve({ ok: true }))
    expect(h.persistProgress).not.toHaveBeenCalled()
    expect(h.onQuestionDeleted).not.toHaveBeenCalled()
    expect(h.onLastQuestionDeleted).not.toHaveBeenCalled()
    expect(ensureFreestyleOverlayQuizApi).not.toHaveBeenCalled()
    act(() => undo())
    await flush()
    expect(h.result.current.questions.map((q) => q.id)).toEqual([9])
    expect(writeQuizSessionState).toHaveBeenLastCalledWith(1, savedState)
  })

  it('allows background undo after the window unmounts', async () => {
    const h = setup([1])
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    h.unmount()
    h.persistProgress.mockClear()
    act(() => undo())
    await flush()
    expect(restorePalaceQuizQuestionApi).toHaveBeenCalledWith(1)
    expect(writeQuizSessionState).toHaveBeenLastCalledWith(1, savedState)
    expect(h.persistProgress).not.toHaveBeenCalled()
  })

  it('does not apply or retry an overlay response from an old round', async () => {
    const pending = deferred<FreestyleRoundStatePayload>()
    vi.mocked(ensureFreestyleOverlayQuizApi).mockReturnValueOnce(pending.promise)
    const h = setup()
    h.rerender({ open: true, roundId: 'round-1', sessionKey: 'round-1' })
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    expect(ensureFreestyleOverlayQuizApi).toHaveBeenCalledWith('round-1', expect.anything())
    h.rerender({ open: true, roundId: 'round-2', sessionKey: 'round-2' })
    await act(async () => pending.resolve({ conflict: true, version: 99, plan: { overlay_quiz: { question_ids: [1] } } } as FreestyleRoundStatePayload))
    expect(h.onRoundSync).not.toHaveBeenCalled()
    expect(h.result.current.planVersionRef.current).toBe(1)
    expect(h.result.current.overlay).toBeNull()
    expect(ensureFreestyleOverlayQuizApi).toHaveBeenCalledTimes(1)
  })

  it('does not let an earlier overlay rebuild overwrite a later rebuild in the same round', async () => {
    const first = deferred<FreestyleRoundStatePayload>()
    const second = deferred<FreestyleRoundStatePayload>()
    vi.mocked(ensureFreestyleOverlayQuizApi).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const h = setup()
    h.rerender({ open: true, roundId: 'round-1', sessionKey: 'round-1' })
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    act(() => h.result.current.openDeleteConfirm())
    await flush()
    await act(async () => second.resolve({ version: 3 } as FreestyleRoundStatePayload))
    await act(async () => first.resolve({ version: 2 } as FreestyleRoundStatePayload))
    expect(h.result.current.planVersionRef.current).toBe(3)
    expect(h.onRoundSync).toHaveBeenCalledTimes(1)
  })
})
