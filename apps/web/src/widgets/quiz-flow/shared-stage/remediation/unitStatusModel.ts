export interface UnitLiveSnapshot {
  unitId: string
  cardId: string
  palaceId: number
  palaceTitle: string
  title: string
  hasQuestions: boolean
  mainAnswered: number
  mainTotal: number
  mainWrong: number
  remediationRound: number
  remediationAnswered: number
  remediationTotal: number
  remediationWrong: number
  phase: 'no_questions' | 'untested' | 'in_progress' | 'weak_pending' | 'remediating' | 'final_passed'
  effectiveRating: 1 | 2 | 3 | 4 | null
  finalizedBy: 'direct' | 'remediated' | 'skipped' | 'flip' | null
  finalizedRound: number | null
  disposition?: 'skipped_done' | 'deferred_later' | null
  syncState: 'synced' | 'saving' | 'failed' | 'unsynced'
  syncedRating: 1 | 2 | 3 | 4 | null
  syncedSource: 'flip' | 'quiz' | null
  ackedSchedule: {
    intervalDays: number | null
    dueDate: string | null
    scheduleChanged: boolean | null
    intradayKind: 'retry' | 'step' | null
    retryAfterMinutes: number | null
  } | null
  canUndoSync: boolean
  syncError: string | null
  needsSync: boolean
  questionIds: number[]
  wrongQuestionIds: number[]
}
