import { describe, expect, it } from 'vitest'
import type { QuizFlowProgress, QuizFlowSession, QuizFlowUnit } from './types'
import { describeScope, settlementGrade, settlementWarnings, summarizeSettlement, unsettleKeys } from './settlement'

const unit = (id: string, qids: number[], rating: number | null = null): QuizFlowUnit => ({
  unit_id: id, palace_id: 1, anchor_uid: id, node_uids: [], title: id, question_ids: qids,
  answered: 0, wrong: 0, rating: null, ready: false, synced_rating: rating,
})

function fixture(states: QuizFlowProgress['states']) {
  const units = [unit('a', [1, 2], 3), unit('b', [3, 4])]
  const progress = { question_ids: [1, 2, 3, 4], states } as unknown as QuizFlowProgress
  const session = {
    progress,
    map: {
      units,
      subjects: [{ subject_id: 1, name: '史', color: '', chapters: [{ chapter_id: 1, name: '章', palaces: [{
        palace_id: 1, title: '宫', order: 0, question_ids: [1, 2, 3, 4], answered: 0, wrong: 0, units, sprint: false, skipped: false,
      }] }] }],
    },
  } as unknown as QuizFlowSession
  return { session, progress }
}

const ok = { resolved: true, correct: true }
const bad = { resolved: true, correct: false }

describe('summarizeSettlement', () => {
  it('只算范围里的题；错题按补漏是否补完分开', () => {
    const { session, progress } = fixture({ 1: ok, 2: bad, 3: bad })
    const summary = summarizeSettlement(session, progress, ['u:a'], {
      title: 'A', openWrongIds: new Set([3]), ratingOf: (u) => u.synced_rating,
    })
    expect(summary).toMatchObject({ questions: 2, answered: 2, correct: 1, wrong: 1, wrong_cleared: 1, units: 1 })
    expect(summary.rated.map((r) => r.unit_id)).toEqual(['a'])
    expect(settlementWarnings(summary)).toEqual([])
  })

  it('没做完、错题没补完、做了没入排期都要提醒', () => {
    const { session, progress } = fixture({ 3: bad })
    const summary = summarizeSettlement(session, progress, null, {
      title: '本轮', openWrongIds: new Set([3]), ratingOf: (u) => u.synced_rating,
    })
    expect(summary.questions - summary.answered).toBe(3)
    expect(settlementWarnings(summary).map((w) => w.tone)).toEqual(['warn', 'warn', 'info'])
  })
})

describe('settlementGrade', () => {
  it('全对是满分；错题全补完另有评语', () => {
    const base = { title: '', questions: 10, answered: 10, units: 1, rated: [], unrated_touched: 0 }
    expect(settlementGrade({ ...base, correct: 10, wrong: 0, wrong_cleared: 0 }).label).toBe('满分通关')
    expect(settlementGrade({ ...base, correct: 7, wrong: 3, wrong_cleared: 3 }).label).toBe('错题全清')
    expect(settlementGrade({ ...base, correct: 4, wrong: 6, wrong_cleared: 0 }).tone).toBe('bad')
  })
})

describe('unsettleKeys', () => {
  it('撤销部分键；空记录删掉', () => {
    const scope = (id: string, keys: string[]) => ({ id, title: id, keys, settled_at: '', summary: {} as never })
    expect(unsettleKeys([scope('x', ['u:a', 'u:b']), scope('y', ['u:c'])], ['u:b', 'u:c'])).toEqual([scope('x', ['u:a'])])
  })
})

describe('describeScope', () => {
  const u = (id: string, palace: number): QuizFlowUnit => ({
    unit_id: id, palace_id: palace, anchor_uid: id, node_uids: [], title: `单元${id}`, question_ids: [1],
    answered: 0, wrong: 0, rating: null, ready: false, synced_rating: null,
  })
  const p = (id: number, title: string, units: QuizFlowUnit[]) => ({
    palace_id: id, title, order: 0, question_ids: [id], answered: 0, wrong: 0, units, sprint: false, skipped: false,
  })
  const session = {
    map: {
      units: [],
      subjects: [
        { subject_id: 1, name: '中国教育史', color: '', chapters: [
          { chapter_id: 1, name: '第一章', palaces: [p(1, '宫一', [u('a', 1)]), p(2, '宫二', [u('b', 2), u('c', 2)])] },
          { chapter_id: 2, name: '第二章', palaces: [p(3, '宫三', [u('d', 3)])] },
        ] },
        { subject_id: 2, name: '政治', color: '', chapters: [
          { chapter_id: 3, name: '导论', palaces: [p(4, '宫四', [u('e', 4)]), p(5, '宫五', [u('f', 5)])] },
        ] },
      ],
    },
  } as unknown as QuizFlowSession

  it('整科勾满就用学科名', () => {
    expect(describeScope(session, ['u:a', 'u:b', 'u:c', 'u:d'])).toEqual({ title: '中国教育史', kind: '学科', detail: '共 3 座宫殿' })
  })
  it('整章勾满用章名，再加零散宫殿', () => {
    expect(describeScope(session, ['u:a', 'u:b', 'u:c', 'u:e'])).toMatchObject({ title: '第一章、单元e', kind: '勾选范围' })
  })
  it('只勾了宫殿里部分单元写清楚', () => {
    expect(describeScope(session, ['u:b']).title).toBe('单元b')
    expect(describeScope(session, ['u:b', 'u:c', 'u:d', 'u:e', 'u:f'])).toMatchObject({ title: '宫二 等 3 处', detail: '1 个学科 + 2 座宫殿' })
  })
})
