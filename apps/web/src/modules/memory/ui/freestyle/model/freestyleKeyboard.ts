import { isKeyboardShortcutSuspended } from '@/shared/keyboard/keyboardTargets'

const TEXT_ENTRY_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function isFreestyleShortcutBlocked(target: EventTarget | null) {
  if (isKeyboardShortcutSuspended()) return true
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || TEXT_ENTRY_TAGS.has(target.tagName)) return true
  return Boolean(target.closest('[role="dialog"], [role="menu"], [data-radix-popper-content-wrapper]'))
}
