import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { DEFAULT_ATTACK_PACK_CONFIG } from '@/widgets/quiz-wrong-export/attackPackConfig'
import { useRemediationSession } from './useRemediationSession'
import type { RemediationQuestionItem } from './remediationJsonParser'

const remoteMocks = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
}))

vi.mock('@/modules/practice/ui/freestyle/api', () => ({
  getFreestyleRemediationSessionApi: remoteMocks.get,
  saveFreestyleRemediationSessionApi: remoteMocks.save,
}))

const questions = [1,2,3].map(id => ({ id, palace_id: 1 }) as PalaceQuizQuestion)
const config = { ...DEFAULT_ATTACK_PACK_CONFIG, sourceCountMode: 'count' as const, sourceCount: 1 }
const args = { roundId: 'batch-test', cards: [], bindingData: null, mainQuestions: questions, fallbackPalaceId: 1 }
const child = (id: number, parent: number) => ({ id, answer_payload: {}, remediationMeta: { round: 1, derivedFromQuestionId: parent, unitId: 'u', palaceId: 1 } }) as RemediationQuestionItem
beforeEach(() => {
  localStorage.clear()
  remoteMocks.get.mockReset()
  remoteMocks.save.mockReset()
  remoteMocks.get.mockResolvedValue({
    round_id: 'batch-test',
    exists: false,
    version: 0,
    payload: { rounds: [], activeRoundNumber: 1, activeIndex: 0 },
    updated_at: null,
  })
  remoteMocks.save.mockResolvedValue({
    round_id: 'batch-test',
    exists: true,
    version: 1,
    payload: { rounds: [], activeRoundNumber: 1, activeIndex: 0 },
    updated_at: null,
  })
})
describe('persistent attack batches', () => {
  it('does not progress until committed and all descendants pass; survives reload', () => {
    const { result, unmount } = renderHook(() => useRemediationSession(args))
    expect(result.current.prepareAttackBatch(questions, config)?.questions.map(q=>q.id)).toEqual([1])
    expect(result.current.attackBatch).toBeUndefined()
    act(() => result.current.prepareAttackBatch(questions, config)?.commit())
    expect(result.current.batchLocked).toBe(true)
    act(() => result.current.importParsedItems([child(-1,1)]))
    act(() => result.current.updateRemediationState(-1, () => ({ resolved: true, correct: false })))
    expect(result.current.prepareAttackBatch(questions, config)?.questions.map(q=>q.id)).toEqual([-1])
    act(() => result.current.importParsedItems([child(-2,-1)]))
    act(() => result.current.updateRemediationState(-2, () => ({ resolved: true, correct: true })))
    expect(result.current.batchLocked).toBe(false)
    unmount()
    const restored = renderHook(() => useRemediationSession(args))
    expect(restored.result.current.attackBatch?.exportedIds).toEqual([1])
    expect(restored.result.current.prepareAttackBatch([...questions].reverse(), config)?.questions.map(q=>q.id)).toEqual([2])
  })
  it('keeps frozen sources when the visible wrong list shrinks', () => {
    const { result, rerender } = renderHook(({ source }) => useRemediationSession({ ...args, mainQuestions: source }), { initialProps: { source: questions } })
    act(() => result.current.prepareAttackBatch(questions, config)?.commit())
    act(() => result.current.importParsedItems([child(-1,1)]))
    act(() => result.current.updateRemediationState(-1, () => ({ resolved: true, correct: true })))
    rerender({ source: [questions[2]] })
    expect(result.current.prepareAttackBatch([questions[2]], config)?.questions.map(q => q.id)).toEqual([2])
  })
  it('parses negative parent IDs and inherits their original unit', () => {
    const { result } = renderHook(() => useRemediationSession(args))
    act(() => result.current.importParsedItems([child(-1,1)]))
    const parsed = result.current.parseDraftText(JSON.stringify([{ stem: 'derived', question_type: 'single_choice', options: ['A','B'], answer: 'A', derived_from_question_id: -1 }]))
    expect(parsed.items[0].remediationMeta.derivedFromQuestionId).toBe(-1)
    expect(parsed.items[0].remediationMeta.unitId).toBe('u')
  })
  it('clearing temporary questions cannot unlock an unfinished batch', () => {
    const { result } = renderHook(() => useRemediationSession(args))
    act(() => result.current.prepareAttackBatch(questions, config)?.commit())
    act(() => result.current.clearTempRemediation())
    expect(result.current.batchLocked).toBe(true)
    expect(result.current.prepareAttackBatch(questions, config)?.questions.map(q=>q.id)).toEqual([1])
  })
})

describe('safe current batch reselection', () => {
  it('opens legacy history without inventing an exported batch', () => {
    localStorage.setItem('memory_anki.freestyle_remediation.v1:batch-test', JSON.stringify({ rounds: [{ roundNumber: 1, items: [child(-1, 1)], states: {} }], activeRoundNumber: 1, activeIndex: 0 }))
    const { result } = renderHook(() => useRemediationSession(args))
    expect(result.current.attackBatch).toBeUndefined()
    expect(result.current.batchLocked).toBe(false)
    expect(result.current.prepareAttackBatch(questions, config)?.questions.map(q => q.id)).toEqual([1])
    expect(result.current.attackBatch).toBeUndefined()
  })
  it('recovers a historical 49-question copy as a 10-question batch with 39 unexported', () => {
    const sources = Array.from({ length: 49 }, (_, i) => ({ id: i + 1, palace_id: 1 }) as PalaceQuizQuestion)
    localStorage.setItem('memory_anki.freestyle_remediation.v1:batch-test', JSON.stringify({ rounds: [], attackBatch: { sourceQuestions: sources, questionIds: sources.map(q => q.id), exportedIds: sources.map(q => q.id), activeSourceIds: sources.map(q => q.id) } }))
    const { result, unmount } = renderHook(() => useRemediationSession({ ...args, mainQuestions: sources }))
    expect(result.current.canReselectAttackBatch).toBe(true)
    act(() => result.current.reselectAttackBatch())
    expect(result.current.batchLocked).toBe(false)
    expect(result.current.attackBatch?.exportedIds).toEqual([])
    act(() => result.current.prepareAttackBatch(sources, { ...config, sourceCount: 10 })?.commit())
    expect(result.current.attackBatch?.activeSourceIds).toHaveLength(10)
    expect(result.current.attackBatch!.questionIds.length - result.current.attackBatch!.exportedIds.length).toBe(39)
    unmount()
    const restored = renderHook(() => useRemediationSession({ ...args, mainQuestions: sources }))
    expect(restored.result.current.attackBatch?.activeSourceIds).toHaveLength(10)
  })
  it('preserves previous completed batches and their learning records', () => {
    const { result } = renderHook(() => useRemediationSession(args))
    act(() => result.current.prepareAttackBatch(questions, config)?.commit())
    act(() => result.current.importParsedItems([child(-1, 1)]))
    act(() => result.current.updateRemediationState(-1, () => ({ resolved: true, correct: true })))
    act(() => result.current.prepareAttackBatch(questions, config)?.commit())
    expect(result.current.canReselectAttackBatch).toBe(true)
    act(() => result.current.reselectAttackBatch())
    expect(result.current.attackBatch?.exportedIds).toEqual([1])
    expect(result.current.allStates[-1]).toEqual({ resolved: true, correct: true })
    expect(result.current.allItems.map(q => q.id)).toEqual([-1])
    expect(result.current.prepareAttackBatch(questions, config)?.questions.map(q => q.id)).toEqual([2])
  })
  it('refuses reselection after import, including after clearing temporary questions and reload', () => {
    const { result, unmount } = renderHook(() => useRemediationSession(args))
    act(() => result.current.prepareAttackBatch(questions, config)?.commit())
    act(() => result.current.importParsedItems([child(-1, 1)]))
    expect(result.current.canReselectAttackBatch).toBe(false)
    act(() => result.current.reselectAttackBatch())
    expect(result.current.attackBatch?.exportedIds).toEqual([1])
    act(() => result.current.clearTempRemediation())
    expect(result.current.canReselectAttackBatch).toBe(false)
    unmount()
    const restored = renderHook(() => useRemediationSession(args))
    expect(restored.result.current.canReselectAttackBatch).toBe(false)
    expect(restored.result.current.batchLocked).toBe(true)
  })
  it('keeps legacy imported batches locked after clearing their questions', () => {
    localStorage.setItem('memory_anki.freestyle_remediation.v1:batch-test', JSON.stringify({ rounds: [{ roundNumber: 1, items: [child(-1, 1)], states: {} }], attackBatch: { questionIds: [1, 2, 3], exportedIds: [1], activeSourceIds: [1] } }))
    const { result } = renderHook(() => useRemediationSession(args))
    expect(result.current.canReselectAttackBatch).toBe(false)
    act(() => result.current.clearTempRemediation())
    expect(result.current.canReselectAttackBatch).toBe(false)
    expect(result.current.attackBatch?.hasImportedQuestions).toBe(true)
  })
})

describe('cross-device backend sync', () => {
  it('hydrates remote R1 questions onto a fresh device (e.g. mobile)', async () => {
    remoteMocks.get.mockResolvedValue({
      round_id: 'batch-test',
      exists: true,
      version: 3,
      payload: {
        rounds: [
          {
            roundNumber: 1,
            items: [child(-1, 1)],
            states: { '-1': { resolved: true, correct: true } },
            createdAt: 1700000000000,
          },
        ],
        activeRoundNumber: 1,
        activeIndex: 0,
      },
      updated_at: '2026-11-29T15:00:00Z',
    })

    const { result } = renderHook(() => useRemediationSession(args))
    await waitFor(() => {
      expect(result.current.rounds).toHaveLength(1)
    })
    expect(result.current.currentRound?.items.map((item) => item.id)).toEqual([-1])
    expect(result.current.allStates[-1]).toEqual({ resolved: true, correct: true })
    expect(JSON.parse(localStorage.getItem('memory_anki.freestyle_remediation.v1:batch-test') || '{}').rounds).toHaveLength(1)
  })

  it('migrates existing local-only R1 questions to server when server has none', async () => {
    localStorage.setItem(
      'memory_anki.freestyle_remediation.v1:batch-test',
      JSON.stringify({
        rounds: [{ roundNumber: 1, items: [child(-1, 1)], states: {}, createdAt: 1700000000000 }],
        activeRoundNumber: 1,
        activeIndex: 0,
      }),
    )

    renderHook(() => useRemediationSession(args))
    await waitFor(() => {
      expect(remoteMocks.save).toHaveBeenCalledWith(
        'batch-test',
        expect.objectContaining({
          activeRoundNumber: 1,
          rounds: [expect.objectContaining({ roundNumber: 1 })],
        }),
      )
    })
  })

  it('flushes local remediation updates to server on unmount', async () => {
    const { result, unmount } = renderHook(() => useRemediationSession(args))
    act(() => result.current.importParsedItems([child(-1, 1)]))
    unmount()
    await waitFor(() => {
      expect(remoteMocks.save).toHaveBeenCalledWith(
        'batch-test',
        expect.objectContaining({
          rounds: [expect.objectContaining({ roundNumber: 1, items: [expect.objectContaining({ id: -1 })] })],
        }),
      )
    })
  })
})


it('preserves the active remediation cursor when a background batch arrives', () => {
  const { result } = renderHook(() => useRemediationSession(args))
  act(() => result.current.importParsedItems([child(-31, 1), child(-32, 2)]))
  act(() => result.current.setActiveIndex(1))
  act(() => result.current.importParsedItems([child(-33, 3)], [], { stayOnCurrentTrack: true }))
  expect(result.current.activeIndex).toBe(1)
  expect(result.current.currentRound?.items.map((item) => item.id)).toEqual([-31, -32, -33])
})
