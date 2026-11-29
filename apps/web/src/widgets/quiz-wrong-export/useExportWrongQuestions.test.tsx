import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { useExportWrongQuestions } from './useExportWrongQuestions'
const question = { id: 1, stem: '题目', question_type: 'multiple_choice', options: [{ id: 'A', text: '答案' }], answer_payload: { correct_option_id: 'A' }, analysis: '' } as PalaceQuizQuestion
afterEach(() => vi.unstubAllGlobals())
describe('export result', () => {
  it('reports clipboard failure rather than claiming completion', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    const { result } = renderHook(() => useExportWrongQuestions())
    let success: boolean | undefined
    await act(async () => { success = await result.current.exportWrongQuestions([question], 'wrong-only') })
    expect(success).toBe(false)
    expect(result.current.exporting).toBeNull()
  })
  it('returns success only after clipboard resolves', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { result } = renderHook(() => useExportWrongQuestions())
    let success: boolean | undefined
    await act(async () => { success = await result.current.exportWrongQuestions([question], 'wrong-only') })
    expect(success).toBe(true)
    expect(writeText).toHaveBeenCalledTimes(1)
  })
})
