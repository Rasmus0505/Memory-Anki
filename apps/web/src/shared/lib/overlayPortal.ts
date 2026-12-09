
export function resolveOverlayPortalContainer(
  preferred?: Element | null,
): HTMLElement | undefined {
  if (typeof document === 'undefined') return undefined

  if (preferred instanceof HTMLElement) return preferred

  const webkitDocument = document as Document & {
    webkitFullscreenElement?: Element | null
    webkitCurrentFullScreenElement?: Element | null
  }
  const fullscreen =
    document.fullscreenElement ?? webkitDocument.webkitFullscreenElement
    ?? webkitDocument.webkitCurrentFullScreenElement
    ?? null

  if (fullscreen instanceof HTMLElement) return fullscreen
  return document.body
}
