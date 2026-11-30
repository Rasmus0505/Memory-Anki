import type { QuizUnitRating } from '../quizUnitRatings'
import type { LiveQuizTelemetry, UnitLiveSnapshot } from './unitStatusModel'

export type RoundEndWriteReason =
  | 'quiz_passed'
  | 'untested'
  | 'no_questions'
  | 'weak_override'
  | 'weak_record'

export interface RoundEndWriteItem {
  unit: UnitLiveSnapshot
  cardId: string
  rating: QuizUnitRating
  reason: RoundEndWriteReason
}

export interface RoundEndPalaceImpact {
  palaceId: number
  title: string
  writes: RoundEndWriteItem[]
  keptWeakCount: number
  alreadySyncedPassedCount: number
}

export interface RoundEndImpactPlan {
  /** Units that will be written to FSRS if the user confirms with schedule write. */
  writes: RoundEndWriteItem[]
  /** Breakdown counts of writes. */
  writeRememberedCount: number
  writeWeakCount: number
  /** Units already written to FSRS that stay unchanged. */
  alreadySyncedPassed: UnitLiveSnapshot[]
  alreadySyncedWeakKept: UnitLiveSnapshot[]
  /** Weak units in this round (both synced and unsynced) that the switch controls. */
  weakUnits: UnitLiveSnapshot[]
  /** Per-palace breakdown for every palace with pending writes or kept weakness. */
  palaceImpacts: RoundEndPalaceImpact[]
  /** True when any unit was already written to FSRS earlier in this round. */
  hasPriorSyncedUnits: boolean
}

export function buildRoundEndImpact(
  telemetry: LiveQuizTelemetry,
  options: { passWeakUnits: boolean },
): RoundEndImpactPlan {
  const writes: RoundEndWriteItem[] = []
  const alreadySyncedPassed: UnitLiveSnapshot[] = []
  const alreadySyncedWeakKept: UnitLiveSnapshot[] = []
  const weakUnits: UnitLiveSnapshot[] = []

  for (const unit of telemetry.units) {
    if (!unit.cardId) continue
    const isWeak = unit.phase === 'weak_pending' || unit.phase === 'remediating'
    if (isWeak) weakUnits.push(unit)

    const isSyncedPass = unit.syncState === 'synced' && (unit.syncedRating === 3 || unit.syncedRating === 4)
    const isSyncedWeak = unit.syncState === 'synced' && (unit.syncedRating === 1 || unit.syncedRating === 2)

    if (isWeak) {
      if (options.passWeakUnits) {
        if (!isSyncedPass) {
          writes.push({
            unit,
            cardId: unit.cardId,
            rating: 3,
            reason: 'weak_override',
          })
        } else {
          alreadySyncedPassed.push(unit)
        }
      } else {
        const targetWeakRating: QuizUnitRating = unit.effectiveRating === 2 ? 2 : 1
        if (isSyncedWeak && unit.syncedRating === targetWeakRating) {
          alreadySyncedWeakKept.push(unit)
        } else {
          writes.push({
            unit,
            cardId: unit.cardId,
            rating: targetWeakRating,
            reason: 'weak_record',
          })
        }
      }
      continue
    }

    if (unit.phase === 'final_passed') {
      if (isSyncedPass) {
        alreadySyncedPassed.push(unit)
      } else {
        writes.push({
          unit,
          cardId: unit.cardId,
          rating: 3,
          reason: 'quiz_passed',
        })
      }
      continue
    }

    if (unit.phase === 'no_questions') {
      if (isSyncedPass) {
        alreadySyncedPassed.push(unit)
      } else if (isSyncedWeak && !options.passWeakUnits) {
        alreadySyncedWeakKept.push(unit)
      }
      // Decision A1: leave unsynced no-question units untouched in their original FSRS schedule.
      continue
    }

    // Untested or in_progress with questions: keep original FSRS schedule untouched unless already synced.
    if (isSyncedPass) {
      alreadySyncedPassed.push(unit)
    } else if (isSyncedWeak && !options.passWeakUnits) {
      alreadySyncedWeakKept.push(unit)
    }
  }

  const byPalace = new Map<number, RoundEndPalaceImpact>()
  for (const palace of telemetry.palaces) {
    byPalace.set(palace.palaceId, {
      palaceId: palace.palaceId,
      title: palace.title,
      writes: [],
      keptWeakCount: 0,
      alreadySyncedPassedCount: 0,
    })
  }
  for (const item of writes) {
    byPalace.get(item.unit.palaceId)?.writes.push(item)
  }
  for (const unit of alreadySyncedWeakKept) {
    const row = byPalace.get(unit.palaceId)
    if (row) row.keptWeakCount += 1
  }
  for (const unit of alreadySyncedPassed) {
    const row = byPalace.get(unit.palaceId)
    if (row) row.alreadySyncedPassedCount += 1
  }

  const palaceImpacts = [...byPalace.values()].filter(
    (row) => row.writes.length > 0 || row.keptWeakCount > 0,
  )

  return {
    writes,
    writeRememberedCount: writes.filter((w) => w.rating === 3).length,
    writeWeakCount: writes.filter((w) => w.rating !== 3).length,
    alreadySyncedPassed,
    alreadySyncedWeakKept,
    weakUnits,
    palaceImpacts,
    hasPriorSyncedUnits: alreadySyncedPassed.length > 0 || alreadySyncedWeakKept.length > 0,
  }
}
