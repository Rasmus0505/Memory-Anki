/**
 * Shadowing, as pure decisions. There is exactly one automatic step:
 *
 *   entering a sentence (or, in mixed mode, finishing its spelling) plays the original once.
 *
 * Everything after that is the learner's: hold to record, release to stop, tap a card to
 * hear the original or the latest take, tap next. Nothing plays or moves on by itself.
 */

/** A press shorter than this is a tap, not a take: we say "hold to talk" instead of saving noise. */
export const HOLD_MIN_MS = 350

/** A take may run at most this long past the original sentence (as heard at the current speed). */
export const TAKE_GRACE_MS = 2000

/** How long a take may last: the sentence as heard at the current speed, plus a little grace. */
export function takeCapMs(sentenceMs: number, speed: number): number {
  const heard = Math.max(800, sentenceMs) / Math.max(0.25, speed || 1)
  return Math.round(heard + TAKE_GRACE_MS)
}

export type TakeVerdict = 'keep' | 'too-short' | 'silent'

/**
 * What to do with a finished take. Silence is only trusted when the level meter was
 * really running — a suspended audio graph reads as silence and must not eat a real take.
 */
export function judgeTake(take: { ms: number; heardSpeech: boolean; metered: boolean }): TakeVerdict {
  if (take.ms < HOLD_MIN_MS) return 'too-short'
  if (take.metered && !take.heardSpeech) return 'silent'
  return 'keep'
}

/** Where a course resumes: the saved sentence unless it is passed, else the next unpassed one. */
export function resumeIndex(count: number, saved: number, passed: ReadonlySet<number>): number {
  if (count <= 0) return 0
  const clamped = Math.min(Math.max(0, saved), count - 1)
  if (!passed.has(clamped)) return clamped
  for (let offset = 1; offset < count; offset += 1) {
    const index = (clamped + offset) % count
    if (!passed.has(index)) return index
  }
  return clamped
}
