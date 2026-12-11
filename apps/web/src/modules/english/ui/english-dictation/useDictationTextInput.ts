import { useCallback, useMemo, useRef, type CompositionEvent, type FormEvent } from 'react'

/**
 * Typing from a phone keyboard. Soft keyboards do not send reliable key events:
 * Android reports every letter as "Unidentified", predictive keyboards type whole
 * words through composition, and Backspace on an empty field sends nothing at all.
 * So the spelling input is read from what actually lands in the field:
 *
 * - the field always holds a small invisible SENTINEL, so Backspace always has
 *   something to delete and always fires an input event;
 * - every change is diffed against the last value: removed characters are
 *   backspaces, added characters are typed letters (also mid-composition, so
 *   letters colour as you type them even on a predictive keyboard);
 * - a commit that brings in non-Latin text (a Chinese keyboard turning "ni" into 你)
 *   is ignored as a whole: its letters were already typed while composing.
 */

export const DICTATION_INPUT_SENTINEL = '\u00a0\u00a0'

/** Characters a spelling answer can contain; anything else in a diff means an IME commit, not typing. */
const LATIN = /^[\x20-\x7e\u00a0\u2018\u2019]*$/

export function diffTyped(previous: string, next: string): { deleted: number; inserted: string } {
  let common = 0
  const limit = Math.min(previous.length, next.length)
  while (common < limit && previous[common] === next[common]) common += 1
  return { deleted: previous.length - common, inserted: next.slice(common) }
}

interface Options {
  onChar: (char: string) => void
  onBackspace: () => void
}

export function useDictationTextInput({ onChar, onBackspace }: Options) {
  const lastRef = useRef(DICTATION_INPUT_SENTINEL)
  const composingRef = useRef(false)
  const handlersRef = useRef({ onChar, onBackspace })
  handlersRef.current = { onChar, onBackspace }

  const reset = useCallback((input: HTMLInputElement) => {
    input.value = DICTATION_INPUT_SENTINEL
    lastRef.current = DICTATION_INPUT_SENTINEL
    try {
      input.setSelectionRange(DICTATION_INPUT_SENTINEL.length, DICTATION_INPUT_SENTINEL.length)
    } catch {
      // Not focusable right now; the next focus resets it again.
    }
  }, [])

  const apply = useCallback((input: HTMLInputElement) => {
    const value = input.value
    const { deleted, inserted } = diffTyped(lastRef.current, value)
    lastRef.current = value
    if (!LATIN.test(inserted)) return
    for (let index = 0; index < deleted; index += 1) handlersRef.current.onBackspace()
    for (const char of inserted) {
      if (!/\s/.test(char)) handlersRef.current.onChar(char === '\u2019' || char === '\u2018' ? "'" : char)
    }
  }, [])

  return useMemo(
    () => ({
      defaultValue: DICTATION_INPUT_SENTINEL,
      onInput: (event: FormEvent<HTMLInputElement>) => {
        const input = event.currentTarget
        apply(input)
        if (!composingRef.current) reset(input)
      },
      onCompositionStart: () => {
        composingRef.current = true
      },
      onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => {
        composingRef.current = false
        const input = event.currentTarget
        apply(input)
        reset(input)
      },
      onFocus: (event: FormEvent<HTMLInputElement>) => {
        composingRef.current = false
        reset(event.currentTarget)
      },
    }),
    [apply, reset],
  )
}
