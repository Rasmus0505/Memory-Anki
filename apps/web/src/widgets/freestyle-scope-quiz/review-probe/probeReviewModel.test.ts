import { describe, expect, it } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import type { LiveQuizTelemetry, UnitLiveSnapshot } from '../remediation/unitStatusModel'
import {
  buildProbeReviewPlan,
  findNextUnansweredProbeIndex,
  isCondensedQuestionStale,
  isMainQuestionDesensitized,
  resolveInitialReviewMode,
  resolveUnitRatingPrompt,
} from './probeReviewModel'

function makeQuestion(id: number, overrides: Partial<PalaceQuizQuestion> = {}): PalaceQuizQuestion {
  return {
    id,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem: `题干 ${id}`,
    options: [
      { id: 'A', text: '甲' },
      { id: 'B', text: '乙' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '解析',
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-11-30T00:00:00Z',
      generation_mode: 'manual',
    },
    sort_order: id,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    created_at: null,
    updated_at: null,
    ...overrides,
  }
}

function makeUnit(unitId: string, questionIds: number[], overrides: Partial<UnitLiveSnapshot> = {}): UnitLiveSnapshot {
  return {
    unitId,
    cardId: `card:${unitId}`,
    palaceId: 1,
    palaceTitle: '中教史',
    title: `单元 ${unitId}`,
    hasQuestions: questionIds.length > 0,
    mainAnswered: 0,
    mainTotal: questionIds.length,
    mainWrong: 0,
    remediationRound: 0,
    remediationAnswered: 0,
    remediationTotal: 0,
    remediationWrong: 0,
    phase: 'untested',
    effectiveRating: null,
    finalizedBy: null,
    finalizedRound: null,
    syncState: 'unsynced',
    syncedRating: null,
    syncedSource: null,
    ackedSchedule: null,
    canUndoSync: false,
    syncError: null,
    needsSync: false,
    questionIds,
    wrongQuestionIds: [],
    ...overrides,
  }
}

function makeTelemetry(units: UnitLiveSnapshot[]): LiveQuizTelemetry {
  const unitById = new Map<string, UnitLiveSnapshot>()
  const unitByQuestionId = new Map<number, UnitLiveSnapshot>()
  for (const unit of units) {
    unitById.set(unit.unitId, unit)
    for (const qid of unit.questionIds) unitByQuestionId.set(qid, unit)
  }
  return {
    units,
    palaces: [],
    unitById,
    unitByQuestionId,
    weakUnits: [],
    weakQuestionIds: [],
    roundSummary: {
      totalUnits: units.length,
      totalPalaces: 1,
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

function makeBranchCard(unitId: string, isNew = false): FreestyleCard {
  return {
    id: `card:${unitId}`,
    type: 'mindmap_branch',
    content_type: 'mindmap_branch',
    palace_id: 1,
    palace_title: '中教史',
    unit_id: unitId,
    unit_revision: 1,
    anchor_uid: `anchor:${unitId}`,
    context_path: [],
    node_uids: [`anchor:${unitId}`],
    node_count: 1,
    is_new: isNew,
  }
}

describe('probeReviewModel', () => {
  it('picks high-value probes and cuts redundant questions for stable/normal units', () => {
    const questions = [
      makeQuestion(1, { correct_count: 3, attempt_count: 3, probe_signal: { consecutive_correct: 3, consecutive_fast_correct: 3, last_duration_ms: 4000, last_is_correct: true, last_attempted_at: null } }),
      makeQuestion(2, { correct_count: 1, attempt_count: 1, probe_signal: { consecutive_correct: 1, consecutive_fast_correct: 0, last_duration_ms: 22000, last_is_correct: true, last_attempted_at: null } }),
      makeQuestion(3, { incorrect_count: 2, attempt_count: 2, probe_signal: { consecutive_correct: 0, consecutive_fast_correct: 0, last_duration_ms: 9000, last_is_correct: false, last_attempted_at: null } }),
      makeQuestion(4, { marked: true }),
      makeQuestion(5),
      makeQuestion(6),
    ]
    const unit = makeUnit('u1', [1, 2, 3, 4, 5, 6])
    const plan = buildProbeReviewPlan({
      allQuestions: questions,
      questionStates: {},
      telemetry: makeTelemetry([unit]),
      cards: [makeBranchCard('u1', false)],
      bindingData: null,
      mode: 'probe',
    })

    // Normal unit (1 wrong question out of 6) gets 2 probes:
    // #3 wrong (180) > #4 marked+unseen (80) > #2 hesitant (55) > #5/#6 unseen (35) > #1 fast-stale (-80)
    expect(plan.questions.map((q) => q.id)).toEqual([3, 4])
    expect(plan.unitPlans.get('u1')?.drilldownIds).toEqual([2, 5, 6])
    expect(plan.savedQuestionCount).toBe(4)
  })

  it('auto-expands up to 3 drilldown questions when a probe is answered wrong', () => {
    const questions = [1, 2, 3, 4, 5, 6, 7].map((id) => makeQuestion(id))
    const unit = makeUnit('u1', [1, 2, 3, 4, 5, 6, 7])
    const telemetry = makeTelemetry([unit])

    const beforeWrong = buildProbeReviewPlan({
      allQuestions: questions,
      questionStates: {},
      telemetry,
      cards: [makeBranchCard('u1', false)],
      bindingData: null,
      mode: 'probe',
    })
    expect(beforeWrong.questions).toHaveLength(2)
    expect(beforeWrong.unitPlans.get('u1')?.isDrilledDown).toBe(false)

    const firstProbeId = beforeWrong.questions[0].id
    const afterWrong = buildProbeReviewPlan({
      allQuestions: questions,
      questionStates: { [firstProbeId]: { resolved: true, correct: false } },
      telemetry,
      cards: [makeBranchCard('u1', false)],
      bindingData: null,
      mode: 'probe',
    })
    expect(afterWrong.unitPlans.get('u1')?.isDrilledDown).toBe(true)
    // 2 probes + max 3 drilldown extras = 5
    expect(afterWrong.questions).toHaveLength(5)
    expect(afterWrong.savedQuestionCount).toBe(2)
  })

  it('prioritizes fresh condensed multi-point questions and retires them after 2 consecutive corrects', () => {
    const condensedFresh = makeQuestion(101, {
      question_type: 'matching',
      source_meta: {
        source_kind: 'review_condensed',
        page_numbers: null,
        image_names: null,
        extra_prompt: '',
        ai_call_log_id: null,
        generated_at: '2026-11-30T00:00:00Z',
        generation_mode: 'condensed_review',
        condensed_unit_id: 'u1',
      },
    })
    const condensedStale = makeQuestion(102, {
      question_type: 'matching',
      correct_count: 2,
      attempt_count: 2,
      probe_signal: {
        consecutive_correct: 2,
        consecutive_fast_correct: 2,
        last_duration_ms: 8000,
        last_is_correct: true,
        last_attempted_at: null,
      },
      source_meta: {
        source_kind: 'review_condensed',
        page_numbers: null,
        image_names: null,
        extra_prompt: '',
        ai_call_log_id: null,
        generated_at: '2026-11-30T00:00:00Z',
        generation_mode: 'condensed_review',
        condensed_unit_id: 'u1',
      },
    })
    const main1 = makeQuestion(1)
    const main2 = makeQuestion(2)

    expect(isCondensedQuestionStale(condensedFresh)).toBe(false)
    expect(isCondensedQuestionStale(condensedStale)).toBe(true)

    const unit = makeUnit('u1', [1, 2, 101, 102])
    const plan = buildProbeReviewPlan({
      allQuestions: [main1, main2, condensedFresh, condensedStale],
      questionStates: {},
      telemetry: makeTelemetry([unit]),
      cards: [makeBranchCard('u1', false)],
      bindingData: null,
      mode: 'probe',
    })
    // Fresh multi-point condensed question takes 1-question probe budget!
    expect(plan.questions.map((q) => q.id)).toEqual([101])
    expect(plan.condensedFreshTotal).toBe(1)

    // In full mode, condensed questions stay out of main exam bank when main questions exist.
    const fullPlan = buildProbeReviewPlan({
      allQuestions: [main1, main2, condensedFresh, condensedStale],
      questionStates: {},
      telemetry: makeTelemetry([unit]),
      cards: [makeBranchCard('u1', false)],
      bindingData: null,
      mode: 'full',
    })
    expect(fullPlan.questions.map((q) => q.id)).toEqual([1, 2])
  })

  it('flags units whose main-bank questions are desensitized and resolves manual rating prompt', () => {
    const fastSignal = {
      consecutive_correct: 2,
      consecutive_fast_correct: 2,
      last_duration_ms: 4000,
      last_is_correct: true,
      last_attempted_at: null,
    }
    const q1 = makeQuestion(1, { correct_count: 2, attempt_count: 2, probe_signal: fastSignal })
    const q2 = makeQuestion(2, { correct_count: 2, attempt_count: 2, probe_signal: fastSignal })
    const q3 = makeQuestion(3, { correct_count: 2, attempt_count: 2, probe_signal: fastSignal })
    expect(isMainQuestionDesensitized(q1)).toBe(true)

    const unit1 = makeUnit('u1', [1, 2, 3])
    const unit2 = makeUnit('u2', [4])
    const q4 = makeQuestion(4)
    const telemetry = makeTelemetry([unit1, unit2])

    const states = { [q1.id]: { resolved: true, correct: true } }
    const plan = buildProbeReviewPlan({
      allQuestions: [q1, q2, q3, q4],
      questionStates: states,
      telemetry,
      cards: [makeBranchCard('u1', false), makeBranchCard('u2', false)],
      bindingData: null,
      mode: 'probe',
    })
    expect(plan.staleUnitIds).toEqual(['u1'])

    // Stable all-fast unit gets budget 1, so answering q1 triggers the manual rating prompt!
    const prompt = resolveUnitRatingPrompt({
      currentQuestion: q1,
      questionStates: states,
      telemetry,
      probePlan: plan,
    })
    expect(prompt).not.toBeNull()
    expect(prompt?.allCorrect).toBe(true)
    expect(prompt?.savedCount).toBe(2)

    const nextIdx = findNextUnansweredProbeIndex({
      questions: plan.questions,
      questionStates: states,
      afterUnitId: 'u1',
      telemetry,
    })
    expect(nextIdx).toBe(1)
  })

  it('defaults to full mode only when all scheduled units are brand-new', () => {
    expect(resolveInitialReviewMode([makeBranchCard('u1', true), makeBranchCard('u2', true)])).toBe('full')
    expect(resolveInitialReviewMode([makeBranchCard('u1', true), makeBranchCard('u2', false)])).toBe('probe')
    expect(resolveInitialReviewMode([makeBranchCard('u1', true)], 'probe')).toBe('probe')
  })
})
