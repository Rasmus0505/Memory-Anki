import type { FreestyleRoundQuizHistoryItem } from '@/modules/practice/public'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, FreestyleFeedConfig, FreestyleOverlayQuizState, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import { formatQuizSelectedAnswer } from '@/widgets/quiz-wrong-export/quizAnswerCopyText'

import type { QuizUnitBindingData } from '../quizUnitBindingData'

export interface QuizRoundSnapshot {
  questions: PalaceQuizQuestion[]
  questionStates: Record<number, QuizRuntimeState>
  currentIndex: number
  config?: FreestyleFeedConfig
  incomplete?: boolean
  restoredFromServer?: boolean
  overlay?: FreestyleOverlayQuizState
  ratingCards?: FreestyleCard[]
  bindingData?: QuizUnitBindingData | null
}
import type { LiveQuizTelemetry } from './unitStatusModel'

export type QuizRoundArchiveStatus =
  | 'cleared_all'
  | 'ai_remediated'
  | 'base_done_need_ai'
  | 'incomplete'

export interface ArchivedWrongQuestion {
  question: PalaceQuizQuestion
  palaceId: number | null
  palaceTitle: string
  unitTitle: string | null
  selectedAnswerText: string
  resolvedLater: boolean
  resolvedVia: 'retry' | 'ai_remediation' | null
  resolvedAt: number | null
}

export interface QuizRoundArchiveRecord {
  snapshot?: QuizRoundSnapshot
  id: string
  roundId: string
  settledAt: number
  palaceTitles: string[]
  mainTotal: number
  mainAnswered: number
  mainWrongInitial: number
  aiRemediationRoundsDone: number
  unitSummary: {
    directPassed: number
    remediatedPassed: number
    stillWeak: number
    pending: number
  }
  wrongItems: ArchivedWrongQuestion[]
  diagnosisEntries?: RemediationDiagnosisEntry[]
  status: QuizRoundArchiveStatus
}

export const ARCHIVE_STATUS_META: Record<
  QuizRoundArchiveStatus,
  {
    label: string
    toneClass: string
    accentBorderClass: string
  }
> = {
  cleared_all: {
    label: '全部通关',
    toneClass: 'border-success/40 bg-success-soft text-success-strong',
    accentBorderClass: 'border-l-success',
  },
  ai_remediated: {
    label: '补漏已通关',
    toneClass: 'border-primary/35 bg-primary-soft text-primary',
    accentBorderClass: 'border-l-primary',
  },
  base_done_need_ai: {
    label: '基础已评 · 待攻坚',
    toneClass: 'border-mark/40 bg-mark-soft text-mark',
    accentBorderClass: 'border-l-mark',
  },
  incomplete: {
    label: '中途结算',
    toneClass: 'border-warning/40 bg-warning-soft text-warning-strong',
    accentBorderClass: 'border-l-warning',
  },
}

const STORAGE_KEY = 'memory_anki.freestyle_quiz_archive.v1'
const DELETED_ROUND_IDS_KEY = 'memory_anki.freestyle_quiz_archive_deleted.v1'
const MAX_RECORDS = 60

function readDeletedRoundIds(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(DELETED_ROUND_IDS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set()
  } catch {
    return new Set()
  }
}

function addDeletedRoundId(roundId: string) {
  if (!roundId || typeof window === 'undefined') return
  try {
    const set = readDeletedRoundIds()
    set.add(roundId)
    window.localStorage.setItem(DELETED_ROUND_IDS_KEY, JSON.stringify([...set].slice(-120)))
  } catch {
    // Ignore storage quota errors
  }
}

export function computeArchiveStatus(
  record: Pick<
    QuizRoundArchiveRecord,
    'mainTotal' | 'mainAnswered' | 'aiRemediationRoundsDone' | 'unitSummary' | 'wrongItems'
  >,
): QuizRoundArchiveStatus {
  const remainingWrong = record.wrongItems.filter((item) => !item.resolvedLater).length
  const baseFinished = record.mainTotal > 0 && record.mainAnswered >= record.mainTotal
  if (!baseFinished) return 'incomplete'
  if (remainingWrong > 0) return 'base_done_need_ai'
  if (
    record.aiRemediationRoundsDone > 0
    || record.unitSummary.remediatedPassed > 0
    || record.wrongItems.some((item) => item.resolvedVia === 'ai_remediation')
  ) {
    return 'ai_remediated'
  }
  return 'cleared_all'
}

function readRawArchive(): QuizRoundArchiveRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is QuizRoundArchiveRecord => Boolean(item && typeof item.id === 'string'))
      .map((item) => ({
        ...item,
        wrongItems: Array.isArray(item.wrongItems) ? item.wrongItems : [],
        palaceTitles: Array.isArray(item.palaceTitles) ? item.palaceTitles : [],
        status: computeArchiveStatus(item),
      }))
  } catch {
    return []
  }
}

function writeRawArchive(records: readonly QuizRoundArchiveRecord[]): QuizRoundArchiveRecord[] {
  const normalized = records.slice(0, MAX_RECORDS).map((record) => ({
    ...record,
    status: computeArchiveStatus(record),
  }))
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized
}

export function listQuizRoundArchives(): QuizRoundArchiveRecord[] {
  return readRawArchive()
}

export function countPendingArchiveWrongs(records?: readonly QuizRoundArchiveRecord[]): number {
  const source = records ?? readRawArchive()
  return source.reduce(
    (sum, record) => sum + record.wrongItems.filter((item) => !item.resolvedLater).length,
    0,
  )
}

function summarizeWrongChoice(question: PalaceQuizQuestion, state: QuizRuntimeState | undefined): string {
  if (!state) return ''
  if (state.selectedOptionIds?.length) return state.selectedOptionIds.join('、')
  if (state.selectedOptionId) return state.selectedOptionId
  if (typeof state.trueFalseAnswer === 'boolean') return state.trueFalseAnswer ? '对' : '错'
  const rich = formatQuizSelectedAnswer(question, state)
  if (rich) return rich.length > 72 ? `${rich.slice(0, 71)}…` : rich
  return ''
}

export function archiveSettledRound({
  roundId,
  questions,
  questionStates,
  wrongQuestions,
  telemetry,
  aiRemediationRoundsDone,
  diagnosisEntries,
  palaceTitleById,
  settledAt = Date.now(),
  currentIndex = 0,
  config,
  overlay,
  ratingCards,
  bindingData,
}: {
  roundId: string
  questions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  wrongQuestions: readonly PalaceQuizQuestion[]
  telemetry: LiveQuizTelemetry
  aiRemediationRoundsDone: number
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  palaceTitleById?: ReadonlyMap<number, string>
  settledAt?: number
  currentIndex?: number
  config?: FreestyleFeedConfig
  overlay?: FreestyleOverlayQuizState | null
  ratingCards?: readonly FreestyleCard[]
  bindingData?: QuizUnitBindingData | null
}): QuizRoundArchiveRecord | null {
  const mainTotal = questions.length
  const mainAnswered = questions.filter((q) => Boolean(questionStates[q.id]?.resolved)).length
  if (mainAnswered === 0 && wrongQuestions.length === 0) {
    return null
  }

  const unitByQuestionId = new Map<number, string>()
  for (const unit of telemetry.units) {
    for (const qid of unit.questionIds) {
      if (!unitByQuestionId.has(qid)) {
        unitByQuestionId.set(qid, unit.title)
      }
    }
  }

  const titleSet = new Set<string>()
  for (const p of telemetry.palaces) {
    if (p.title) titleSet.add(p.title)
  }
  for (const q of questions) {
    if (q.palace_id != null) {
      const title = palaceTitleById?.get(q.palace_id)
      if (title) titleSet.add(title)
    }
  }

  const wrongItems: ArchivedWrongQuestion[] = wrongQuestions.map((question) => {
    const palaceId = question.palace_id ?? null
    const palaceTitle =
      (palaceId != null ? palaceTitleById?.get(palaceId) : undefined)
      || telemetry.palaces.find((p) => p.palaceId === palaceId)?.title
      || (palaceId != null ? `宫殿 ${palaceId}` : '未归属宫殿')
    return {
      question,
      palaceId,
      palaceTitle,
      unitTitle: unitByQuestionId.get(question.id) ?? null,
      selectedAnswerText: summarizeWrongChoice(question, questionStates[question.id]),
      resolvedLater: false,
      resolvedVia: null,
      resolvedAt: null,
    }
  })

  const directPassed = telemetry.units.filter(
    (u) => u.phase === 'final_passed' && u.finalizedBy === 'direct',
  ).length
  const remediatedPassed = telemetry.units.filter(
    (u) => u.phase === 'final_passed' && u.finalizedBy === 'remediated',
  ).length
  const stillWeak = telemetry.weakUnits.length
  const pending = telemetry.units.filter(
    (u) => u.phase === 'untested' || u.phase === 'in_progress',
  ).length

  const draft: QuizRoundArchiveRecord = {
    snapshot: JSON.parse(JSON.stringify({ questions, questionStates, currentIndex, config, overlay: overlay ?? undefined, ratingCards, bindingData })) as QuizRoundSnapshot,
    id: `${roundId || 'round'}-${settledAt}`,
    roundId: roundId || 'round',
    settledAt,
    palaceTitles: Array.from(titleSet),
    mainTotal,
    mainAnswered,
    mainWrongInitial: wrongItems.length,
    aiRemediationRoundsDone,
    unitSummary: { directPassed, remediatedPassed, stillWeak, pending },
    wrongItems,
    ...(diagnosisEntries && diagnosisEntries.length > 0 ? { diagnosisEntries: [...diagnosisEntries] } : {}),
    status: 'incomplete',
  }
  draft.status = computeArchiveStatus(draft)

  const existing = readRawArchive()
  writeRawArchive([draft, ...existing])
  return draft
}

export function updateArchiveSnapshot(archiveId: string, snapshot: QuizRoundSnapshot): void {
  const copy = JSON.parse(JSON.stringify(snapshot)) as QuizRoundSnapshot
  writeRawArchive(readRawArchive().map((record) => record.id === archiveId
    ? { ...record, snapshot: copy }
    : record))
}

export function markArchiveQuestionResolved(
  archiveId: string,
  questionId: number,
  via: 'retry' | 'ai_remediation' = 'retry',
  now = Date.now(),
): QuizRoundArchiveRecord[] {
  const existing = readRawArchive()
  const updated = existing.map((record) => {
    if (record.id !== archiveId) return record
    const wrongItems = record.wrongItems.map((item) =>
      item.question.id === questionId
        ? { ...item, resolvedLater: true, resolvedVia: via, resolvedAt: now }
        : item,
    )
    const next = { ...record, wrongItems }
    return { ...next, status: computeArchiveStatus(next) }
  })
  return writeRawArchive(updated)
}

export function markArchiveRoundAiRemediated(
  archiveId: string,
  passedQuestionIds?: readonly number[],
  now = Date.now(),
): QuizRoundArchiveRecord[] {
  const existing = readRawArchive()
  const targetSet = passedQuestionIds ? new Set(passedQuestionIds) : null
  const updated = existing.map((record) => {
    if (record.id !== archiveId) return record
    const wrongItems = record.wrongItems.map((item) => {
      if (item.resolvedLater) return item
      if (targetSet && !targetSet.has(item.question.id)) return item
      return {
        ...item,
        resolvedLater: true,
        resolvedVia: 'ai_remediation' as const,
        resolvedAt: now,
      }
    })
    const next: QuizRoundArchiveRecord = {
      ...record,
      aiRemediationRoundsDone: record.aiRemediationRoundsDone + 1,
      wrongItems,
    }
    return { ...next, status: computeArchiveStatus(next) }
  })
  return writeRawArchive(updated)
}

export function deleteQuizRoundArchive(archiveId: string): QuizRoundArchiveRecord[] {
  const existing = readRawArchive()
  const target = existing.find((record) => record.id === archiveId)
  if (target?.roundId) addDeletedRoundId(target.roundId)
  return writeRawArchive(existing.filter((record) => record.id !== archiveId))
}

export function mergeServerRoundHistoryIntoArchives(
  serverItems: readonly FreestyleRoundQuizHistoryItem[],
): QuizRoundArchiveRecord[] {
  const deleted = readDeletedRoundIds()
  const existing = readRawArchive()
  const byRoundId = new Map<string, QuizRoundArchiveRecord>()
  for (const record of existing) {
    if (!byRoundId.has(record.roundId)) {
      byRoundId.set(record.roundId, record)
    }
  }

  let changed = false
  const merged = [...existing]

  for (const item of serverItems) {
    if (!item.round_id || deleted.has(item.round_id)) continue
    const parsedAt = Date.parse(item.settled_at)
    const settledAt = Number.isFinite(parsedAt) ? parsedAt : Date.now()
    const existingRecord = byRoundId.get(item.round_id)

    if (!existingRecord) {
      const wrongItems: ArchivedWrongQuestion[] = item.wrong_items.map((w) => ({
        question: w.question,
        palaceId: w.palace_id,
        palaceTitle: w.palace_title,
        unitTitle: null,
        selectedAnswerText: w.selected_answer_text,
        resolvedLater: false,
        resolvedVia: null,
        resolvedAt: null,
      }))
      const draft: QuizRoundArchiveRecord = {
        id: `srv-${item.round_id}`,
        roundId: item.round_id,
        settledAt,
        palaceTitles: item.palace_titles,
        mainTotal: item.main_total,
        mainAnswered: item.main_answered,
        mainWrongInitial: wrongItems.length,
        aiRemediationRoundsDone: 0,
        unitSummary: {
          directPassed: 0,
          remediatedPassed: 0,
          stillWeak: wrongItems.length,
          pending: 0,
        },
        wrongItems,
        status: 'incomplete',
      }
      draft.status = computeArchiveStatus(draft)
      merged.push(draft)
      byRoundId.set(item.round_id, draft)
      changed = true
    } else if (
      existingRecord.wrongItems.length === 0
      && item.wrong_items.length > 0
    ) {
      existingRecord.wrongItems = item.wrong_items.map((w) => ({
        question: w.question,
        palaceId: w.palace_id,
        palaceTitle: w.palace_title,
        unitTitle: null,
        selectedAnswerText: w.selected_answer_text,
        resolvedLater: false,
        resolvedVia: null,
        resolvedAt: null,
      }))
      existingRecord.mainTotal = Math.max(existingRecord.mainTotal, item.main_total)
      existingRecord.mainAnswered = Math.max(existingRecord.mainAnswered, item.main_answered)
      existingRecord.mainWrongInitial = existingRecord.wrongItems.length
      existingRecord.status = computeArchiveStatus(existingRecord)
      changed = true
    }
  }

  merged.sort((a, b) => b.settledAt - a.settledAt)
  return changed ? writeRawArchive(merged) : existing
}
