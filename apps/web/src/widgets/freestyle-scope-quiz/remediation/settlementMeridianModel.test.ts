import { describe, expect, it } from 'vitest'
import {
  buildSettlementMeridian,
  classifyUnitState,
  layoutSerpentine,
} from './settlementMeridianModel'
import type { PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

const unit = (unitId: string, patch: Partial<UnitLiveSnapshot>): UnitLiveSnapshot =>
  ({
    unitId,
    cardId: unitId,
    palaceId: 1,
    palaceTitle: '宫殿',
    title: `单元${unitId}`,
    hasQuestions: true,
    phase: 'untested',
    finalizedBy: null,
    ...patch,
  }) as UnitLiveSnapshot

const palace = (units: UnitLiveSnapshot[]): PalaceLiveSnapshot =>
  ({
    palaceId: 1,
    title: '古代教育',
    units,
    cleared: units.every((item) => item.phase === 'final_passed'),
  }) as PalaceLiveSnapshot

describe('classifyUnitState', () => {
  it('maps first-time passes to mastered and remediated passes to conquered', () => {
    expect(classifyUnitState(unit('a', { phase: 'final_passed', finalizedBy: 'direct' }))?.state).toBe('mastered')
    expect(classifyUnitState(unit('b', { phase: 'final_passed', finalizedBy: 'remediated' }))?.state).toBe('conquered')
  })

  it('treats weak or remediating units as learning (the blocked point)', () => {
    expect(classifyUnitState(unit('c', { phase: 'weak_pending' }))?.state).toBe('learning')
    expect(classifyUnitState(unit('d', { phase: 'remediating' }))?.state).toBe('learning')
    expect(classifyUnitState(unit('e', { phase: 'in_progress' }))?.state).toBe('learning')
  })

  it('keeps untested units untouched and drops units without questions', () => {
    expect(classifyUnitState(unit('f', { phase: 'untested' }))?.state).toBe('untouched')
    expect(classifyUnitState(unit('g', { phase: 'no_questions' }))).toBeNull()
  })
})

describe('layoutSerpentine', () => {
  it('wraps into rows and reverses direction on odd rows', () => {
    const { points, height } = layoutSerpentine(6)
    expect(points).toHaveLength(6)
    expect(points[0].y).toBe(points[3].y)
    expect(points[4].y).toBeGreaterThan(points[0].y)
    // row 2 starts on the right, so its first node is to the right of its last
    expect(points[4].x).toBeGreaterThan(points[5].x)
    expect(height).toBeGreaterThan(points[5].y)
  })

  it('handles empty input', () => {
    expect(layoutSerpentine(0).points).toEqual([])
  })
})

describe('buildSettlementMeridian', () => {
  it('excludes question-less units and counts states', () => {
    const meridian = buildSettlementMeridian(
      palace([
        unit('1', { phase: 'final_passed', finalizedBy: 'direct' }),
        unit('2', { phase: 'final_passed', finalizedBy: 'remediated' }),
        unit('3', { phase: 'weak_pending' }),
        unit('4', { phase: 'no_questions' }),
      ]),
    )
    expect(meridian.nodes.map((node) => node.unitId)).toEqual(['1', '2', '3'])
    expect(meridian.counts).toEqual({ untouched: 0, learning: 1, mastered: 1, conquered: 1 })
    expect(meridian.cleared).toBe(false)
  })

  it('lights channels from passed nodes and stalls the one into a learning node', () => {
    const meridian = buildSettlementMeridian(
      palace([
        unit('1', { phase: 'final_passed', finalizedBy: 'direct' }),
        unit('2', { phase: 'weak_pending' }),
        unit('3', { phase: 'untested' }),
      ]),
    )
    const [first, second] = meridian.links
    expect(first.lit).toBe(true)
    expect(first.stalled).toBe(true)
    expect(second.lit).toBe(false)
    expect(second.stalled).toBe(false)
  })

  it('reports cleared only when every question-bearing unit has passed', () => {
    const meridian = buildSettlementMeridian(
      palace([
        unit('1', { phase: 'final_passed', finalizedBy: 'direct' }),
        unit('2', { phase: 'final_passed', finalizedBy: 'remediated' }),
      ]),
    )
    expect(meridian.cleared).toBe(true)
    expect(meridian.links.every((link) => link.lit)).toBe(true)
  })
})
