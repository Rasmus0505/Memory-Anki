import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { buildWrongStones } from '../pwa-feed/pwaWrongStoneModel'
import { buildChargeStepPlan, chargeStepRate } from '../pwa-feed/pwaQuizJellyAudio'
import { stoneCrackDurationMs, stoneHitCount } from './stoneTiming'
import { useQuizFlowCharge } from './useQuizFlowCharge'
import { StoneShatterHero } from './StoneShatterHero'
import { WrongStoneTray } from './WrongStoneTray'

vi.mock('../pwa-feed/pwaQuizJellyAudio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pwa-feed/pwaQuizJellyAudio')>()
  return {
    ...actual,
    playPwaChargeStep: vi.fn(),
    playPwaChargeBurst: vi.fn(),
  }
})

function makeQuestion(id: number, sourceMeta?: Record<string, unknown>): PalaceQuizQuestion {
  return {
    id,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem: `Q${id}`,
    options: [],
    answer_payload: { correct_option_ids: ['A'] },
    source_meta: sourceMeta ?? null,
  } as unknown as PalaceQuizQuestion
}

const aiFrom = (root: number, round = 1) => ({
  source_kind: 'external_ai_remediation',
  derived_from_question_id: root,
  remediation_round: round,
})

describe('错题石块：随机插入主线的 R 级题', () => {
  it('答对插入题敲碎它追溯到的原错题，插入题本身不再生石', () => {
    const stones = buildWrongStones({
      mainQuestions: [makeQuestion(1), makeQuestion(50, aiFrom(1))],
      mainStates: { 1: { resolved: true, correct: false }, 50: { resolved: true, correct: true } },
      remediationRounds: [],
      activeRemediationItem: null,
    })
    expect(stones).toHaveLength(1)
    expect(stones[0]).toMatchObject({ id: 1, shattered: true })
  })

  it('答错插入题让原石头变硬一级；R2 题沿派生链找回原题', () => {
    const stones = buildWrongStones({
      mainQuestions: [makeQuestion(1), makeQuestion(50, aiFrom(1)), makeQuestion(60, aiFrom(50, 2))],
      mainStates: {
        1: { resolved: true, correct: false },
        50: { resolved: true, correct: false },
        60: { resolved: true, correct: false },
      },
      remediationRounds: [],
      activeRemediationItem: null,
    })
    expect(stones).toHaveLength(1)
    expect(stones[0].shattered).toBe(false)
    expect(stones[0].tier).toBe(3)
  })
})

describe('R 级硬度节奏', () => {
  it('越硬敲得越多、蓄力越久，最多三下', () => {
    expect([1, 2, 3, 5].map(stoneHitCount)).toEqual([1, 2, 3, 3])
    expect(stoneCrackDurationMs(1)).toBeLessThan(stoneCrackDurationMs(2))
    expect(stoneCrackDurationMs(3)).toBe(stoneCrackDurationMs(4))
  })

  it('充能音沿五声音阶单调上行', () => {
    const rates = [1, 2, 3, 4, 5, 6].map(chargeStepRate)
    expect(rates[0]).toBe(1)
    for (let i = 1; i < rates.length; i += 1) expect(rates[i]).toBeGreaterThan(rates[i - 1])
  })

  it('4–6 格充能音频随格数递增音高、音色层与临爆档位', () => {
    for (const target of [4, 5, 6]) {
      const plans = Array.from({ length: target - 1 }, (_, i) => buildChargeStepPlan(i + 1, target))
      expect(plans[0].tier).toBe('action')
      expect(plans[0].spec.layers).toHaveLength(1)
      for (let i = 1; i < plans.length; i += 1) {
        expect(plans[i].degree).toBeGreaterThan(plans[i - 1].degree)
        expect(plans[i].velocity).toBeGreaterThan(plans[i - 1].velocity)
        expect(plans[i].spec.layers.length).toBeGreaterThanOrEqual(plans[i - 1].spec.layers.length)
      }
      const penultimate = plans.at(-1)!
      expect(penultimate.tier).toBe('result')
      expect(penultimate.spec.layers).toHaveLength(3)
      expect(penultimate.overtoneDegree).toBeGreaterThan(penultimate.degree)
    }
  })
})

describe('useQuizFlowCharge', () => {
  beforeEach(() => window.sessionStorage.clear())

  it('关闭时不充能，之后打开也不会给已答题补充能（避免手机/电脑双响）', () => {
    const { result, rerender } = renderHook((props: { enabled: boolean; id: number; resolved: boolean }) =>
      useQuizFlowCharge({
        enabled: props.enabled,
        activeId: props.id,
        activeState: { resolved: props.resolved, correct: true },
        seedLists: [],
      }), { initialProps: { enabled: false, id: 1, resolved: true } })
    expect(result.current.charge.current).toBe(0)
    rerender({ enabled: true, id: 1, resolved: true })
    expect(result.current.charge.current).toBe(0)
    rerender({ enabled: true, id: 2, resolved: false })
    rerender({ enabled: true, id: 2, resolved: true })
    expect(result.current.charge.current).toBe(1)
  })
})

describe('粉碎重演', () => {
  it('R2 先敲两下再碎开并盖章，结束后自动收起', () => {
    vi.useFakeTimers()
    const event = { key: 1, stoneId: 7, tier: 2, variant: 1 as const, allCleared: false }
    render(<StoneShatterHero event={event} />)
    const hero = screen.getByTestId('stone-shatter-hero')
    expect(hero.dataset.heroPhase).toBe('hit')
    act(() => { vi.advanceTimersByTime(stoneCrackDurationMs(2) + 10) })
    expect(screen.getByTestId('stone-shatter-hero').dataset.heroPhase).toBe('burst')
    expect(screen.getAllByText('R2 击碎')).toHaveLength(2)
    act(() => { vi.advanceTimersByTime(3000) })
    expect(screen.queryByTestId('stone-shatter-hero')).toBeNull()
    vi.useRealTimers()
  })

  it('石槽按块显示，超过十块折叠成 +N', () => {
    const stones = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1, variant: (i % 4) as 0 | 1 | 2 | 3, tier: 1, shattered: false,
      isTarget: false, unitId: null, phase: 'resting' as const,
    }))
    render(<WrongStoneTray stones={stones} />)
    expect(screen.getByLabelText('待击碎的错题 12 块')).toBeTruthy()
    expect(screen.getByText('+2')).toBeTruthy()
  })
})
