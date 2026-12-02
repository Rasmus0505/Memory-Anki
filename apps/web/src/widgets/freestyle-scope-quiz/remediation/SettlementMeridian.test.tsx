import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettlementMeridian } from './SettlementMeridian'
import type { PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

const unit = (unitId: string, patch: Partial<UnitLiveSnapshot>): UnitLiveSnapshot =>
  ({ unitId, cardId: unitId, palaceId: 1, palaceTitle: '古代教育', title: `单元${unitId}`, hasQuestions: true, phase: 'untested', finalizedBy: null, ...patch }) as UnitLiveSnapshot

const clearedPalace = {
  palaceId: 1,
  title: '古代教育',
  units: [
    unit('1', { phase: 'final_passed', finalizedBy: 'direct' }),
    unit('2', { phase: 'final_passed', finalizedBy: 'remediated' }),
  ],
  cleared: true,
} as unknown as PalaceLiveSnapshot

describe('SettlementMeridian', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows the cleared headline and summary, and lights nodes in sequence', () => {
    vi.useFakeTimers()
    render(<SettlementMeridian palace={clearedPalace} open onOpenChange={() => undefined} />)

    expect(screen.getByText('「古代教育」打通')).toBeTruthy()
    expect(screen.getByText('已掌握 2/2 · 攻克 1')).toBeTruthy()

    const nodes = screen.getAllByRole('button', { name: /单元/ })
    expect(nodes).toHaveLength(2)
    expect(nodes[0].getAttribute('class')).toContain('sm-node')

    // each reveal step schedules the next timer only after React commits, so advance one step per act
    for (let i = 0; i < 6; i += 1) {
      act(() => {
        vi.advanceTimersByTime(400)
      })
    }
    expect(nodes[1].getAttribute('class')).toContain('sm-shown')
  })

  it('reveals a node detail when the node is pressed', () => {
    render(<SettlementMeridian palace={clearedPalace} open onOpenChange={() => undefined} />)
    const conquered = screen.getByRole('button', { name: '单元2：攻克' })
    fireEvent.click(conquered)
    expect(screen.getByText('单元2 · 攻克 · 错后经补漏闭环做对')).toBeTruthy()
  })

  it('renders nothing without a palace', () => {
    const { container } = render(<SettlementMeridian palace={null} open onOpenChange={() => undefined} />)
    expect(container.textContent).toBe('')
  })
})
