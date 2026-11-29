import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { request } from '@/shared/api/http'
import { useAutomaticRemediation } from './useAutomaticRemediation'
import type { RemediationParseResult } from './remediationJsonParser'

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }))
const parsed = { items: [{ id: -1 }], errors: [] } as unknown as RemediationParseResult

describe('automatic remediation', () => {
  beforeEach(() => vi.clearAllMocks())
  it('waits for explicit start and generates isolated palace requests', async () => {
    vi.mocked(request).mockResolvedValue({ text: '[]' })
    const { result } = renderHook(() => useAutomaticRemediation('round-a'))
    expect(request).not.toHaveBeenCalled()
    await act(async () => { await result.current.generate(async () => [
      { palaceId: 1, prompt: 'one' }, { palaceId: 2, prompt: 'two' },
    ], {}, () => parsed) })
    expect(request).toHaveBeenCalledTimes(2)
    expect(result.current.status.phase).toBe('ready')
    expect(result.current.status.items).toHaveLength(2)
    expect(result.current.status.completed).toBe(2)
  })
  it('commits only when every generation job succeeds', async () => {
    const committed = vi.fn()
    vi.mocked(request).mockRejectedValueOnce(new Error('failed'))
    const { result } = renderHook(() => useAutomaticRemediation('round-b'))
    await act(async () => { await result.current.generate(async () => [{ palaceId: 1, prompt: 'one' }], {}, () => parsed, undefined, committed) })
    expect(committed).not.toHaveBeenCalled()
    vi.mocked(request).mockResolvedValueOnce({ text: '[]' })
    await act(async () => { await result.current.generate(async () => [{ palaceId: 1, prompt: 'one' }], {}, () => parsed, undefined, committed) })
    expect(committed).toHaveBeenCalledTimes(1)
  })
  it('discards late results when learning round changes', async () => {
    let finish!: (value: { text: string }) => void
    vi.mocked(request).mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const { result, rerender } = renderHook(({ round }) => useAutomaticRemediation(round), { initialProps: { round: 'old' } })
    let pending!: Promise<void>
    await act(async () => { pending = result.current.generate(async () => [{ palaceId: 1, prompt: 'old' }], {}, () => parsed) })
    rerender({ round: 'new' })
    await act(async () => { finish({ text: '[]' }); await pending })
    expect(result.current.status.phase).toBe('idle')
    expect(result.current.status.items).toEqual([])
  })
  it('rejects source IDs outside the requested palace group', async () => {
    vi.mocked(request).mockResolvedValue({ text: '[]' })
    const { result } = renderHook(() => useAutomaticRemediation('round-a'))
    await act(async () => { await result.current.generate(async () => [{ palaceId: 1, prompt: 'one', sourceQuestionIds: [7] }], {}, () => ({ items: [{ id: -1, remediationMeta: { derivedFromQuestionId: 999, palaceId: 1 } }], errors: [] }) as unknown as RemediationParseResult) })
    expect(result.current.status.phase).toBe('error')
    expect(result.current.status.items).toHaveLength(0)
    expect(result.current.status.skipped).toBe(1)
  })
  it('preserves already generated palace results after a later error', async () => {
    vi.mocked(request).mockResolvedValueOnce({ text: '[]' }).mockRejectedValueOnce(new Error('relay error'))
    const { result } = renderHook(() => useAutomaticRemediation('round-a'))
    await act(async () => { await result.current.generate(async () => [{ palaceId: 1, prompt: 'one' }, { palaceId: 2, prompt: 'two' }], {}, () => parsed) })
    expect(result.current.status.phase).toBe('error')
    expect(result.current.status.items).toHaveLength(1)
    expect(result.current.status.error).toBe('relay error')
  })
})
