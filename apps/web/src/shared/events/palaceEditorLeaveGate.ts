let pending = 0
const waiters: Array<() => void> = []
let editorVisitOpen = false

export function beginPalaceEditorLeave(): void {
  pending += 1
}

export function endPalaceEditorLeave(): void {
  pending = Math.max(0, pending - 1)
  if (pending > 0) return
  const current = waiters.splice(0, waiters.length)
  current.forEach((resolve) => resolve())
}
/** Count one in-flight leave flush, including a flush that already settled. */
export function trackPalaceEditorLeave(work: Promise<unknown> | undefined): void {
  beginPalaceEditorLeave()
  void Promise.resolve(work).finally(() => endPalaceEditorLeave())
}
/** One tick per palace-editor visit. Queues consume it when they become active. */
export function notePalaceEditorOpen(): void {
  if (editorVisitOpen) return
  editorVisitOpen = true
}

export function notePalaceEditorClosed(): void {
  editorVisitOpen = false
}