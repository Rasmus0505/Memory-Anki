import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type WheelEvent,
} from 'react'

export const PWA_SWIPE_CARD_GAP_PX = 12
const AXIS_LOCK_THRESHOLD_PX = 6
const HANDOFF_ENGAGE_PX = 8
const MIN_FLICK_DISTANCE_PX = 24
const FLICK_VELOCITY_PX_MS = 0.32
const VELOCITY_WINDOW_MS = 95
const FALLBACK_COMMIT_DISTANCE_PX = 52
const MAX_COMMIT_DISTANCE_PX = 110
const COMMIT_RATIO = 0.2

function triggerSwipeHaptic() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(8)
    }
  } catch {
    // Ignore on browsers that block vibrate without gesture permission
  }
}

interface VelocitySample {
  y: number
  t: number
}

interface TouchTrack {
  startX: number
  startY: number
  startTime: number
  lastTouchY: number
  dragOriginY: number
  lastOffset: number
  edgePullPx: number
  handoffDir: -1 | 0 | 1
  crossedCommitThreshold: boolean
  scroller: HTMLElement | null
  canScrollDown: boolean
  canScrollUp: boolean
  lockedAxis: 'none' | 'vertical-swipe' | 'scroll'
  samples: VelocitySample[]
}

interface PendingAnimation {
  kind: 'commit-next' | 'commit-prev' | 'cancel'
  cleanup: () => void
  finalize: () => void
}

function readScrollEdges(scroller: HTMLElement | null) {
  if (!scroller) return { canScrollDown: false, canScrollUp: false }
  return {
    canScrollDown: Math.ceil(scroller.scrollTop + scroller.clientHeight) < scroller.scrollHeight - 1,
    canScrollUp: scroller.scrollTop > 1,
  }
}

export function computeRubberBandOffset(rawOffset: number, stageHeight: number): number {
  const limit = Math.max(110, (stageHeight > 0 ? stageHeight : 600) * 0.26)
  const sign = Math.sign(rawOffset)
  const abs = Math.abs(rawOffset)
  const scaled = abs * 0.36
  return sign * ((scaled * limit) / (scaled + limit))
}

export function computeReleaseVelocity(
  samples: readonly VelocitySample[],
  endY: number,
  endTime: number,
  startY: number,
  startTime: number,
): number {
  const cutoff = endTime - VELOCITY_WINDOW_MS
  let anchor: VelocitySample | null = null
  for (let i = 0; i < samples.length; i += 1) {
    if (samples[i].t >= cutoff) {
      anchor = samples[i]
      break
    }
  }
  if (!anchor && samples.length > 0) {
    anchor = samples[0]
  }
  if (anchor && endTime - anchor.t >= 4) {
    return (endY - anchor.y) / (endTime - anchor.t)
  }
  const totalElapsed = Math.max(1, endTime - startTime)
  return (endY - startY) / totalElapsed
}

export function computeSettleDurationMs(remainingPx: number, velocityPxMs: number): number {
  const speed = Math.max(Math.abs(velocityPxMs), 0.85)
  const raw = (remainingPx / speed) * 0.62
  return Math.round(Math.max(145, Math.min(260, raw)))
}

export function useDouyinSwipePhysics({
  stageRef,
  trackRef,
  scrollBodyRef,
  cardKey,
  disabled,
  hasPrev,
  hasNext,
  onCommitNext,
  onCommitPrev,
}: {
  stageRef: RefObject<HTMLDivElement | null>
  trackRef: RefObject<HTMLDivElement | null>
  scrollBodyRef: RefObject<HTMLDivElement | null>
  cardKey: string | number
  disabled: boolean
  hasPrev: boolean
  hasNext: boolean
  onCommitNext: () => void
  onCommitPrev: () => void
}) {
  const [neighborDir, setNeighborDir] = useState<-1 | 0 | 1>(0)
  const [touchPrimed, setTouchPrimed] = useState(false)
  const [suppressEnterAnim, setSuppressEnterAnim] = useState(false)

  const touchRef = useRef<TouchTrack | null>(null)
  const pendingAnimRef = useRef<PendingAnimation | null>(null)
  const neighborDirRef = useRef<-1 | 0 | 1>(0)
  const touchPrimedRef = useRef(false)
  const suppressNextEnterRef = useRef(false)
  const wheelAccRef = useRef(0)
  const wheelLockUntilRef = useRef(0)

  const latestRef = useRef({ disabled, hasPrev, hasNext, onCommitNext, onCommitPrev })
  latestRef.current = { disabled, hasPrev, hasNext, onCommitNext, onCommitPrev }

  const updateNeighborDir = useCallback((next: -1 | 0 | 1) => {
    if (neighborDirRef.current === next) return
    neighborDirRef.current = next
    setNeighborDir(next)
  }, [])

  const updateTouchPrimed = useCallback((next: boolean) => {
    if (touchPrimedRef.current === next) return
    touchPrimedRef.current = next
    setTouchPrimed(next)
  }, [])

  const setDragProgress = useCallback((progress: number, transitionMs?: number) => {
    const stage = stageRef.current
    if (!stage) return
    stage.style.setProperty('--qf-drag-p', Math.max(0, Math.min(1, progress)).toFixed(4))
    if (transitionMs != null) {
      stage.style.setProperty('--qf-drag-ms', `${transitionMs}ms`)
    } else {
      stage.style.setProperty('--qf-drag-ms', '0ms')
    }
  }, [stageRef])

  const clearTrackTransform = useCallback(() => {
    const track = trackRef.current
    if (track) {
      track.style.transition = 'none'
      track.style.transform = 'translate3d(0, 0, 0)'
    }
    setDragProgress(0)
  }, [setDragProgress, trackRef])

  const cancelPendingAnimation = useCallback(
    (flushCommit: boolean) => {
      const pending = pendingAnimRef.current
      if (!pending) return
      pendingAnimRef.current = null
      pending.cleanup()
      if (flushCommit && pending.kind !== 'cancel') {
        pending.finalize()
      }
    },
    [],
  )

  useLayoutEffect(() => {
    cancelPendingAnimation(false)
    const body = scrollBodyRef.current
    if (body) body.scrollTop = 0
    clearTrackTransform()
    updateNeighborDir(0)
    updateTouchPrimed(false)
    if (suppressNextEnterRef.current) {
      suppressNextEnterRef.current = false
      setSuppressEnterAnim(true)
    } else {
      setSuppressEnterAnim(false)
    }
  }, [cardKey, cancelPendingAnimation, clearTrackTransform, scrollBodyRef, updateNeighborDir, updateTouchPrimed])

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return

    const resolveScroller = (target: EventTarget | null): HTMLElement | null =>
      (target instanceof Element ? target.closest<HTMLElement>('[data-qf-scroll]') : null)
      ?? scrollBodyRef.current

    const animateTrackTo = (
      targetY: number,
      durationMs: number,
      kind: PendingAnimation['kind'],
      onDone: () => void,
    ) => {
      const track = trackRef.current
      if (!track) {
        onDone()
        return
      }
      cancelPendingAnimation(false)
      let finished = false
      const cleanup = () => {
        track.removeEventListener('transitionend', handleTransitionEnd)
        window.clearTimeout(timerId)
      }
      const finalize = () => {
        if (finished) return
        finished = true
        if (pendingAnimRef.current?.finalize === finalize) {
          pendingAnimRef.current = null
        }
        cleanup()
        onDone()
      }
      const handleTransitionEnd = (event: TransitionEvent) => {
        if (event.target !== track || event.propertyName !== 'transform') return
        finalize()
      }
      const timerId = window.setTimeout(finalize, durationMs + 50)
      pendingAnimRef.current = { kind, cleanup, finalize }
      track.addEventListener('transitionend', handleTransitionEnd)
      // Force transition start from the exact current GPU transform position.
      track.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
      track.style.transform = `translate3d(0, ${targetY}px, 0)`
      setDragProgress(kind === 'cancel' ? 0 : 1, durationMs)
    }

    const handleTouchStart = (event: globalThis.TouchEvent) => {
      if (latestRef.current.disabled) return
      if (event.touches.length > 1) return
      const touch = event.touches[0]
      if (!touch) return
      // 带 data-swipe-lock 的区域（如归类题的词卡拖拽）自己处理触摸，不当成切题手势。
      if (event.target instanceof Element && event.target.closest('[data-swipe-lock]')) return

      // Douyin rapid-swipe: touching while a previous card glide is finishing
      // finalizes the pending switch immediately so the next drag starts with zero lag.
      if (pendingAnimRef.current) {
        cancelPendingAnimation(true)
        clearTrackTransform()
      }

      // Prime adjacent mirror cards on touchstart so frame 0 of dragging has zero React mount jank.
      updateTouchPrimed(true)

      const scroller = resolveScroller(event.target)
      const edges = readScrollEdges(scroller)
      const now = Date.now()
      touchRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: now,
        lastTouchY: touch.clientY,
        dragOriginY: touch.clientY,
        lastOffset: 0,
        edgePullPx: 0,
        handoffDir: 0,
        crossedCommitThreshold: false,
        scroller,
        canScrollDown: edges.canScrollDown,
        canScrollUp: edges.canScrollUp,
        lockedAxis: 'none',
        samples: [{ y: touch.clientY, t: now }],
      }
    }

    const handleTouchMove = (event: globalThis.TouchEvent) => {
      const trackState = touchRef.current
      if (!trackState || latestRef.current.disabled) return
      const touch = event.touches[0]
      if (!touch) return

      const now = Date.now()
      const dx = touch.clientX - trackState.startX
      const dy = touch.clientY - trackState.startY
      const stepDy = touch.clientY - trackState.lastTouchY
      trackState.lastTouchY = touch.clientY

      trackState.samples.push({ y: touch.clientY, t: now })
      while (
        trackState.samples.length > 2
        && now - trackState.samples[0].t > VELOCITY_WINDOW_MS
      ) {
        trackState.samples.shift()
      }

      if (trackState.lockedAxis === 'none') {
        if (Math.abs(dx) < AXIS_LOCK_THRESHOLD_PX && Math.abs(dy) < AXIS_LOCK_THRESHOLD_PX) return
        if (Math.abs(dx) > Math.abs(dy) * 0.9) {
          trackState.lockedAxis = 'scroll'
          return
        }
        const liveEdges = readScrollEdges(trackState.scroller)
        const swipingUp = dy < 0
        const swipingDown = dy > 0
        if ((swipingUp && liveEdges.canScrollDown) || (swipingDown && liveEdges.canScrollUp)) {
          trackState.lockedAxis = 'scroll'
          return
        }
        trackState.lockedAxis = 'vertical-swipe'
        trackState.dragOriginY = trackState.startY + Math.sign(dy) * AXIS_LOCK_THRESHOLD_PX
        // Prevent any CSS keyframe from fighting live drag.
        setSuppressEnterAnim(true)
      }

      // Seamless scroll-to-swipe handoff: once inner scroll hits bottom/top and the user
      // keeps pulling without lifting their finger, smoothly hand off into vertical card swipe.
      if (trackState.lockedAxis === 'scroll') {
        if (Math.abs(dx) > Math.abs(dy) * 1.15) return
        const liveEdges = readScrollEdges(trackState.scroller)
        const pullingPastBottom = stepDy < 0 && !liveEdges.canScrollDown
        const pullingPastTop = stepDy > 0 && !liveEdges.canScrollUp
        if (pullingPastBottom || pullingPastTop) {
          // Reset accumulation if direction flipped
          if (
            (pullingPastBottom && trackState.edgePullPx > 0)
            || (pullingPastTop && trackState.edgePullPx < 0)
          ) {
            trackState.edgePullPx = 0
          }
          trackState.edgePullPx += stepDy
          if (Math.abs(trackState.edgePullPx) >= HANDOFF_ENGAGE_PX) {
            trackState.lockedAxis = 'vertical-swipe'
            trackState.handoffDir = trackState.edgePullPx < 0 ? 1 : -1
            trackState.dragOriginY = touch.clientY
            trackState.lastOffset = 0
            trackState.crossedCommitThreshold = false
            trackState.samples = [{ y: touch.clientY, t: now }]
            setSuppressEnterAnim(true)
          } else {
            return
          }
        } else {
          trackState.edgePullPx = 0
          return
        }
      }

      if (trackState.lockedAxis !== 'vertical-swipe') return

      const rawOffset = touch.clientY - trackState.dragOriginY

      // If handed off from inner scroll and the user reverses back into the card, yield back to scroll.
      if (
        (trackState.handoffDir === 1 && rawOffset > 0)
        || (trackState.handoffDir === -1 && rawOffset < 0)
      ) {
        trackState.lockedAxis = 'scroll'
        trackState.handoffDir = 0
        trackState.edgePullPx = 0
        trackState.lastOffset = 0
        trackState.crossedCommitThreshold = false
        clearTrackTransform()
        updateNeighborDir(0)
        return
      }

      if (event.cancelable) event.preventDefault()

      const { hasNext: canNext, hasPrev: canPrev } = latestRef.current
      const stageHeight = stage.clientHeight

      if (rawOffset < 0) {
        updateNeighborDir(canNext ? 1 : 0)
      } else if (rawOffset > 0) {
        updateNeighborDir(canPrev ? -1 : 0)
      }

      const atEdge = (rawOffset < 0 && !canNext) || (rawOffset > 0 && !canPrev)
      const visualOffset = atEdge
        ? computeRubberBandOffset(rawOffset, stageHeight)
        : rawOffset
      trackState.lastOffset = visualOffset

      const distThreshold = stageHeight > 0
        ? Math.min(stageHeight * COMMIT_RATIO, MAX_COMMIT_DISTANCE_PX)
        : FALLBACK_COMMIT_DISTANCE_PX
      const pastThreshold = !atEdge && Math.abs(visualOffset) >= distThreshold
      if (pastThreshold !== trackState.crossedCommitThreshold) {
        trackState.crossedCommitThreshold = pastThreshold
        if (pastThreshold) triggerSwipeHaptic()
      }

      const trackEl = trackRef.current
      if (trackEl) {
        trackEl.style.transition = 'none'
        trackEl.style.transform = `translate3d(0, ${visualOffset}px, 0)`
      }
      const progress = stageHeight > 0 ? Math.min(1, Math.abs(visualOffset) / stageHeight) : 0
      setDragProgress(progress)
    }

    const resetOrSpringBack = (currentOffset: number, stageHeight: number) => {
      if (stageHeight <= 0 || Math.abs(currentOffset) < 1) {
        clearTrackTransform()
        updateNeighborDir(0)
        updateTouchPrimed(false)
        return
      }
      animateTrackTo(0, 230, 'cancel', () => {
        clearTrackTransform()
        updateNeighborDir(0)
        updateTouchPrimed(false)
      })
    }

    const handleTouchEnd = (event: globalThis.TouchEvent) => {
      const trackState = touchRef.current
      touchRef.current = null
      if (!trackState || latestRef.current.disabled || trackState.lockedAxis === 'scroll') {
        updateTouchPrimed(false)
        return
      }

      const touch = event.changedTouches[0]
      if (!touch) {
        resetOrSpringBack(trackState.lastOffset, stage.clientHeight)
        return
      }

      const now = Date.now()
      const totalDy = touch.clientY - trackState.startY
      const totalDx = Math.abs(touch.clientX - trackState.startX)
      const stageHeight = stage.clientHeight
      const { hasNext: canNext, hasPrev: canPrev, onCommitNext: goNext, onCommitPrev: goPrev } = latestRef.current

      const vy = computeReleaseVelocity(
        trackState.samples,
        touch.clientY,
        now,
        trackState.handoffDir !== 0 ? trackState.dragOriginY : trackState.startY,
        trackState.handoffDir !== 0 ? (trackState.samples[0]?.t ?? trackState.startTime) : trackState.startTime,
      )

      // Determine intended displacement: prefer live drag offset when locked,
      // fallback to totalDy for ultra-fast flicks where touchmove was coalesced.
      const isHandoff = trackState.handoffDir !== 0
      const effectiveDy = isHandoff
        ? trackState.lastOffset
        : trackState.lockedAxis === 'vertical-swipe' && trackState.lastOffset !== 0
          ? trackState.lastOffset
          : totalDy

      const horizontalDominated = isHandoff
        ? Math.abs(effectiveDy) < MIN_FLICK_DISTANCE_PX
        : Math.abs(totalDy) < Math.max(MIN_FLICK_DISTANCE_PX, totalDx * 1.15)
      const distThreshold = stageHeight > 0
        ? Math.min(stageHeight * COMMIT_RATIO, MAX_COMMIT_DISTANCE_PX)
        : FALLBACK_COMMIT_DISTANCE_PX

      const canSwipeUp = (isHandoff || !trackState.canScrollDown) && canNext
      const canSwipeDown = (isHandoff || !trackState.canScrollUp) && canPrev

      const commitNext =
        !horizontalDominated
        && canSwipeUp
        && effectiveDy < 0
        && (Math.abs(effectiveDy) >= distThreshold || vy <= -FLICK_VELOCITY_PX_MS)

      const commitPrev =
        !horizontalDominated
        && canSwipeDown
        && effectiveDy > 0
        && (Math.abs(effectiveDy) >= distThreshold || vy >= FLICK_VELOCITY_PX_MS)

      if (!commitNext && !commitPrev) {
        resetOrSpringBack(trackState.lastOffset, stageHeight)
        return
      }

      const dir: 1 | -1 = commitNext ? 1 : -1
      updateNeighborDir(dir)

      if (stageHeight <= 0) {
        clearTrackTransform()
        updateNeighborDir(0)
        updateTouchPrimed(false)
        suppressNextEnterRef.current = true
        if (commitNext) goNext()
        else goPrev()
        return
      }

      const targetY = commitNext
        ? -(stageHeight + PWA_SWIPE_CARD_GAP_PX)
        : stageHeight + PWA_SWIPE_CARD_GAP_PX
      const remaining = Math.abs(targetY - trackState.lastOffset)
      const durationMs = computeSettleDurationMs(remaining, vy)

      animateTrackTo(targetY, durationMs, commitNext ? 'commit-next' : 'commit-prev', () => {
        suppressNextEnterRef.current = true
        if (commitNext) goNext()
        else goPrev()
      })
    }

    const handleTouchCancel = () => {
      const trackState = touchRef.current
      touchRef.current = null
      resetOrSpringBack(trackState?.lastOffset ?? 0, stage.clientHeight)
    }

    stage.addEventListener('touchstart', handleTouchStart, { passive: true })
    stage.addEventListener('touchmove', handleTouchMove, { passive: false })
    stage.addEventListener('touchend', handleTouchEnd, { passive: true })
    stage.addEventListener('touchcancel', handleTouchCancel, { passive: true })

    return () => {
      stage.removeEventListener('touchstart', handleTouchStart)
      stage.removeEventListener('touchmove', handleTouchMove)
      stage.removeEventListener('touchend', handleTouchEnd)
      stage.removeEventListener('touchcancel', handleTouchCancel)
      cancelPendingAnimation(false)
    }
  }, [cancelPendingAnimation, clearTrackTransform, scrollBodyRef, setDragProgress, stageRef, trackRef, updateNeighborDir, updateTouchPrimed])

  const handleWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    const { disabled: isDisabled, hasNext: canNext, hasPrev: canPrev, onCommitNext: goNext, onCommitPrev: goPrev } = latestRef.current
    if (isDisabled || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return
    const scroller = (event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-qf-scroll]')
      : null) ?? scrollBodyRef.current
    const edges = readScrollEdges(scroller)
    if ((event.deltaY > 0 && edges.canScrollDown) || (event.deltaY < 0 && edges.canScrollUp)) {
      wheelAccRef.current = 0
      return
    }
    const now = Date.now()
    if (now < wheelLockUntilRef.current) return
    wheelAccRef.current += event.deltaY
    if (Math.abs(wheelAccRef.current) > 48) {
      const goForward = wheelAccRef.current > 0
      wheelAccRef.current = 0
      wheelLockUntilRef.current = now + 420
      if (goForward && canNext) goNext()
      else if (!goForward && canPrev) goPrev()
    }
  }, [scrollBodyRef])

  return {
    neighborDir,
    touchPrimed,
    suppressEnterAnim,
    handleWheel,
  }
}
