import type { FxPlayback } from './owner'

export function findAnchor(name: string) {
  if (typeof document === 'undefined') return null
  return Array.from(document.querySelectorAll(`[data-fx-anchor="${name}"]`)).find((element) => {
    if (!element.isConnected) return false
    const rect = element.getBoundingClientRect()
    return rect.width > 0 || rect.height > 0
  })
}

export function chargeProgress() {
  const element = findAnchor('progress-viewing') ?? findAnchor('progress-rail')
  if (typeof element?.animate !== 'function') return
  const level = 3 / 8
  element.animate(
    [
      { filter: 'brightness(1)' },
      { filter: `brightness(${2 + level * 1.4}) saturate(${1.2 + level * 0.5})`, offset: 0.25 },
      { filter: 'brightness(1)' },
    ],
    { duration: 520 + level * 700, easing: 'ease-out' },
  )
}

export function stampOn(host: HTMLElement, text: string, variant: 'paper' | 'screen', playback: FxPlayback) {
  const node = document.createElement('div')
  node.className = `freestyle-fx-stamp freestyle-fx-stamp-${variant}`
  node.setAttribute('aria-hidden', 'true')
  node.textContent = text
  host.appendChild(node)
  const timer = window.setTimeout(() => {
    unsubscribe()
    node.remove()
  }, 1350)
  const unsubscribe = playback.onCancel(() => {
    window.clearTimeout(timer)
    node.remove()
  })
}
