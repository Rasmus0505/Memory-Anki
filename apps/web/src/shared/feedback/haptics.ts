import { hapticTrigger } from 'ios-haptics'
import { readReviewFeedbackSettings } from '@/shared/feedback/reviewFeedbackSettings'
import { prefersReducedMotion } from '@/shared/lib/prefersReducedMotion'

export type HapticPattern = 'tap' | 'select' | 'success' | 'soft-fail' | 'milestone' | 'long-press' | 'celebrate'

const HAPTIC_PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 8,
  select: 12,
  success: [14, 40, 18],
  'soft-fail': 22,
  milestone: [16, 50, 16, 50, 28],
  'long-press': 35,
  celebrate: [20, 60, 20, 60, 40, 80, 60],
}

const IOS_TAP_TARGET_SELECTOR = [
  'button',
  '[role="button"]',
  '[role="switch"]',
  '[role="tab"]',
  'a[href].qf-icon-btn',
  '[data-haptic="on"]',
].join(', ')

const NESTED_INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input:not([switch])',
  'select',
  'textarea',
  '[role="button"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[contenteditable="true"]',
].join(', ')

const TRUSTED_TAP_DEDUPE_MS = 120
const FALLBACK_SWITCH_ID = 'memory-anki-ios-haptic-switch'
const FALLBACK_LABEL_ID = 'memory-anki-ios-haptic-label'

let lastTrustedIosHapticAt = -Infinity

export function isIosTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

function canEnhanceIosTapTarget(element: HTMLElement): boolean {
  if (!element.isConnected) return false
  if (element.dataset.haptic === 'off' || element.closest('[data-haptic="off"]')) return false
  if (element.querySelector(':scope > [data-haptic-trigger]')) return false
  if (element.querySelector(NESTED_INTERACTIVE_SELECTOR)) return false
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    if (window.getComputedStyle(element).display === 'contents') return false
  }
  return true
}

function enhanceIosTapSubtree(root: ParentNode) {
  if (root instanceof HTMLElement && root.matches(IOS_TAP_TARGET_SELECTOR)) {
    if (canEnhanceIosTapTarget(root)) {
      hapticTrigger(root)
    }
  }
  const targets = root.querySelectorAll<HTMLElement>(IOS_TAP_TARGET_SELECTOR)
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i]
    if (canEnhanceIosTapTarget(target)) {
      hapticTrigger(target)
    }
  }
}

function ensureFallbackSwitchLabel(): HTMLLabelElement | null {
  if (typeof document === 'undefined' || !document.body) return null
  const existing = document.getElementById(FALLBACK_LABEL_ID)
  if (existing instanceof HTMLLabelElement) return existing

  const input = document.createElement('input')
  input.id = FALLBACK_SWITCH_ID
  input.type = 'checkbox'
  input.setAttribute('switch', '')
  input.setAttribute('aria-hidden', 'true')
  input.tabIndex = -1
  Object.assign(input.style, {
    position: 'fixed',
    top: '-100px',
    left: '-100px',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
    margin: '0',
  })

  const label = document.createElement('label')
  label.id = FALLBACK_LABEL_ID
  label.htmlFor = FALLBACK_SWITCH_ID
  label.setAttribute('aria-hidden', 'true')
  Object.assign(label.style, {
    position: 'fixed',
    top: '-100px',
    left: '-100px',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
    margin: '0',
  })

  document.body.append(input, label)
  return label
}

function triggerIosFallbackSwitch() {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastTrustedIosHapticAt < TRUSTED_TAP_DEDUPE_MS) return
  const label = ensureFallbackSwitchLabel()
  if (!label) return
  try {
    label.click()
  } catch {
    // Ignore engines that block programmatic label activation.
  }
}

export function syncIosHapticsEnabled(enabled: boolean) {
  if (typeof document === 'undefined') return
  if (enabled) {
    delete document.documentElement.dataset.haptics
  } else {
    document.documentElement.dataset.haptics = 'off'
  }
}

/**
 * Attaches trusted-tap iOS Safari/PWA switch overlays to leaf interactive
 * controls so iOS 18+ and iOS 26+ fire native Taptic Engine feedback on tap.
 * No-op on desktop and Android.
 */
export function installIosTapHaptics(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !isIosTouchDevice()) {
    return () => undefined
  }
  const body = document.body
  if (!body) return () => undefined

  enhanceIosTapSubtree(body)

  const handleTrustedTap = (event: Event) => {
    const target = event.target
    if (target instanceof Element && target.closest('[data-haptic-trigger]')) {
      lastTrustedIosHapticAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    }
  }
  document.addEventListener('click', handleTrustedTap, { capture: true, passive: true })

  let observer: MutationObserver | null = null
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const added = mutation.addedNodes
        for (let i = 0; i < added.length; i += 1) {
          const node = added[i]
          if (node instanceof HTMLElement && !node.hasAttribute('data-haptic-trigger')) {
            enhanceIosTapSubtree(node)
          }
        }
      }
    })
    observer.observe(body, { childList: true, subtree: true })
  }

  return () => {
    observer?.disconnect()
    document.removeEventListener('click', handleTrustedTap, { capture: true })
  }
}

export function resetHapticsStateForTest() {
  lastTrustedIosHapticAt = -Infinity
  if (typeof document !== 'undefined') {
    document.getElementById(FALLBACK_SWITCH_ID)?.remove()
    document.getElementById(FALLBACK_LABEL_ID)?.remove()
    delete document.documentElement.dataset.haptics
  }
}

export function triggerHaptic(pattern: HapticPattern) {
  if (typeof navigator === 'undefined') return
  if (prefersReducedMotion()) return
  if (!readReviewFeedbackSettings().hapticsEnabled) return

  if (typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(HAPTIC_PATTERNS[pattern])
    } catch {
      // Some embedders throw when vibration is blocked by permissions policy.
    }
    return
  }

  if (isIosTouchDevice()) {
    triggerIosFallbackSwitch()
  }
}
