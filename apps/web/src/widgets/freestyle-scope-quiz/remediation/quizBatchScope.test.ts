import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyRemoteClientPreferences,
  resetClientPreferenceCacheForTest,
} from '@/shared/preferences/clientPreferences'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  buildBatchScopeLabel,
  filterQuestionsByBatchUnits,
  pickInitialBatchDisplayIndex,
  readBatchSelectedUnitIds,
  resolveNextUnfinishedBatch,
  writeBatchSelectedUnitIds,
} from './quizBatchScope'
import type { LiveQuizTelemetry, PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

function makeQuestion(id: number, palaceId: number): PalaceQuizQuestion {
  return {
    id,
    palace_id: palaceId,
    question_type: 'single_choice',
    stem: `Q${id}`,
    options: [
      { id: 'A', text: 'A' },
      { id: 'B', text: 'B' },
    ],
    correct_option_id: 'A',
    explanation: '',
    marked: false,
    correct_count: 0,
    attempt_count: 0,
  } as unknown as PalaceQuizQuestion
}

function makeUnit(overrides: Partial<UnitLiveSnapshot> & { unitId: string; palaceId: number; questionIds: number[] }): UnitLiveSnapshot {
  return {
    cardId: `card:${overrides.unitId}`,
    palaceTitle: `Palace ${overrides.palaceId}`,
    title: overrides.unitId,
    hasQuestions: overrides.questionIds.length > 0,
    mainAnswered: 0,
    mainTotal: overrides.questionIds.length,
    mainWrong: 0,
    remediationRound: 0,
    remediationAnswered: 0,
    remediationTotal: 0,
    remediationWrong: 0,
    phase: overrides.questionIds.length > 0 ? 'untested' : 'no_questions',
    effectiveRating: null,
    finalizedBy: null,
    finalizedRound: null,
    disposition: null,
    syncState: 'unsynced',
    syncedRating: null,
    syncedSource: null,
    ackedSchedule: null,
    canUndoSync: false,
    syncError: null,
    needsSync: false,
    wrongQuestionIds: [],
    ...overrides,
  }
}

function makeTelemetry(palaces: PalaceLiveSnapshot[]): LiveQuizTelemetry {
  const units = palaces.flatMap((p) => p.units)
  const unitById = new Map(units.map((u) => [u.unitId, u]))
  const unitByQuestionId = new Map<number, UnitLiveSnapshot>()
  for (const unit of units) {
    for (const qId of unit.questionIds) {
      unitByQuestionId.set(qId, unit)
    }
  }
  return {
    units,
    palaces,
    unitById,
    unitByQuestionId,
    weakUnits: [],
    weakQuestionIds: [],
    roundSummary: {
      totalUnits: units.length,
      totalPalaces: palaces.length,
      clearedPalaces: 0,
      scheduleClearedPalaces: 0,
      syncedPassedUnits: 0,
      syncedWeakUnits: 0,
      syncedTotalUnits: 0,
      unsyncedReadyUnits: 0,
      savingUnits: 0,
      failedSyncUnits: 0,
      weakUnits: 0,
      noQuestionUnits: 0,
      inProgressOrUntestedUnits: units.length,
    },
  }
}

function makePalace(
  palaceId: number,
  title: string,
  units: UnitLiveSnapshot[],
  extra?: { subjectId?: number; subjectName?: string; chapterId?: number; chapterName?: string },
): PalaceLiveSnapshot {
  return {
    palaceId,
    title,
    subjectId: extra?.subjectId ?? null,
    subjectName: extra?.subjectName ?? null,
    chapterId: extra?.chapterId ?? null,
    chapterName: extra?.chapterName ?? null,
    units,
    finalizedCount: 0,
    totalUnitCount: units.length,
    rememberedCount: 0,
    remediatedCount: 0,
    weakCount: 0,
    noQuestionCount: 0,
    syncedPassedCount: 0,
    syncedCount: 0,
    unsyncedReadyCount: 0,
    cleared: false,
    scheduleCleared: false,
  }
}

describe('quizBatchScope', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetClientPreferenceCacheForTest()
  })

  it('persists and clears batch selected unit ids per round', () => {
    expect(readBatchSelectedUnitIds('r1')).toEqual([])
    writeBatchSelectedUnitIds('r1', ['u1', 'u2', 'u1'])
    expect(readBatchSelectedUnitIds('r1')).toEqual(['u1', 'u2'])
    expect(readBatchSelectedUnitIds('r2')).toEqual([])
    writeBatchSelectedUnitIds('r1', [])
    expect(readBatchSelectedUnitIds('r1')).toEqual([])
  })

  it('reflects remote batch scope updates immediately via client preferences', () => {
    applyRemoteClientPreferences({
      freestyle_quiz_batch_scope: { 'round-sync': ['u3', 'u4'] },
    })
    expect(readBatchSelectedUnitIds('round-sync')).toEqual(['u3', 'u4'])

    applyRemoteClientPreferences({
      freestyle_quiz_batch_scope: {},
    })
    expect(readBatchSelectedUnitIds('round-sync')).toEqual([])
  })

  it('filters questions by selected units while preserving order and index map', () => {
    const q1 = makeQuestion(1, 10)
    const q2 = makeQuestion(2, 10)
    const q3 = makeQuestion(3, 20)
    const u1 = makeUnit({ unitId: 'u1', palaceId: 10, questionIds: [1, 2] })
    const u2 = makeUnit({ unitId: 'u2', palaceId: 20, questionIds: [3] })
    const telemetry = makeTelemetry([
      makePalace(10, '古希腊', [u1], { subjectId: 1, subjectName: '外国教育史' }),
      makePalace(20, '先秦', [u2], { subjectId: 2, subjectName: '中国教育史' }),
    ])

    const view = filterQuestionsByBatchUnits([q1, q2, q3], ['u2', 'stale-id'], telemetry)
    expect(view.isBatchActive).toBe(true)
    expect(view.validSelectedUnitIds).toEqual(['u2'])
    expect(view.questions.map((q) => q.id)).toEqual([3])
    expect(view.fullIndices).toEqual([2])
    expect(view.fullToDisplayIndex.get(2)).toBe(0)
    expect(view.fullToDisplayIndex.get(0)).toBeUndefined()
  })

  it('picks first unanswered question in batch', () => {
    const qs = [makeQuestion(1, 10), makeQuestion(2, 10), makeQuestion(3, 10)]
    expect(pickInitialBatchDisplayIndex(qs, { 1: { resolved: true } })).toBe(1)
    expect(pickInitialBatchDisplayIndex(qs, { 1: { resolved: true }, 2: { resolved: true }, 3: { resolved: true } })).toBe(0)
    expect(pickInitialBatchDisplayIndex([], {})).toBe(-1)
  })

  it('builds concise scope labels and resolves next unfinished subject/palace batch', () => {
    const u1 = makeUnit({ unitId: 'u1', palaceId: 10, questionIds: [1], mainAnswered: 1, mainTotal: 1 })
    const u2 = makeUnit({ unitId: 'u2', palaceId: 20, questionIds: [2, 3], mainAnswered: 0, mainTotal: 2 })
    const u3 = makeUnit({ unitId: 'u3', palaceId: 30, questionIds: [4], mainAnswered: 0, mainTotal: 1 })
    const telemetry = makeTelemetry([
      makePalace(10, '古希腊', [u1], { subjectId: 1, subjectName: '外国教育史', chapterId: 11, chapterName: '第一章' }),
      makePalace(20, '先秦', [u2], { subjectId: 2, subjectName: '中国教育史', chapterId: 21, chapterName: '第一章' }),
      makePalace(30, '教育心理学概述', [u3], { subjectId: 3, subjectName: '教育心理学', chapterId: 31, chapterName: '第一章' }),
    ])

    expect(buildBatchScopeLabel(['u1'], telemetry)).toBe('外国教育史')
    expect(buildBatchScopeLabel(['u1', 'u2'], telemetry)).toBe('外国教育史 等 2 科')

    const next = resolveNextUnfinishedBatch(['u1'], telemetry)
    expect(next).toEqual({ unitIds: ['u2'], label: '中国教育史' })
  })
})
