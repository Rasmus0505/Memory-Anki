import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureFreestyleSprintPlanApi, rebalanceFreestyleSprintPlanApi, type FreestyleSprintPlanResponse } from '../api/freestyleApi'
import { useFreestyleSprintPlan } from './useFreestyleSprintPlan'

vi.mock('../api/freestyleApi', () => ({
  ensureFreestyleSprintPlanApi: vi.fn(),
  rebalanceFreestyleSprintPlanApi: vi.fn(),
}))
const plan = { target_date: '2026-12-10', total_palaces: 1 } as FreestyleSprintPlanResponse
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
beforeEach(() => vi.resetAllMocks())

describe('useFreestyleSprintPlan', () => {
  it('does not load an inactive or isolated workspace', () => {
    const { result } = renderHook(() => useFreestyleSprintPlan(false))
    expect(ensureFreestyleSprintPlanApi).not.toHaveBeenCalled()
    expect(result.current.plan).toBeNull()
  })

  it('loads again for a new round and ignores the previous response', async () => {
    const first = deferred<FreestyleSprintPlanResponse>()
    vi.mocked(ensureFreestyleSprintPlanApi).mockReturnValueOnce(first.promise).mockResolvedValueOnce(plan)
    const { result, rerender } = renderHook(({ round }) => useFreestyleSprintPlan(true, round), { initialProps: { round: 'a' } })
    rerender({ round: 'b' })
    await waitFor(() => expect(result.current.plan).toBe(plan))
    await act(async () => { first.resolve({ ...plan, total_palaces: 99 }) })
    expect(result.current.plan?.total_palaces).toBe(1)
    expect(ensureFreestyleSprintPlanApi).toHaveBeenCalledTimes(2)
  })

  it('prevents duplicate rebalances and an older read overwriting a rebalance', async () => {
    const read = deferred<FreestyleSprintPlanResponse>()
    const write = deferred<FreestyleSprintPlanResponse>()
    vi.mocked(ensureFreestyleSprintPlanApi).mockReturnValue(read.promise)
    vi.mocked(rebalanceFreestyleSprintPlanApi).mockReturnValue(write.promise)
    const { result } = renderHook(() => useFreestyleSprintPlan())
    let pending!: Promise<FreestyleSprintPlanResponse | null>
    act(() => {
      pending = result.current.rebalance()
      void result.current.rebalance()
      void result.current.reload()
    })
    expect(rebalanceFreestyleSprintPlanApi).toHaveBeenCalledTimes(1)
    await act(async () => { read.resolve({ ...plan, total_palaces: 99 }) })
    expect(result.current.plan).toBeNull()
    await act(async () => { write.resolve(plan); await pending })
    expect(result.current.plan).toBe(plan)
    expect(result.current.rebalancing).toBe(false)
  })

  it('reports a failed load and allows retry', async () => {
    vi.mocked(ensureFreestyleSprintPlanApi).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(plan)
    const { result } = renderHook(() => useFreestyleSprintPlan())
    await waitFor(() => expect(result.current.error).toBe('offline'))
    await act(async () => { await result.current.reload() })
    expect(result.current.error).toBe('')
    expect(result.current.plan).toBe(plan)
  })
})
