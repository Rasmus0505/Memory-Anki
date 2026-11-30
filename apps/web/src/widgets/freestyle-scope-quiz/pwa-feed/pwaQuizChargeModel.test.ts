import { describe, expect, it } from 'vitest'
import {
  advanceChargeState,
  createInitialChargeState,
  isChargeAnticipating,
  pickChargeTarget,
} from './pwaQuizChargeModel'

describe('pwaQuizChargeModel', () => {
  it('picks variable-ratio targets strictly between 4 and 6', () => {
    expect(pickChargeTarget(() => 0)).toBe(4)
    expect(pickChargeTarget(() => 0.4)).toBe(5)
    expect(pickChargeTarget(() => 0.99)).toBe(6)
  })

  it('tracks per-slot outcomes (ok/bad) on both correct and wrong answers while resetting combo on wrong', () => {
    const start = { current: 0, target: 4, totalBursts: 0, combo: 0, slots: [] }
    const s1 = advanceChargeState(start, true, () => 0.5)
    expect(s1.burst).toBeNull()
    expect(s1.stepOutcome).toBe('ok')
    expect(s1.next).toEqual({
      current: 1,
      target: 4,
      totalBursts: 0,
      combo: 1,
      slots: ['ok'],
    })

    const s2 = advanceChargeState(s1.next, false, () => 0.5)
    expect(s2.burst).toBeNull()
    expect(s2.stepOutcome).toBe('bad')
    expect(s2.next).toEqual({
      current: 2,
      target: 4,
      totalBursts: 0,
      combo: 0,
      slots: ['ok', 'bad'],
    })
  })

  it('detects penultimate anticipation state (1 slot away from burst)', () => {
    expect(isChargeAnticipating({ current: 2, target: 4 })).toBe(false)
    expect(isChargeAnticipating({ current: 3, target: 4 })).toBe(true)
    expect(isChargeAnticipating({ current: 4, target: 5 })).toBe(true)
    expect(isChargeAnticipating({ current: 5, target: 6 })).toBe(true)
  })

  it('triggers a burst with perfect flag when all slots are correct, and non-perfect when any slot was wrong', () => {
    const perfectNearFull = {
      current: 3,
      target: 4,
      totalBursts: 1,
      combo: 3,
      slots: ['ok', 'ok', 'ok'] as ('ok' | 'bad')[],
    }
    const perfectOutcome = advanceChargeState(perfectNearFull, true, () => 0.9)
    expect(perfectOutcome.burst).not.toBeNull()
    expect(perfectOutcome.burst?.target).toBe(4)
    expect(perfectOutcome.burst?.count).toBe(2)
    expect(perfectOutcome.burst?.perfect).toBe(true)
    expect(perfectOutcome.burst?.slots).toEqual(['ok', 'ok', 'ok', 'ok'])
    expect(perfectOutcome.next).toEqual({
      current: 0,
      target: 6,
      totalBursts: 2,
      combo: 4,
      slots: [],
    })

    const mixedNearFull = {
      current: 3,
      target: 4,
      totalBursts: 0,
      combo: 1,
      slots: ['ok', 'bad', 'ok'] as ('ok' | 'bad')[],
    }
    const mixedOutcome = advanceChargeState(mixedNearFull, true, () => 0.1)
    expect(mixedOutcome.burst?.perfect).toBe(false)
    expect(mixedOutcome.burst?.slots).toEqual(['ok', 'bad', 'ok', 'ok'])
  })

  it('initializes with a valid target and empty slots', () => {
    const initial = createInitialChargeState(() => 0.2)
    expect(initial.current).toBe(0)
    expect(initial.target).toBe(4)
    expect(initial.combo).toBe(0)
    expect(initial.totalBursts).toBe(0)
    expect(initial.slots).toEqual([])
  })
})
