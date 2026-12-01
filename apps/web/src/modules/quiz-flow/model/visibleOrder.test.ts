import { describe, expect, it } from 'vitest'
import type { QuizFlowProgress, QuizFlowSession } from './types'
import { firstOpenIndex, inStudyScope, resumeIndex, studyScope } from './visibleOrder'

const progressWith = (done: number[]) => ({
  states: Object.fromEntries(done.map((id) => [id, { resolved: true }])),
}) as unknown as QuizFlowProgress

describe('resumeIndex', () => {
  const ids = [1, 2, 3, 4, 5]

  it('continues after the furthest answered question, not at an earlier gap', () => {
    const progress = progressWith([1, 3])
    expect(resumeIndex(progress, ids)).toBe(3)
    expect(firstOpenIndex(progress, ids)).toBe(1)
  })

  it('wraps back to the earliest gap when nothing is left after the frontier', () => {
    expect(resumeIndex(progressWith([1, 3, 4, 5]), ids)).toBe(1)
  })

  it('starts at the first question and returns null when all are done', () => {
    expect(resumeIndex(progressWith([]), ids)).toBe(0)
    expect(resumeIndex(progressWith(ids), ids)).toBeNull()
  })
})

describe('studyScope', () => {
  const session = {
    map: {
      subjects: [{
        chapters: [{
          palaces: [
            { palace_id: 1, title: '民国教育', question_ids: [1, 2, 3], units: [
              { unit_id: 'a', palace_id: 1, question_ids: [1, 2] },
              { unit_id: 'b', palace_id: 1, question_ids: [3] },
            ] },
            { palace_id: 2, title: '整宫', question_ids: [9], units: [] },
          ],
        }],
      }],
      units: [],
    },
  } as unknown as QuizFlowSession

  it('treats an empty selection as everything', () => {
    const scope = studyScope(session, [])
    expect(scope.all).toBe(true)
    expect(scope.label).toBe('全部题目')
    expect(inStudyScope(scope, { id: 999, unitId: 'zzz', palaceId: 77 })).toBe(true)
  })

  it('matches by question, unit and whole-palace membership', () => {
    const scope = studyScope(session, ['u:a', 'p:2'])
    expect(scope.all).toBe(false)
    expect(scope.label).toBe('民国教育（1 个单元）、整宫')
    expect(inStudyScope(scope, { id: 1 })).toBe(true)
    expect(inStudyScope(scope, { id: 3, unitId: 'b', palaceId: 1 })).toBe(false)
    // 上一轮带来的错题：题号不在本轮，但单元在范围里
    expect(inStudyScope(scope, { id: 500, unitId: 'a', palaceId: 1 })).toBe(true)
    expect(inStudyScope(scope, { id: 501, unitId: 'palace:2', palaceId: 2 })).toBe(true)
  })
})
