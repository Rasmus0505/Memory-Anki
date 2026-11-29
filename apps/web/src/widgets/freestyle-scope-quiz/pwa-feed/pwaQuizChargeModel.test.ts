import { describe, expect, it } from 'vitest'
import {
  advanceChargeState,
  createInitialChargeState,
  pickChargeTarget,
} from './pwaQuizChargeModel'

describe('pwaQuizChargeModel', () => {
  it('picks variable-ratio targets strictly between 4 and 6', () => {
    expect(pickChargeTarget(() => 0)).toBe(4)
    expect(pickChargeTarget(() => 0.4)).toBe(5)
    expect(pickChargeTarget(() => 0.99)).toBe(6)
  })

  it('increments charge on both correct and wrong answers while resetting combo on wrong', () => {
    const start = { current: 0, target: 4, totalBursts: 0, combo: 0 }
    const s1 = advanceChargeState(start, true, () => 0.5)
    expect(s1.burst).toBeNull()
    expect(s1.next).toEqual({ current: 1, target: 4, totalBursts: 0, combo: 1 })

    const s2 = advanceChargeState(s1.next, false, () => 0.5)
    expect(s2.burst).toBeNull()
    expect(s2.next).toEqual({ current: 2, target: 4, totalBursts: 0, combo: 0 })
  })

  it('triggers a burst when reaching target and rolls a fresh 4-6 target', () => {
    const nearFull = { current: 3, target: 4, totalBursts: 1, combo: 2 }
    const outcome = advanceChargeState(nearFull, true, () => 0.9)
    expect(outcome.burst).not.toBeNull()
    expect(outcome.burst?.target).toBe(4)
    expect(outcome.burst?.count).toBe(2)
    expect(outcome.next).toEqual({ current: 0, target: 6, totalBursts: 2, combo: 3 })
  })

  it('initializes with a valid target', () => {
    const initial = createInitialChargeState(() => 0.2)
    expect(initial.current).toBe(0)
    expect(initial.target).toBe(4)
    expect(initial.combo).toBe(0)
    expect(initial.totalBursts).toBe(0)
  })
})
