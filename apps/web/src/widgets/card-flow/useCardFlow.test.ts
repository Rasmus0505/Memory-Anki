import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CardItem, CardSession } from './cardFlowApi'

const api = vi.hoisted(() => ({ getCardSessionApi: vi.fn(), rateCardApi: vi.fn() }))
vi.mock('./cardFlowApi', () => api)
vi.mock('@/shared/feedback/toast', () => ({ toast: { error: vi.fn() } }))

import { useCardFlow } from './useCardFlow'

function item(unit: string, status: CardItem['status'] = 'unrated'): CardItem {
  return { unit_id: unit, occurrence: 0, kind: 'source', status, rating: null, available_at: null }
}

function session(queue: CardItem[]): CardSession {
  return {
    round: { round_id: 'r1', workspace: 'primary' },
    units: {},
    queue,
    open_index: 0,
    previews: {},
  }
}

describe('useCardFlow', () => {
  beforeEach(() => {
    window.localStorage.clear()
    api.getCardSessionApi.mockReset()
    api.rateCardApi.mockReset()
  })
  afterEach(() => window.localStorage.clear())

  it('评分立刻生效并翻到下一张没评的卡，送达后用服务器队列', async () => {
    api.getCardSessionApi.mockResolvedValue(session([item('a'), item('b', 'rated'), item('c')]))
    const served = [{ ...item('a', 'rated'), rating: 3 }, item('b', 'rated'), item('c')]
    api.rateCardApi.mockResolvedValue({ outcome: {}, queue: served, next_index: 2, previews: {} })
    const { result } = renderHook(() => useCardFlow())
    await waitFor(() => expect(result.current.session).not.toBeNull())

    act(() => result.current.rate(3, { autoAdvance: true }))
    expect(result.current.session?.queue[0]).toMatchObject({ status: 'rated', rating: 3 })
    expect(result.current.index).toBe(2) // 跳过已评的 b
    await waitFor(() => expect(api.rateCardApi).toHaveBeenCalledWith('r1', expect.objectContaining({ unit_id: 'a', rating: 3 })))
    await waitFor(() => expect(result.current.pendingCount).toBe(0))
  })

  it('断网时评分留在本机，计数可见，不丢', async () => {
    api.getCardSessionApi.mockResolvedValue(session([item('a'), item('b')]))
    api.rateCardApi.mockRejectedValue(Object.assign(new Error('offline'), { status: 0 }))
    const { result } = renderHook(() => useCardFlow())
    await waitFor(() => expect(result.current.session).not.toBeNull())

    act(() => result.current.rate(1, { autoAdvance: true }))
    await waitFor(() => expect(api.rateCardApi).toHaveBeenCalled())
    expect(result.current.pendingCount).toBe(1)
    expect(JSON.parse(window.localStorage.getItem('card-flow:pending-ratings') || '[]')).toHaveLength(1)
  })

  it('等待中的重练不能评分', async () => {
    api.getCardSessionApi.mockResolvedValue(session([item('a', 'waiting')]))
    const { result } = renderHook(() => useCardFlow())
    await waitFor(() => expect(result.current.session).not.toBeNull())
    act(() => result.current.rate(3, { autoAdvance: true }))
    expect(api.rateCardApi).not.toHaveBeenCalled()
  })
})
