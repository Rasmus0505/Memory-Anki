import { beforeEach, describe, expect, it } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  archiveSettledRound,
  countPendingArchiveWrongs,
  deleteQuizRoundArchive,
  listQuizRoundArchives,
  markArchiveQuestionResolved,
  markArchiveRoundAiRemediated,
  updateArchiveSnapshot,
} from './quizRoundArchiveStore'
import { EMPTY_ROUND_SUMMARY, type LiveQuizTelemetry } from './unitStatusModel'

function mkQuestion(id: number, stem: string): PalaceQuizQuestion {
  return {
    id,
    palace_id: 10,
    sort_order: id,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    question_type: 'multiple_choice',
    stem,
    options: [
      { id: 'A', text: '选项A' },
      { id: 'B', text: '选项B' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '解析',
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-11-29T00:00:00Z',
      generation_mode: 'manual',
    },
    created_at: null,
    updated_at: null,
  }
}

function mkTelemetry(overrides: Partial<LiveQuizTelemetry> = {}): LiveQuizTelemetry {
  return {
    units: [],
    palaces: [
      {
        palaceId: 10,
        title: '教育史',
        units: [],
        finalizedCount: 0,
        totalUnitCount: 1,
        rememberedCount: 0,
        remediatedCount: 0,
        weakCount: 1,
        noQuestionCount: 0,
        syncedPassedCount: 0,
        syncedCount: 0,
        unsyncedReadyCount: 0,
        cleared: false,
        scheduleCleared: false,
      },
    ],
    unitById: new Map(),
    unitByQuestionId: new Map(),
    weakUnits: [],
    weakQuestionIds: [],
    roundSummary: EMPTY_ROUND_SUMMARY,
    ...overrides,
  }
}

describe('quizRoundArchiveStore', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('preserves full ordered questions and isolated progress in each archive', () => {
    const questions = [mkQuestion(2, '第二题'), mkQuestion(1, '第一题')]
    const states = { 2: { resolved: true, correct: false, selectedOptionId: 'B' } }
    const record = archiveSettledRound({ roundId: 'snapshot', questions, questionStates: states,
      wrongQuestions: [questions[0]], telemetry: mkTelemetry(), aiRemediationRoundsDone: 0,
      currentIndex: 1, settledAt: 4000 })!
    questions[0].stem = '外部修改'
    states[2].correct = true
    expect(listQuizRoundArchives()[0].snapshot?.questions[0].stem).toBe('第二题')
    expect(listQuizRoundArchives()[0].snapshot?.questionStates[2].correct).toBe(false)
    expect(record.snapshot?.currentIndex).toBe(1)
    window.localStorage.setItem('untouched-live-progress', 'current')
    updateArchiveSnapshot(record.id, { ...record.snapshot!, currentIndex: 0 })
    expect(listQuizRoundArchives()[0].snapshot?.currentIndex).toBe(0)
    expect(window.localStorage.getItem('untouched-live-progress')).toBe('current')
  })

  it('archives incomplete, base_done_need_ai, cleared_all, and ai_remediated statuses accurately', () => {
    const q1 = mkQuestion(1, '错题1')
    const q2 = mkQuestion(2, '对题2')

    const incomplete = archiveSettledRound({
      roundId: 'r-inc',
      questions: [q1, q2],
      questionStates: { 1: { resolved: true, correct: false, selectedOptionId: 'B' } },
      wrongQuestions: [q1],
      telemetry: mkTelemetry(),
      aiRemediationRoundsDone: 0,
      settledAt: 1000,
    })
    expect(incomplete?.status).toBe('incomplete')

    const needAi = archiveSettledRound({
      roundId: 'r-need-ai',
      questions: [q1, q2],
      questionStates: {
        1: { resolved: true, correct: false, selectedOptionId: 'B' },
        2: { resolved: true, correct: true, selectedOptionId: 'A' },
      },
      wrongQuestions: [q1],
      telemetry: mkTelemetry(),
      aiRemediationRoundsDone: 0,
      settledAt: 2000,
    })
    expect(needAi?.status).toBe('base_done_need_ai')
    expect(needAi?.wrongItems[0]?.selectedAnswerText).toBe('B')
    expect(countPendingArchiveWrongs()).toBe(2)

    // Cross off via retry -> flips base_done_need_ai to cleared_all
    markArchiveQuestionResolved(needAi!.id, 1, 'retry')
    const afterRetry = listQuizRoundArchives().find((r) => r.id === needAi!.id)
    expect(afterRetry?.status).toBe('cleared_all')
    expect(countPendingArchiveWrongs()).toBe(1)

    // Another round resolved via AI remediation -> ai_remediated
    const rAi = archiveSettledRound({
      roundId: 'r-ai',
      questions: [q1],
      questionStates: { 1: { resolved: true, correct: false, selectedOptionId: 'B' } },
      wrongQuestions: [q1],
      telemetry: mkTelemetry(),
      aiRemediationRoundsDone: 0,
      settledAt: 3000,
    })
    markArchiveRoundAiRemediated(rAi!.id, [1])
    const afterAi = listQuizRoundArchives().find((r) => r.id === rAi!.id)
    expect(afterAi?.status).toBe('ai_remediated')
    expect(afterAi?.aiRemediationRoundsDone).toBe(1)

    deleteQuizRoundArchive(incomplete!.id)
    expect(countPendingArchiveWrongs()).toBe(0)
  })
})
