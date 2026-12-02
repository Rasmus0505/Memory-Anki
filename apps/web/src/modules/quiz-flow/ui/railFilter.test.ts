import { describe, expect, it } from 'vitest'
import { EMPTY_TALLY, type Tally } from './railProgress'
import { foldLabel, groupSettled, rowStatus, rowVisible } from './railFilter'

const tally = (overrides: Partial<Tally>): Tally => ({ ...EMPTY_TALLY, total: 3, units: 1, ...overrides })

describe('rowStatus', () => {
  it('区分无题 / 全对做完 / 有错 / 没做完', () => {
    expect(rowStatus(EMPTY_TALLY)).toBe('empty')
    expect(rowStatus(tally({ answered: 3, done: true }))).toBe('clean')
    expect(rowStatus(tally({ answered: 3, done: true, wrong: 1, openWrong: 1 }))).toBe('wrong')
    // 错题的补漏都补完了：算干净，不再留在「待做」
    expect(rowStatus(tally({ answered: 3, done: true, wrong: 1, openWrong: 0 }))).toBe('clean')
    expect(rowStatus(tally({ answered: 1, wrong: 1, openWrong: 1 }), false, true)).toBe('settled')
    expect(rowStatus(tally({ answered: 1 }))).toBe('open')
    expect(rowStatus(tally({ answered: 0 }), true)).toBe('clean')
  })
})

describe('rowVisible', () => {
  it('待做：做完全对的收起，有错的留着直到改对', () => {
    expect(rowVisible('todo', 'open', false)).toBe(true)
    expect(rowVisible('todo', 'wrong', false)).toBe(true)
    expect(rowVisible('todo', 'clean', false)).toBe(false)
    expect(rowVisible('todo', 'empty', false)).toBe(false)
  })

  it('有错：只留有错题的', () => {
    expect(rowVisible('wrong', 'open', false)).toBe(false)
    expect(rowVisible('wrong', 'wrong', false)).toBe(true)
  })

  it('全部：什么都显示；正在做 / 已勾选的永远显示', () => {
    expect(rowVisible('all', 'clean', false)).toBe(true)
    expect(rowVisible('todo', 'clean', true)).toBe(true)
    expect(rowVisible('wrong', 'open', true)).toBe(true)
  })
})

describe('groupSettled', () => {
  it('整组都做完才算收好；含正在做的不收', () => {
    expect(groupSettled('todo', ['clean', 'empty'], false)).toBe(true)
    expect(groupSettled('todo', ['clean', 'open'], false)).toBe(false)
    expect(groupSettled('todo', ['clean'], true)).toBe(false)
    expect(groupSettled('all', ['clean'], false)).toBe(false)
  })
})

describe('foldLabel', () => {
  it('分开数做完和无题', () => {
    expect(foldLabel(['clean', 'clean', 'empty'])).toBe('已做完 2 · 无题 1')
    expect(foldLabel(['empty'])).toBe('无题 1')
    expect(foldLabel(['clean', 'settled'])).toBe('已做完 1 · 已结算 1')
  })
})
