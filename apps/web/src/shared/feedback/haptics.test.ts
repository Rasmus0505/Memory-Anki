import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  installIosTapHaptics,
  isIosTouchDevice,
  resetHapticsStateForTest,
  syncIosHapticsEnabled,
  triggerHaptic,
} from '@/shared/feedback/haptics'
import {
  DEFAULT_REVIEW_FEEDBACK_SETTINGS,
  writeReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'

const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
const originalPlatform = Object.getOwnPropertyDescriptor(navigator, 'platform')
const originalMaxTouchPoints = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints')
const originalVibrate = Object.getOwnPropertyDescriptor(navigator, 'vibrate')

function mockDevice({
  userAgent,
  platform = 'Win32',
  maxTouchPoints = 0,
  vibrate,
}: {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  vibrate?: ((pattern: number | number[]) => boolean) | undefined
}) {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: userAgent,
  })
  Object.defineProperty(navigator, 'platform', {
    configurable: true,
    value: platform,
  })
  Object.defineProperty(navigator, 'maxTouchPoints', {
    configurable: true,
    value: maxTouchPoints,
  })
  Object.defineProperty(navigator, 'vibrate', {
    configurable: true,
    writable: true,
    value: vibrate,
  })
}

function restoreProperty(
  target: object,
  key: string,
  descriptor: PropertyDescriptor | undefined,
) {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor)
  } else {
    delete (target as Record<string, unknown>)[key]
  }
}

describe('haptics', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.body.innerHTML = ''
    resetHapticsStateForTest()
    writeReviewFeedbackSettings({
      ...DEFAULT_REVIEW_FEEDBACK_SETTINGS,
      hapticsEnabled: true,
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
    resetHapticsStateForTest()
    restoreProperty(navigator, 'userAgent', originalUserAgent)
    restoreProperty(navigator, 'platform', originalPlatform)
    restoreProperty(navigator, 'maxTouchPoints', originalMaxTouchPoints)
    restoreProperty(navigator, 'vibrate', originalVibrate)
  })

  it('uses navigator.vibrate on non-iOS devices when supported', () => {
    const vibrate = vi.fn(() => true)
    mockDevice({
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv81',
      maxTouchPoints: 5,
      vibrate,
    })

    expect(isIosTouchDevice()).toBe(false)
    triggerHaptic('success')
    expect(vibrate).toHaveBeenCalledWith([14, 40, 18])
  })

  it('detects iPhone and iPadOS touch devices', () => {
    mockDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      vibrate: undefined,
    })
    expect(isIosTouchDevice()).toBe(true)

    mockDevice({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.4 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
      vibrate: undefined,
    })
    expect(isIosTouchDevice()).toBe(true)
  })

  it('attaches ios-haptics switch overlays to leaf interactive buttons on iOS and skips nested containers', async () => {
    mockDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      vibrate: undefined,
    })

    const leafButton = document.createElement('button')
    leafButton.textContent = '下一题'
    const optOutButton = document.createElement('button')
    optOutButton.dataset.haptic = 'off'
    optOutButton.textContent = '静默'
    const wrapper = document.createElement('div')
    wrapper.setAttribute('role', 'button')
    const innerButton = document.createElement('button')
    innerButton.textContent = '内层按钮'
    wrapper.append(innerButton)
    document.body.append(leafButton, optOutButton, wrapper)

    const cleanup = installIosTapHaptics()

    expect(leafButton.querySelector(':scope > [data-haptic-trigger] input[type="checkbox"][switch]')).toBeTruthy()
    expect(optOutButton.querySelector(':scope > [data-haptic-trigger]')).toBeNull()
    expect(wrapper.querySelector(':scope > [data-haptic-trigger]')).toBeNull()
    expect(innerButton.querySelector(':scope > [data-haptic-trigger] input[type="checkbox"][switch]')).toBeTruthy()

    const dynamicButton = document.createElement('button')
    dynamicButton.textContent = '动态按钮'
    document.body.append(dynamicButton)
    await Promise.resolve()

    expect(dynamicButton.querySelector(':scope > [data-haptic-trigger] input[type="checkbox"][switch]')).toBeTruthy()
    cleanup()
  })

  it('triggers the hidden iOS switch fallback programmatically and deduplicates right after a trusted tap', () => {
    mockDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      vibrate: undefined,
    })

    const button = document.createElement('button')
    button.textContent = '选项 A'
    document.body.append(button)
    const cleanup = installIosTapHaptics()

    // Programmatic swipe / non-button haptic toggles the fallback switch input.
    triggerHaptic('select')
    const fallbackSwitch = document.getElementById('memory-anki-ios-haptic-switch') as HTMLInputElement | null
    expect(fallbackSwitch).toBeTruthy()
    expect(fallbackSwitch?.hasAttribute('switch')).toBe(true)
    const firstChecked = fallbackSwitch?.checked

    // A trusted tap on a button's haptic overlay suppresses an immediate duplicate fallback toggle.
    const overlay = button.querySelector<HTMLLabelElement>(':scope > [data-haptic-trigger]')
    expect(overlay).toBeTruthy()
    overlay?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    triggerHaptic('tap')
    expect(fallbackSwitch?.checked).toBe(firstChecked)

    cleanup()
  })

  it('respects hapticsEnabled=false and syncIosHapticsEnabled', () => {
    const vibrate = vi.fn(() => true)
    mockDevice({
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)',
      platform: 'Linux armv81',
      maxTouchPoints: 5,
      vibrate,
    })

    writeReviewFeedbackSettings({
      ...DEFAULT_REVIEW_FEEDBACK_SETTINGS,
      hapticsEnabled: false,
    })
    triggerHaptic('tap')
    expect(vibrate).not.toHaveBeenCalled()

    syncIosHapticsEnabled(false)
    expect(document.documentElement.dataset.haptics).toBe('off')
    syncIosHapticsEnabled(true)
    expect(document.documentElement.dataset.haptics).toBeUndefined()
  })
})
