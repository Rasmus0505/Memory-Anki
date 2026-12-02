import { describe, expect, it } from 'vitest'
import type { QuizFlowPalace, QuizFlowUnit } from '../model/types'
import { aggregateTallies, palaceTally, unitTally } from './railProgress'

function unit(overrides: Partial<QuizFlowUnit> = {}): QuizFlowUnit {
  return {
    unit_id: 'u1', palace_id: 1, anchor_uid: 'a', node_uids: [], title: '单元',
    question_ids: [1, 2, 3], answered: 0, wrong: 0, rating: null, ready: false, synced_rating: null,
    ...overrides,
  }
}

function palace(overrides: Partial<QuizFlowPalace> = {}): QuizFlowPalace {
  return {
    palace_id: 1, title: '宫', order: 0, question_ids: [1, 2, 3], answered: 0, wrong: 0,
    units: [], sprint: false, skipped: false, ...overrides,
  }
}

const notRated = () => false

describe('unitTally', () => {
  it('无题单元不计入完成', () => {
    expect(unitTally(unit({ question_ids: [] }), false).units).toBe(0)
  })

  it('全部作答即做完，未答全部则未做完', () => {
    expect(unitTally(unit({ answered: 2 }), false).done).toBe(false)
    expect(unitTally(unit({ answered: 3 }), false).done).toBe(true)
  })

  it('标掌握（已写入排期）视为做完', () => {
    expect(unitTally(unit({ answered: 0 }), true).done).toBe(true)
  })

  it('做完但有错题时仍保留错题数', () => {
    const tally = unitTally(unit({ answered: 3, wrong: 1 }), false)
    expect(tally.done).toBe(true)
    expect(tally.wrong).toBe(1)
  })
})

describe('palaceTally', () => {
  it('跳过的宫殿计为做完', () => {
    expect(palaceTally(palace({ skipped: true }), notRated).done).toBe(true)
  })

  it('有单元时：全部有题单元都做完或标掌握，宫殿才算做完', () => {
    const units = [
      unit({ unit_id: 'a', question_ids: [1], answered: 1 }),
      unit({ unit_id: 'b', question_ids: [2, 3], answered: 0 }),
    ]
    const base = palace({ units, answered: 1, question_ids: [1, 2, 3] })
    expect(palaceTally(base, notRated).done).toBe(false)
    expect(palaceTally(base, (u) => u.unit_id === 'b').done).toBe(true)
  })

  it('没有题目的宫殿是无题', () => {
    expect(palaceTally(palace({ question_ids: [] }), notRated).total).toBe(0)
  })
})

describe('aggregateTallies', () => {
  it('学科或章节只有全部有题宫殿都做完时才算做完', () => {
    const done = unitTally(unit({ answered: 3 }), false)
    const open = unitTally(unit({ answered: 1 }), false)
    expect(aggregateTallies([done, done]).done).toBe(true)
    expect(aggregateTallies([done, open]).done).toBe(false)
  })

  it('无题宫殿不拖累完成判断', () => {
    const done = unitTally(unit({ answered: 3 }), false)
    const empty = unitTally(unit({ question_ids: [] }), false)
    expect(aggregateTallies([done, empty]).done).toBe(true)
  })

  it('汇总错题数', () => {
    const a = unitTally(unit({ answered: 1, wrong: 1 }), false)
    const b = unitTally(unit({ answered: 2, wrong: 2 }), false)
    expect(aggregateTallies([a, b]).wrong).toBe(3)
  })
})
