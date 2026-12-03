import { describe, expect, it } from 'vitest'
import type { QuizFlowSession, QuizFlowUnit } from '../model/types'
import { hydrateQuizFlowSession } from './quizFlowApi'

function unit(id: string): QuizFlowUnit {
  return { unit_id: id, palace_id: 1, anchor_uid: id, node_uids: [], title: id, question_ids: [], answered: 0, wrong: 0, rating: null, ready: false, synced_rating: null }
}

describe('hydrateQuizFlowSession', () => {
  it('links each palace to the shared unit objects by id (server sends units once)', () => {
    const units = [unit('u1'), unit('u2')]
    const session = {
      map: {
        units,
        subjects: [{ subject_id: 1, name: 's', color: '', chapters: [{ chapter_id: 1, name: 'c', palaces: [
          { palace_id: 1, title: 'p', order: 0, question_ids: [], answered: 0, wrong: 0, unit_ids: ['u2', 'gone', 'u1'], sprint: false, skipped: false },
          { palace_id: 2, title: 'q', order: 1, question_ids: [], answered: 0, wrong: 0, units: [unit('old')], sprint: false, skipped: false },
        ] }] }],
        roots: {}, question_nodes: {},
      },
    } as unknown as QuizFlowSession
    const palaces = hydrateQuizFlowSession(session).map.subjects[0].chapters[0].palaces
    expect(palaces[0].units).toEqual([units[1], units[0]])
    expect(palaces[0].units[0]).toBe(units[1])
    // 旧版服务器还在整份发单元：原样保留
    expect(palaces[1].units.map((u) => u.unit_id)).toEqual(['old'])
  })
})
