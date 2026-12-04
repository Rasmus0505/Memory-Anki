import { StrictMode, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { DEFAULT_AI_REMEDIATION_PREFS, type AiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import type { RemediationQuestionItem } from './remediationJsonParser'
import { pickRandomInsertIndex, useInlineAiRemediation } from './useInlineAiRemediation'

function makeMainQuestion(id: number): PalaceQuizQuestion {
  return {
    id,
    palace_id: 1,
    question_type: 'single_choice',
    stem: `Main Q${id}`,
    options: [],
    correct_count: 0,
    attempt_count: 0,
    marked: false,
  } as unknown as PalaceQuizQuestion
}

function makeAiItem(id: number, round: number, sourceId: number): RemediationQuestionItem {
  return {
    ...makeMainQuestion(id),
    remediationMeta: {
      round,
      unitId: 'u1',
      palaceId: 1,
      derivedFromQuestionId: sourceId,
      rootSourceId: sourceId,
      savedQuestionId: null,
    },
  } as unknown as RemediationQuestionItem
}

describe('useInlineAiRemediation', () => {
  it('picks a random insert index within the next 4 questions', () => {
    expect(pickRandomInsertIndex(2, 10, () => 0)).toBe(2)
    expect(pickRandomInsertIndex(2, 10, () => 0.99)).toBe(6)
    expect(pickRandomInsertIndex(8, 10, () => 0.99)).toBe(9)
  })

  it('supports blocking wait on wrong answer, manual R2 confirm, and live switch to until_all_correct', async () => {
    const generateForQuestions = vi
      .fn()
      .mockResolvedValueOnce({ items: [makeAiItem(-101, 1, 1)], diagnoses: [] })
      .mockResolvedValueOnce({ items: [makeAiItem(-201, 2, 1)], diagnoses: [] })
    const onAutoImport = vi.fn()
    const mainQuestions = [makeMainQuestion(1), makeMainQuestion(2)]

    const initialPrefs: AiRemediationPrefs = {
      ...DEFAULT_AI_REMEDIATION_PREFS,
      mode: 'automatic',
      triggerTiming: 'blocking',
      placement: 'remediation_block',
      escalation: 'confirm',
    }

    const { result, rerender } = renderHook(
      ({ prefs }) =>
        useInlineAiRemediation({
          roundId: 'r1',
          enabled: true,
          prefs,
          mainQuestions,
          mainQuestionStates: {},
          currentMainIndex: 0,
          generateForQuestions,
          onAutoImportToRemediation: onAutoImport,
        }),
      { initialProps: { prefs: initialPrefs } },
    )

    act(() => {
      result.current.notifyMainQuestionWrong(mainQuestions[0])
    })

    await waitFor(() => {
      expect(result.current.activeEntry?.item.id).toBe(-101)
    })
    expect(onAutoImport).toHaveBeenCalledTimes(1)

    // Answer the R1 inline question wrong -> should stop at manual confirmation
    act(() => {
      result.current.updateInlineState(-101, () => ({ resolved: true, correct: false }))
    })
    expect(result.current.pendingConfirmation?.roundNumber).toBe(1)
    expect(generateForQuestions).toHaveBeenCalledTimes(1)

    // Flip escalation to until_all_correct live -> immediately triggers R2 generation!
    rerender({
      prefs: { ...initialPrefs, escalation: 'until_all_correct' },
    })

    await waitFor(() => {
      expect(generateForQuestions).toHaveBeenCalledTimes(2)
      expect(result.current.activeEntry?.item.id).toBe(-201)
    })
  })
})


const automaticPrefs: AiRemediationPrefs = {
  ...DEFAULT_AI_REMEDIATION_PREFS,
  mode: 'automatic', triggerTiming: 'blocking', placement: 'remediation_block', escalation: 'until_all_correct',
}

function setupDeferred() {
  const callbacks: Array<(value: { items: RemediationQuestionItem[]; diagnoses: [] }) => void> = []
  const generate = vi.fn((_questions, _round, _signal) => new Promise<{ items: RemediationQuestionItem[]; diagnoses: [] }>((resolve) => callbacks.push(resolve)))
  const onImport = vi.fn()
  const onUpdate = vi.fn()
  const questions = [makeMainQuestion(1)]
  const hook = renderHook(({ roundId }) => useInlineAiRemediation({
    roundId, enabled: true, prefs: automaticPrefs, mainQuestions: questions,
    mainQuestionStates: {}, currentMainIndex: 0, generateForQuestions: generate,
    onAutoImportToRemediation: onImport, onUpdateQuestionState: onUpdate,
  }), {
    initialProps: { roundId: 'one' },
    wrapper: ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>,
  })
  return { ...hook, generate, onImport, onUpdate, callbacks, questions }
}

describe('inline generation lifecycle', () => {
  it('does not steal focus after waiting is changed to background', async () => {
    const hook = setupDeferred()
    act(() => hook.result.current.notifyMainQuestionWrong(hook.questions[0]))
    act(() => hook.result.current.dismissBlockingToBackground())
    await act(async () => hook.callbacks[0]({ items: [makeAiItem(-1, 1, 1)], diagnoses: [] }))
    expect(hook.onImport).toHaveBeenCalledOnce()
    expect(hook.result.current.activeEntry).toBeNull()
    expect(hook.result.current.blockingState).toBeNull()
  })

  it('aborts and ignores a response after the round changes', async () => {
    const hook = setupDeferred()
    act(() => hook.result.current.notifyMainQuestionWrong(hook.questions[0]))
    const signal = hook.generate.mock.calls[0][2] as AbortSignal
    hook.rerender({ roundId: 'two' })
    expect(signal.aborted).toBe(true)
    await act(async () => hook.callbacks[0]({ items: [makeAiItem(-1, 1, 1)], diagnoses: [] }))
    expect(hook.onImport).not.toHaveBeenCalled()
    expect(hook.result.current.inFlightCount).toBe(0)
  })

  it('escalates once under StrictMode and shares results with the ledger', async () => {
    const hook = setupDeferred()
    act(() => hook.result.current.notifyMainQuestionWrong(hook.questions[0]))
    await act(async () => hook.callbacks[0]({ items: [makeAiItem(-1, 1, 1)], diagnoses: [] }))
    act(() => hook.result.current.updateInlineState(-1, () => ({ resolved: true, correct: false })))
    await waitFor(() => expect(hook.generate).toHaveBeenCalledTimes(2))
    expect(hook.onUpdate).toHaveBeenCalledOnce()
    act(() => hook.result.current.updateInlineState(-1, (prev) => ({ ...prev, marked: true })))
    expect(hook.generate).toHaveBeenCalledTimes(2)
  })

  it('allows retrying a failed blocking request without duplicating in-flight work', async () => {
    const hook = setupDeferred()
    act(() => hook.result.current.notifyMainQuestionWrong(hook.questions[0]))
    await act(async () => hook.callbacks[0]({ items: [], diagnoses: [] }))
    expect(hook.result.current.blockingState?.error).toBeTruthy()
    act(() => { hook.result.current.retryBlocking(); hook.result.current.retryBlocking() })
    expect(hook.generate).toHaveBeenCalledTimes(2)
  })
})
