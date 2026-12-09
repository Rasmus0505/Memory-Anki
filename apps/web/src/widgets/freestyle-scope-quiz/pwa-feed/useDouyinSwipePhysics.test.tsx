import { useRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  computeReleaseVelocity,
  computeRubberBandOffset,
  PWA_SWIPE_CARD_GAP_PX,
  useDouyinSwipePhysics,
} from './useDouyinSwipePhysics'

function Harness({
  cardKey = 'q1',
  hasPrev = true,
  hasNext = true,
  disabled = false,
  onCommitNext = vi.fn(),
  onCommitPrev = vi.fn(),
}: {
  cardKey?: string
  hasPrev?: boolean
  hasNext?: boolean
  disabled?: boolean
  onCommitNext?: () => void
  onCommitPrev?: () => void
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const scrollBodyRef = useRef<HTMLDivElement | null>(null)
  const { neighborDir, touchPrimed, suppressEnterAnim } = useDouyinSwipePhysics({
    stageRef,
    trackRef,
    scrollBodyRef,
    cardKey,
    disabled,
    hasPrev,
    hasNext,
    onCommitNext,
    onCommitPrev,
  })
  return (
    <div ref={stageRef} data-testid="stage">
      <div
        ref={trackRef}
        data-testid="track"
        data-neighbor={String(neighborDir)}
        data-primed={String(touchPrimed)}
        data-suppress={String(suppressEnterAnim)}
      >
        <div ref={scrollBodyRef} data-testid="body" data-qf-scroll="">
          {cardKey}
        </div>
      </div>
    </div>
  )
}

function setStageHeight(el: HTMLElement, height: number) {
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: height })
}

describe('useDouyinSwipePhysics', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('tracks finger 1:1 on GPU transform, mounts next neighbor, and smoothly glides to commit', () => {
    vi.useFakeTimers()
    const onCommitNext = vi.fn()
    render(<Harness hasNext hasPrev={false} onCommitNext={onCommitNext} />)

    const stage = screen.getByTestId('stage')
    const track = screen.getByTestId('track')
    setStageHeight(stage, 600)

    fireEvent.touchStart(stage, { touches: [{ clientX: 150, clientY: 500 }] })
    fireEvent.touchMove(stage, { touches: [{ clientX: 150, clientY: 480 }] })
    // Locked past 6px deadzone (origin = 494); moving to 344 gives 1:1 -150px transform
    fireEvent.touchMove(stage, { touches: [{ clientX: 150, clientY: 344 }] })

    expect(track.dataset.neighbor).toBe('1')
    expect(track.style.transform).toBe('translate3d(0, -150px, 0)')

    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 150, clientY: 344 }] })

    // Smoothly glides from release point to -(600 + 12)px before invoking commit
    expect(track.style.transform).toBe(`translate3d(0, -${600 + PWA_SWIPE_CARD_GAP_PX}px, 0)`)
    expect(track.style.transition).toContain('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(onCommitNext).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(320)
    })
    expect(onCommitNext).toHaveBeenCalledTimes(1)
  })

  it('springs back smoothly without committing on a short slow drag', () => {
    vi.useFakeTimers()
    const onCommitNext = vi.fn()
    render(<Harness hasNext onCommitNext={onCommitNext} />)

    const stage = screen.getByTestId('stage')
    const track = screen.getByTestId('track')
    setStageHeight(stage, 600)

    vi.setSystemTime(1000)
    fireEvent.touchStart(stage, { touches: [{ clientX: 150, clientY: 500 }] })
    vi.setSystemTime(1200)
    fireEvent.touchMove(stage, { touches: [{ clientX: 150, clientY: 490 }] })
    vi.setSystemTime(1500)
    fireEvent.touchMove(stage, { touches: [{ clientX: 150, clientY: 465 }] })
    vi.setSystemTime(1650)
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 150, clientY: 465 }] })

    expect(onCommitNext).not.toHaveBeenCalled()
    expect(track.style.transform).toBe('translate3d(0, 0px, 0)')
    expect(track.style.transition).toContain('230ms')

    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(track.dataset.neighbor).toBe('0')
    expect(onCommitNext).not.toHaveBeenCalled()
  })

  it('respects inner scrollable panel and yields to native scroll when content overflows', () => {
    const onCommitNext = vi.fn()
    render(<Harness hasNext onCommitNext={onCommitNext} />)

    const stage = screen.getByTestId('stage')
    const body = screen.getByTestId('body')
    const track = screen.getByTestId('track')
    setStageHeight(stage, 600)
    Object.defineProperty(body, 'scrollTop', { configurable: true, value: 0 })
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 900 })

    fireEvent.touchStart(body, { touches: [{ clientX: 150, clientY: 400 }] })
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 200 }] })
    fireEvent.touchEnd(body, { changedTouches: [{ clientX: 150, clientY: 200 }] })

    expect(track.dataset.neighbor).toBe('0')
    expect(onCommitNext).not.toHaveBeenCalled()
  })

  it('computes instantaneous rolling velocity after a pause and rubber-bands at edges', () => {
    const vy = computeReleaseVelocity(
      [
        { y: 500, t: 1000 },
        { y: 498, t: 1450 },
        { y: 440, t: 1500 },
      ],
      440,
      1500,
      500,
      1000,
    )
    // Rolling window (last 95ms) sees the fast -58px / 50ms flick (-1.16 px/ms), not diluted by 450ms hold
    expect(vy).toBeLessThan(-1)

    const edgeSmall = computeRubberBandOffset(-100, 600)
    const edgeHuge = computeRubberBandOffset(-1000, 600)
    expect(edgeSmall).toBeLessThan(0)
    expect(Math.abs(edgeSmall)).toBeLessThan(100)
    expect(Math.abs(edgeHuge)).toBeLessThan(200)
  })

  it('hands off seamlessly from inner scroll to next-card swipe when reaching bottom without lifting finger', () => {
    vi.useFakeTimers()
    const onCommitNext = vi.fn()
    render(<Harness hasNext onCommitNext={onCommitNext} />)

    const stage = screen.getByTestId('stage')
    const body = screen.getByTestId('body')
    const track = screen.getByTestId('track')
    setStageHeight(stage, 600)

    let scrollTop = 450
    Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => scrollTop })
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 900 })

    // Touch starts while 50px from bottom -> primes neighbors & locks to inner scroll first
    fireEvent.touchStart(body, { touches: [{ clientX: 150, clientY: 500 }] })
    expect(track.dataset.primed).toBe('true')
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 470 }] })
    expect(track.dataset.neighbor).toBe('0')

    // Native scroll reaches bottom (scrollTop + clientHeight === scrollHeight)
    scrollTop = 500
    // Pulling 10px past bottom engages seamless handoff (origin resets to 460 -> 0px jump)
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 460 }] })
    expect(track.style.transform).toBe('translate3d(0, 0px, 0)')

    // Continuing to pull up by 130px tracks 1:1 and mounts next neighbor
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 330 }] })
    expect(track.dataset.neighbor).toBe('1')
    expect(track.style.transform).toBe('translate3d(0, -130px, 0)')

    fireEvent.touchEnd(body, { changedTouches: [{ clientX: 150, clientY: 330 }] })
    act(() => {
      vi.advanceTimersByTime(320)
    })
    expect(onCommitNext).toHaveBeenCalledTimes(1)
  })

  it('yields back to inner scroll when user reverses direction after scroll-to-swipe handoff', () => {
    const onCommitNext = vi.fn()
    render(<Harness hasNext onCommitNext={onCommitNext} />)

    const stage = screen.getByTestId('stage')
    const body = screen.getByTestId('body')
    const track = screen.getByTestId('track')
    setStageHeight(stage, 600)

    let scrollTop = 480
    Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => scrollTop })
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 900 })

    fireEvent.touchStart(body, { touches: [{ clientX: 150, clientY: 500 }] })
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 480 }] })
    scrollTop = 500
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 470 }] })
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 430 }] })
    expect(track.dataset.neighbor).toBe('1')

    // User pushes back down past handoff origin (470 -> 490): should yield back to scroll cleanly
    fireEvent.touchMove(body, { touches: [{ clientX: 150, clientY: 490 }] })
    expect(track.dataset.neighbor).toBe('0')
    expect(track.style.transform).toBe('translate3d(0, 0, 0)')

    fireEvent.touchEnd(body, { changedTouches: [{ clientX: 150, clientY: 490 }] })
    expect(onCommitNext).not.toHaveBeenCalled()
    expect(track.dataset.primed).toBe('false')
  })
})
