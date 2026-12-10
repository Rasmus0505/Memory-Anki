/**
 * The shadowing loop for one sentence, as pure decisions:
 *
 *   auto · echo     listen → record (auto-stop) → review (original, then you) → countdown → next
 *   auto · overlap  listen + record together → review → countdown → next
 *   manual          listen once → wait. Every later step is a key press.
 *
 * The page performs the steps; this file only says which step comes next.
 */

export type ShadowGear = 'auto' | 'manual'
export type ShadowRhythm = 'echo' | 'overlap'
export type ShadowPhase = 'ready' | 'listening' | 'recording' | 'reviewing' | 'deciding'
export type ShadowStep = 'listen' | 'listen+record' | 'record' | 'review' | 'decide' | 'wait' | 'pass'

export interface ShadowFlow {
  gear: ShadowGear
  rhythm: ShadowRhythm
}

/** Auto gear: how long the "next sentence" countdown runs after the review. */
export const DECIDE_MS = 2600
/** Pause between the original ending and the microphone opening (echo). */
export const ECHO_GAP_MS = 180

export function stepOnEnter(flow: ShadowFlow): ShadowStep {
  if (flow.gear === 'manual') return 'listen'
  return flow.rhythm === 'overlap' ? 'listen+record' : 'listen'
}

export function stepAfterListen(flow: ShadowFlow): ShadowStep {
  return flow.gear === 'auto' && flow.rhythm === 'echo' ? 'record' : 'wait'
}

export function stepAfterRecord(heardSpeech: boolean): ShadowStep {
  return heardSpeech ? 'review' : 'wait'
}

export function stepAfterReview(flow: ShadowFlow): ShadowStep {
  return flow.gear === 'auto' ? 'decide' : 'wait'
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
