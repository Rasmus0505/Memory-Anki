import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { isTouchPrimaryInput } from './dictationLayout'

interface Options {
  inputRef: RefObject<HTMLInputElement | null>
  pageRef: RefObject<HTMLElement | null>
  /** something covers the spelling (summary, settings, the speaking deck): put the keyboard away */
  suspended: boolean
  active: boolean
}

const OWN_INPUT = 'input,textarea,select,[contenteditable="true"],[role="dialog"]'

/**
 * Phone keyboard rules. The spelling input lies right over the sentence, so tapping
 * the sentence is a real tap on an input: every phone opens its keyboard for that,
 * no gesture tricks needed. On top of that:
 * - once open, tapping the video or the buttons keeps it open (we take focus back in
 *   the same gesture, so it does not flicker down and up);
 * - the keyboard's own "done" key is respected: we stop taking focus back until the
 *   sentence is tapped again;
 * - while something covers the spelling it goes away, and comes back afterwards if it
 *   was open — `focusNow` lets a button bring it back inside its own tap (iOS only
 *   opens a keyboard from a gesture).
 */
export function useDictationKeyboardFocus({ inputRef, pageRef, suspended, active }: Options) {
  const wantRef = useRef(false)
  const lastPointerAt = useRef(0)
  const suspendedRef = useRef(suspended)
  suspendedRef.current = suspended

  /** Open the keyboard now. Call from inside a tap. */
  const focusNow = useCallback(() => {
    if (!isTouchPrimaryInput()) return
    wantRef.current = true
    inputRef.current?.focus({ preventScroll: true })
  }, [inputRef])

  useEffect(() => {
    const page = pageRef.current
    if (!active || !page || !isTouchPrimaryInput()) return
    const onPointerDown = () => {
      lastPointerAt.current = Date.now()
    }
    const onPointerUp = (event: PointerEvent) => {
      const input = inputRef.current
      if (!input) return
      const target = event.target as Element | null
      if (target === input) {
        wantRef.current = true
        return
      }
      if (!wantRef.current || suspendedRef.current) return
      if (target?.closest(OWN_INPUT)) return
      if (document.activeElement !== input) input.focus({ preventScroll: true })
    }
    const onFocusOut = (event: FocusEvent) => {
      // Losing focus with no finger on the screen = the keyboard's own "done" key.
      if (event.target === inputRef.current && Date.now() - lastPointerAt.current > 400 && !suspendedRef.current) {
        wantRef.current = false
      }
    }
    page.addEventListener('pointerdown', onPointerDown, true)
    page.addEventListener('pointerup', onPointerUp, true)
    page.addEventListener('focusout', onFocusOut, true)
    return () => {
      page.removeEventListener('pointerdown', onPointerDown, true)
      page.removeEventListener('pointerup', onPointerUp, true)
      page.removeEventListener('focusout', onFocusOut, true)
    }
  }, [active, inputRef, pageRef])

  useEffect(() => {
    const input = inputRef.current
    if (!active || !input) return
    if (suspended) {
      if (document.activeElement === input) input.blur()
    } else if (wantRef.current && document.activeElement !== input && isTouchPrimaryInput()) {
      input.focus({ preventScroll: true })
    }
  }, [active, inputRef, suspended])

  return focusNow
}
