import { describe, expect, it } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { DEFAULT_ATTACK_PACK_CONFIG } from './attackPackConfig'
import { deferAttackBatchSources, isAttackSourceComplete, selectAttackBatchIds } from './attackPackBatch'
const questions = Array.from({ length: 11 }, (_, i) => ({ id: i + 1 }) as PalaceQuizQuestion)
const item = (id: number, parent: number) => ({ id, remediationMeta: { derivedFromQuestionId: parent } }) as Parameters<typeof isAttackSourceComplete>[1][number]
const pass = { resolved: true, correct: true }
const fail = { resolved: true, correct: false }
describe('attack pack batch', () => {
  it('ceil percentage uses frozen initial total and clamps remaining in stable order', () => {
    const config = { ...DEFAULT_ATTACK_PACK_CONFIG, sourceCountMode: 'percent' as const, sourcePercent: 20 }
    expect(selectAttackBatchIds(undefined, questions, config)).toEqual([1, 2, 3])
    const batch = { questionIds: questions.map(q => q.id), exportedIds: [1,2,3,4,5,6,7,8,9], activeSourceIds: [7,8,9] }
    expect(selectAttackBatchIds(batch, [...questions].reverse(), config)).toEqual([10,11])
  })
  it('selects fixed count or all without repeating exported questions', () => {
    expect(selectAttackBatchIds(undefined, questions, { ...DEFAULT_ATTACK_PACK_CONFIG, sourceCountMode: 'count', sourceCount: 2 })).toEqual([1,2])
    expect(selectAttackBatchIds({ questionIds: [3,2,1], exportedIds: [3], activeSourceIds: [3] }, questions, DEFAULT_ATTACK_PACK_CONFIG)).toEqual([2,1])
  })
  it('exports twenty original questions as ten plus ten without duplication', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({ id: index + 1 }) as PalaceQuizQuestion)
    const config = { ...DEFAULT_ATTACK_PACK_CONFIG, sourceCountMode: 'count' as const, sourceCount: 10 }
    const first = selectAttackBatchIds(undefined, twenty, config)
    const second = selectAttackBatchIds({ questionIds: twenty.map(q => q.id), exportedIds: first, activeSourceIds: first }, twenty, config)
    expect(first).toHaveLength(10)
    expect(second).toHaveLength(10)
    expect(new Set([...first, ...second]).size).toBe(20)
    expect(second[0]).toBe(11)
  })
  it('never clears copied-only or uncovered roots', () => {
    expect(isAttackSourceComplete(1, [], {})).toBe(false)
    expect(isAttackSourceComplete(2, [item(-1,1)], { [-1]: pass })).toBe(false)
  })
  it('requires every sibling and every descendant; a wrong leaf blocks indefinitely', () => {
    const items = [item(-1,1), item(-2,1), item(-3,-1), item(-4,-3)]
    expect(isAttackSourceComplete(1, items, { [-1]: fail, [-2]: pass, [-3]: fail, [-4]: pass })).toBe(true)
    expect(isAttackSourceComplete(1, items, { [-1]: fail, [-2]: pass, [-3]: fail, [-4]: fail })).toBe(false)
    expect(isAttackSourceComplete(1, items, { [-1]: fail, [-3]: fail, [-4]: pass })).toBe(false)
    expect(isAttackSourceComplete(1, items, { [-2]: pass, [-3]: fail, [-4]: pass })).toBe(false)
  })
  it('does not accept cycles', () => {
    expect(isAttackSourceComplete(1, [item(-1,1), item(1,-1)], { [-1]: pass, 1: pass })).toBe(false)
  })
  it('honors waived and passed source dispositions even when missing or failed', () => {
    expect(isAttackSourceComplete(1, [], {}, { 1: 'waived' })).toBe(true)
    expect(isAttackSourceComplete(2, [item(-1, 2)], { [-1]: fail }, { 2: 'passed' })).toBe(true)
    expect(isAttackSourceComplete(3, [], {}, { 1: 'waived' })).toBe(false)
  })
  it('defers unfinished sources to the tail and unlocks the next batch', () => {
    const batch = {
      questionIds: [1, 2, 3, 4, 5],
      exportedIds: [1, 2],
      activeSourceIds: [1, 2],
      hasImportedQuestions: true,
    }
    const deferred = deferAttackBatchSources(batch, [2])
    expect(deferred.questionIds).toEqual([1, 3, 4, 5, 2])
    expect(deferred.exportedIds).toEqual([1])
    expect(deferred.activeSourceIds).toEqual([1])
    const nextIds = selectAttackBatchIds(deferred, questions.slice(0, 5), {
      ...DEFAULT_ATTACK_PACK_CONFIG,
      sourceCountMode: 'count',
      sourceCount: 2,
    })
    expect(nextIds).toEqual([3, 4])
  })
})
