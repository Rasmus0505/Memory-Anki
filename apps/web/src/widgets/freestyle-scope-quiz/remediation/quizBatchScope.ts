import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  getClientPreferenceCacheStatus,
  hasLoadedClientPreferences,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
import type { LiveQuizTelemetry, PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

const BATCH_SCOPE_STORAGE_PREFIX = 'memory-anki:freestyle-quiz-batch-scope:v1:'
const MAX_SYNCED_BATCH_ROUNDS = 20

function storageKey(roundId: string): string {
  return `${BATCH_SCOPE_STORAGE_PREFIX}${roundId}`
}

function isBatchScopeMap(value: unknown): value is Record<string, string[]> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function normalizeUnitIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.map(String).filter(Boolean))]
}

function readLocalBatchSelectedUnitIds(roundId: string): string[] {
  if (!roundId || typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey(roundId))
    if (!raw) return []
    return normalizeUnitIds(JSON.parse(raw))
  } catch {
    return []
  }
}

function writeLocalBatchSelectedUnitIds(roundId: string, clean: readonly string[]): void {
  if (!roundId || typeof window === 'undefined') return
  try {
    if (clean.length === 0) {
      window.localStorage.removeItem(storageKey(roundId))
      return
    }
    window.localStorage.setItem(storageKey(roundId), JSON.stringify(clean))
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function readSyncedBatchScopeMap(): Record<string, string[]> {
  const cached = getClientPreferenceCacheStatus('freestyle_quiz_batch_scope', isBatchScopeMap)
  if (!cached.value) return {}
  const next: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(cached.value)) {
    const clean = normalizeUnitIds(value)
    if (key && clean.length > 0) next[key] = clean
  }
  return next
}

export function readBatchSelectedUnitIds(roundId: string): string[] {
  if (!roundId || typeof window === 'undefined') return []
  const cached = getClientPreferenceCacheStatus('freestyle_quiz_batch_scope', isBatchScopeMap)
  if (cached.value) {
    const synced = normalizeUnitIds(cached.value[roundId])
    writeLocalBatchSelectedUnitIds(roundId, synced)
    return synced
  }
  if (cached.hasEntry || hasLoadedClientPreferences()) {
    const legacy = readLocalBatchSelectedUnitIds(roundId)
    if (legacy.length > 0) {
      writeBatchSelectedUnitIds(roundId, legacy)
    }
    return legacy
  }
  return readLocalBatchSelectedUnitIds(roundId)
}

export function writeBatchSelectedUnitIds(roundId: string, unitIds: readonly string[]): void {
  if (!roundId || typeof window === 'undefined') return
  const clean = [...new Set(unitIds.filter(Boolean))]
  writeLocalBatchSelectedUnitIds(roundId, clean)
  const currentMap = readSyncedBatchScopeMap()
  const nextMap: Record<string, string[]> = {}
  const entries = Object.entries(currentMap).filter(([key]) => key !== roundId)
  const trimmed = clean.length > 0
    ? entries.slice(-(MAX_SYNCED_BATCH_ROUNDS - 1))
    : entries.slice(-MAX_SYNCED_BATCH_ROUNDS)
  for (const [key, value] of trimmed) {
    nextMap[key] = value
  }
  if (clean.length > 0) {
    nextMap[roundId] = clean
  }
  void saveClientPreference('freestyle_quiz_batch_scope', nextMap)
}

export interface BatchQuestionView {
  isBatchActive: boolean
  questions: PalaceQuizQuestion[]
  fullIndices: number[]
  fullToDisplayIndex: Map<number, number>
  validSelectedUnitIds: string[]
}

export function filterQuestionsByBatchUnits(
  allQuestions: readonly PalaceQuizQuestion[],
  selectedUnitIds: readonly string[],
  telemetry: LiveQuizTelemetry,
): BatchQuestionView {
  if (selectedUnitIds.length === 0 || telemetry.units.length === 0) {
    const fullIndices = allQuestions.map((_, idx) => idx)
    const fullToDisplayIndex = new Map<number, number>()
    for (let i = 0; i < allQuestions.length; i += 1) {
      fullToDisplayIndex.set(i, i)
    }
    return {
      isBatchActive: false,
      questions: [...allQuestions],
      fullIndices,
      fullToDisplayIndex,
      validSelectedUnitIds: [],
    }
  }

  const validSelectedUnitIds = selectedUnitIds.filter((id) => telemetry.unitById.has(id))
  if (validSelectedUnitIds.length === 0) {
    const fullIndices = allQuestions.map((_, idx) => idx)
    const fullToDisplayIndex = new Map<number, number>()
    for (let i = 0; i < allQuestions.length; i += 1) {
      fullToDisplayIndex.set(i, i)
    }
    return {
      isBatchActive: false,
      questions: [...allQuestions],
      fullIndices,
      fullToDisplayIndex,
      validSelectedUnitIds: [],
    }
  }

  const allowedQuestionIds = new Set<number>()
  for (const unitId of validSelectedUnitIds) {
    const unit = telemetry.unitById.get(unitId)
    if (!unit) continue
    for (const qId of unit.questionIds) {
      allowedQuestionIds.add(qId)
    }
  }

  const questions: PalaceQuizQuestion[] = []
  const fullIndices: number[] = []
  const fullToDisplayIndex = new Map<number, number>()
  for (let fullIdx = 0; fullIdx < allQuestions.length; fullIdx += 1) {
    const q = allQuestions[fullIdx]
    if (!allowedQuestionIds.has(q.id)) continue
    fullToDisplayIndex.set(fullIdx, questions.length)
    questions.push(q)
    fullIndices.push(fullIdx)
  }

  return {
    isBatchActive: true,
    questions,
    fullIndices,
    fullToDisplayIndex,
    validSelectedUnitIds,
  }
}

export function pickInitialBatchDisplayIndex(
  batchQuestions: readonly PalaceQuizQuestion[],
  questionStates: Readonly<Record<number, QuizRuntimeState>>,
): number {
  if (batchQuestions.length === 0) return -1
  const firstUnanswered = batchQuestions.findIndex((q) => !questionStates[q.id]?.resolved)
  return firstUnanswered >= 0 ? firstUnanswered : 0
}

interface HierarchyGroup {
  key: string
  label: string
  unitIds: string[]
  units: UnitLiveSnapshot[]
}

function buildSubjectGroups(palaces: readonly PalaceLiveSnapshot[]): HierarchyGroup[] {
  const map = new Map<string, HierarchyGroup>()
  for (const palace of palaces) {
    const key = palace.subjectId != null
      ? `s:${palace.subjectId}`
      : palace.subjectName
        ? `sn:${palace.subjectName}`
        : 's:none'
    const label = palace.subjectName || '未分类学科'
    let group = map.get(key)
    if (!group) {
      group = { key, label, unitIds: [], units: [] }
      map.set(key, group)
    }
    for (const unit of palace.units) {
      group.unitIds.push(unit.unitId)
      group.units.push(unit)
    }
  }
  return [...map.values()]
}

function buildChapterGroups(palaces: readonly PalaceLiveSnapshot[]): HierarchyGroup[] {
  const map = new Map<string, HierarchyGroup>()
  for (const palace of palaces) {
    const subjectKey = palace.subjectId != null
      ? `s:${palace.subjectId}`
      : palace.subjectName
        ? `sn:${palace.subjectName}`
        : 's:none'
    const key = palace.chapterId != null
      ? `${subjectKey}|c:${palace.chapterId}`
      : palace.chapterName
        ? `${subjectKey}|cn:${palace.chapterName}`
        : `${subjectKey}|c:none`
    const label = palace.chapterName || '未分章节'
    let group = map.get(key)
    if (!group) {
      group = { key, label, unitIds: [], units: [] }
      map.set(key, group)
    }
    for (const unit of palace.units) {
      group.unitIds.push(unit.unitId)
      group.units.push(unit)
    }
  }
  return [...map.values()]
}

function buildPalaceGroups(palaces: readonly PalaceLiveSnapshot[]): HierarchyGroup[] {
  return palaces.map((palace) => ({
    key: `p:${palace.palaceId}`,
    label: palace.title,
    unitIds: palace.units.map((u) => u.unitId),
    units: palace.units,
  }))
}

function matchesWholeGroups(
  selectedSet: ReadonlySet<string>,
  groups: readonly HierarchyGroup[],
): HierarchyGroup[] | null {
  if (selectedSet.size === 0 || groups.length === 0) return null
  const matched: HierarchyGroup[] = []
  let coveredCount = 0
  for (const group of groups) {
    if (group.unitIds.length === 0) continue
    const hitCount = group.unitIds.filter((id) => selectedSet.has(id)).length
    if (hitCount === 0) continue
    if (hitCount !== group.unitIds.length) return null
    matched.push(group)
    coveredCount += hitCount
  }
  return coveredCount === selectedSet.size && matched.length > 0 ? matched : null
}

function groupHasUnansweredQuestions(group: HierarchyGroup): boolean {
  return group.units.some((u) => u.mainTotal > 0 && u.mainAnswered < u.mainTotal)
}

function pickNextUnfinishedGroup(
  groups: readonly HierarchyGroup[],
  selectedSet: ReadonlySet<string>,
): { unitIds: string[]; label: string } | null {
  if (groups.length === 0) return null
  let lastSelectedIdx = -1
  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i].unitIds.some((id) => selectedSet.has(id))) {
      lastSelectedIdx = i
    }
  }
  for (let offset = 1; offset <= groups.length; offset += 1) {
    const candidate = groups[(lastSelectedIdx + offset) % groups.length]
    const allAlreadySelected = candidate.unitIds.every((id) => selectedSet.has(id))
    if (allAlreadySelected) continue
    if (groupHasUnansweredQuestions(candidate)) {
      return { unitIds: candidate.unitIds, label: candidate.label }
    }
  }
  return null
}

export function buildBatchScopeLabel(
  selectedUnitIds: readonly string[],
  telemetry: LiveQuizTelemetry,
): string {
  const selectedSet = new Set(selectedUnitIds)
  if (selectedSet.size === 0) return ''
  const hasHierarchy = telemetry.palaces.some((p) => Boolean(p.subjectName || p.chapterName))
  if (hasHierarchy) {
    const subjects = buildSubjectGroups(telemetry.palaces)
    const matchedSubjects = matchesWholeGroups(selectedSet, subjects)
    if (matchedSubjects) {
      return matchedSubjects.length === 1
        ? matchedSubjects[0].label
        : `${matchedSubjects[0].label} 等 ${matchedSubjects.length} 科`
    }
    const chapters = buildChapterGroups(telemetry.palaces)
    const matchedChapters = matchesWholeGroups(selectedSet, chapters)
    if (matchedChapters) {
      return matchedChapters.length === 1
        ? matchedChapters[0].label
        : `${matchedChapters[0].label} 等 ${matchedChapters.length} 章`
    }
  }
  const palaces = buildPalaceGroups(telemetry.palaces)
  const matchedPalaces = matchesWholeGroups(selectedSet, palaces)
  if (matchedPalaces) {
    return matchedPalaces.length === 1
      ? matchedPalaces[0].label
      : `${matchedPalaces[0].label} 等 ${matchedPalaces.length} 宫`
  }
  if (selectedUnitIds.length === 1) {
    return telemetry.unitById.get(selectedUnitIds[0])?.title ?? '已选 1 单元'
  }
  return `已选 ${selectedUnitIds.length} 单元`
}

export function resolveNextUnfinishedBatch(
  selectedUnitIds: readonly string[],
  telemetry: LiveQuizTelemetry,
): { unitIds: string[]; label: string } | null {
  const selectedSet = new Set(selectedUnitIds)
  if (selectedSet.size === 0 || telemetry.palaces.length === 0) return null
  const hasHierarchy = telemetry.palaces.some((p) => Boolean(p.subjectName || p.chapterName))

  if (hasHierarchy) {
    const subjects = buildSubjectGroups(telemetry.palaces)
    if (matchesWholeGroups(selectedSet, subjects)) {
      const next = pickNextUnfinishedGroup(subjects, selectedSet)
      if (next) return next
    }
    const chapters = buildChapterGroups(telemetry.palaces)
    if (matchesWholeGroups(selectedSet, chapters)) {
      const next = pickNextUnfinishedGroup(chapters, selectedSet)
      if (next) return next
    }
  }

  const palaces = buildPalaceGroups(telemetry.palaces)
  const nextPalace = pickNextUnfinishedGroup(palaces, selectedSet)
  if (nextPalace) return nextPalace

  const remainingUnits = telemetry.units.filter(
    (u) => !selectedSet.has(u.unitId) && u.mainTotal > 0 && u.mainAnswered < u.mainTotal,
  )
  if (remainingUnits.length > 0) {
    return {
      unitIds: remainingUnits.map((u) => u.unitId),
      label: remainingUnits.length === 1 ? remainingUnits[0].title : `剩余 ${remainingUnits.length} 单元`,
    }
  }
  return null
}
