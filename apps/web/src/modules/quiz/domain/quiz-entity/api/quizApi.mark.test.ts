import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { request } from '@/shared/api/http'
import {
  installStudyTextLibraryForTest,
  resetStudyTextLibraryForTest,
} from '@/shared/study-text/studyTextLibrary'
import { getPalaceQuizQuestionsApi, setPalaceQuizQuestionMarkedApi } from './quizApi'

vi.mock('@/shared/api/http', () => ({ request: vi.fn() }))

const original = { id: 41, palace_id: 7, stem: '题目', marked: false } as PalaceQuizQuestion

beforeEach(() => {
  vi.mocked(request).mockReset()
  resetStudyTextLibraryForTest()
  installStudyTextLibraryForTest({
    editors: [],
    questions_by_palace: { 7: [original], 8: [original] },
    bindings_by_palace: {},
    grouped: { groups: [], ungrouped: [], subjects: [] },
    subjects: { items: [] },
  })
})
afterEach(resetStudyTextLibraryForTest)

describe('question marks across reopening a cached question bank', () => {
  it('keeps a saved mark and cancellation in both owning and aggregated banks', async () => {
    expect((await getPalaceQuizQuestionsApi(7)).items[0].marked).toBe(false)
    for (const marked of [true, false]) {
      const saved = { ...original, marked }
      vi.mocked(request).mockResolvedValueOnce({ item: saved })
      await setPalaceQuizQuestionMarkedApi(41, marked)
      expect((await getPalaceQuizQuestionsApi(7)).items[0].marked).toBe(marked)
      expect((await getPalaceQuizQuestionsApi(8)).items[0].marked).toBe(marked)
    }
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does not change cached marks when saving fails', async () => {
    vi.mocked(request).mockRejectedValueOnce(new Error('save failed'))
    await expect(setPalaceQuizQuestionMarkedApi(41, true)).rejects.toThrow('save failed')
    expect((await getPalaceQuizQuestionsApi(7)).items[0].marked).toBe(false)
  })
})
