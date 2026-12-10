import { useCallback, useRef } from 'react'
import { recordEnglishAttemptApi } from '@/modules/english/domain/english-entity/api'

const MAX_ACTIVE_MS = 180_000

/**
 * Logs each finished dictation sentence (time spent + slips): it counts toward the
 * practice streak, and a sloppy sentence lands in the 难句本 (`onHardAdded`).
 */
export function useDictationAttemptLog(onHardAdded: () => void) {
  // Stamped when the course loads, before any sentence can finish.
  const activeSinceRef = useRef(0)
  const onHardAddedRef = useRef(onHardAdded)
  onHardAddedRef.current = onHardAdded

  const restartClock = useCallback(() => {
    activeSinceRef.current = Date.now()
  }, [])

  const logSentence = useCallback(
    (courseId: number, sentenceIndex: number, slips: { errors: number; hints: number } | undefined) => {
      const now = Date.now()
      const activeMs = Math.min(MAX_ACTIVE_MS, now - activeSinceRef.current)
      activeSinceRef.current = now
      void recordEnglishAttemptApi({
        courseId,
        sentenceIndex,
        mode: 'dictation',
        activeMs,
        errors: slips?.errors ?? 0,
        hints: slips?.hints ?? 0,
      })
        .then((attempt) => {
          if (attempt?.hardAdded) onHardAddedRef.current()
        })
        .catch(() => undefined)
    },
    [],
  )

  return { restartClock, logSentence }
}
