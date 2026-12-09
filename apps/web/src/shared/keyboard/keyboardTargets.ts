export function isEditableKeyboardTarget(target: EventTarget | null) {
  const element = target instanceof Element ? target : null
  if (!element) return false
  const tagName = element.tagName.toLowerCase()
  return (
    tagName === 'input' || tagName === 'textarea' || tagName === 'select' ||
    Boolean(element.closest('[contenteditable="true"]'))
  )
}

export function isKeyboardOverlayTarget(
  target: EventTarget | null,
  options: { allowDialog?: boolean } = {},
) {
  const element = target instanceof Element ? target : null
  if (!element) return false
  if (
    element.closest('[role="menu"], [data-radix-popper-content-wrapper], [data-keyboard-shortcuts-suspended="true"]')
  ) {
    return true
  }
  if (options.allowDialog) return false
  return Boolean(element.closest('[role="dialog"]'))
}

export const MINDMAP_CARD_EDITOR_OPEN_SELECTOR = '[data-mindmap-editor-active="true"]'

export function isKeyboardShortcutSuspended() {
  if (typeof document === 'undefined') return false
  return Boolean(
    document.querySelector(
      `[data-keyboard-shortcuts-suspended="true"], ${MINDMAP_CARD_EDITOR_OPEN_SELECTOR}`,
    ),
  )
}
