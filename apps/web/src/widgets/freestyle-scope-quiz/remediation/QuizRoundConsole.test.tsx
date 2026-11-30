import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { QuizPalaceLedgerRail } from './QuizPalaceLedgerRail'
import { QuizRoundPassDialog } from './QuizRoundPassDialog'
import { buildRoundEndImpact } from './roundEndImpact'
import {
  buildLiveTelemetry,
  resolveJumpQuestionIndex,
} from './unitStatusModel'

function mkCard(unitId: string, palaceId: number, palaceTitle: string, title: string, nodeUids: string[]): FreestyleCard {
  return {
    type: 'mindmap_branch',
    id: `card-${unitId}`,
    unit_id: unitId,
    palace_id: palaceId,
    palace_title: palaceTitle,
    anchor_uid: nodeUids[0],
    node_uids: nodeUids,
    context_path: [{ uid: nodeUids[0], text: title }],
  } as unknown as FreestyleCard
}

function mkQuestion(id: number, palaceId: number, stem: string): PalaceQuizQuestion {
  return {
    id,
    palace_id: palaceId,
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
      generated_at: '2026-11-30T00:00:00Z',
      generation_mode: 'manual',
    },
    created_at: null,
    updated_at: null,
  }
}

describe('three-level quiz telemetry & jump model', () => {
  const cards = [
    mkCard('u-pass', 10, '苏联教育', '俄罗斯联邦的教育', ['n1']),
    mkCard('u-weak', 10, '苏联教育', '苏联教育思想', ['n2']),
    mkCard('u-noq', 10, '苏联教育', '无题知识点', ['n3']),
    mkCard('u-flip', 20, '美国教育', '国防教育法', ['n4']),
  ]
  const questions = [
    mkQuestion(1, 10, 'Q1'),
    mkQuestion(2, 10, 'Q2-a'),
    mkQuestion(3, 10, 'Q2-b'),
    mkQuestion(4, 20, 'Q4'),
  ]
  const bindingData = {
    bindings: [
      { question_id: 1, palace_id: 10, node_uid: 'n1' },
      { question_id: 2, palace_id: 10, node_uid: 'n2' },
      { question_id: 3, palace_id: 10, node_uid: 'n2' },
      { question_id: 4, palace_id: 20, node_uid: 'n4' },
    ],
    roots: { 10: 'r10', 20: 'r20' },
    members: {
      'u-pass': ['n1'],
      'u-weak': ['n2'],
      'u-noq': ['n3'],
      'u-flip': ['n4'],
    },
  }

  it('keeps no-question units, recognizes flip-rated units, and fixes palace cleared count', () => {
    const telemetry = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: false },
        3: { resolved: true, correct: true },
      },
      cards,
      bindingData,
      ratingSaveEntries: {
        'card-u-pass': {
          status: 'saved',
          rating: 3,
          ackedRating: 3,
          ackedOperationId: 'op-1',
          ackedSchedule: { intervalDays: 14, dueDate: '2026-12-14', scheduleChanged: true, intradayKind: null, retryAfterMinutes: null },
        },
        'card-u-weak': {
          status: 'saved',
          rating: 1,
          ackedRating: 1,
          ackedOperationId: 'op-2',
        },
      },
      roundEncounters: {
        'card-u-flip': { selectedRating: 3, status: 'closed' },
      },
    })

    expect(telemetry.units).toHaveLength(4)
    expect(telemetry.unitById.get('u-noq')?.phase).toBe('no_questions')
    expect(telemetry.unitById.get('u-flip')?.syncedSource).toBe('flip')
    expect(telemetry.unitById.get('u-flip')?.phase).toBe('final_passed')

    const soviet = telemetry.palaces.find((p) => p.palaceId === 10)!
    // 1 passed out of 3 (weak & no-question are NOT counted as cleared!)
    expect(soviet.finalizedCount).toBe(1)
    expect(soviet.syncedPassedCount).toBe(1)
    expect(soviet.totalUnitCount).toBe(3)
    expect(soviet.cleared).toBe(false)
    expect(soviet.scheduleCleared).toBe(false)

    const usa = telemetry.palaces.find((p) => p.palaceId === 20)!
    expect(usa.cleared).toBe(true)
    expect(usa.scheduleCleared).toBe(true)
    expect(telemetry.roundSummary.syncedPassedUnits).toBe(2)
    expect(telemetry.roundSummary.syncedWeakUnits).toBe(1)
    expect(telemetry.roundSummary.noQuestionUnits).toBe(1)
  })

  it('picks unanswered question first, then wrong question, then first question', () => {
    const unit = { questionIds: [2, 3] }
    expect(resolveJumpQuestionIndex(unit, questions, { 2: { resolved: true, correct: false } })).toBe(2)
    expect(
      resolveJumpQuestionIndex(unit, questions, {
        2: { resolved: true, correct: false },
        3: { resolved: true, correct: true },
      }),
    ).toBe(1)
    expect(
      resolveJumpQuestionIndex(unit, questions, {
        2: { resolved: true, correct: true },
        3: { resolved: true, correct: true },
      }),
    ).toBe(1)
  })
})

describe('QuizPalaceLedgerRail & QuizRoundPassDialog', () => {
  const cards = [
    mkCard('u-pass', 10, '苏联教育', '俄罗斯联邦的教育', ['n1']),
    mkCard('u-weak', 10, '苏联教育', '苏联教育思想', ['n2']),
    mkCard('u-noq', 10, '苏联教育', '无题知识点', ['n3']),
    mkCard('u-done', 20, '美国教育', '国防教育法', ['n4']),
  ]
  const questions = [
    mkQuestion(1, 10, 'Q1'),
    mkQuestion(2, 10, 'Q2'),
    mkQuestion(4, 20, 'Q4'),
  ]
  const bindingData = {
    bindings: [
      { question_id: 1, palace_id: 10, node_uid: 'n1' },
      { question_id: 2, palace_id: 10, node_uid: 'n2' },
      { question_id: 4, palace_id: 20, node_uid: 'n4' },
    ],
    roots: { 10: 'r10', 20: 'r20' },
    members: { 'u-pass': ['n1'], 'u-weak': ['n2'], 'u-noq': ['n3'], 'u-done': ['n4'] },
  }

  it('pins active palaces on top, auto-collapses fully cleared palaces, and supports click-to-jump and no-question actions', () => {
    const telemetry = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: false },
        4: { resolved: true, correct: true },
      },
      cards,
      bindingData,
      ratingSaveEntries: {
        'card-u-pass': {
          status: 'saved',
          rating: 3,
          ackedRating: 3,
          ackedOperationId: 'op-1',
          ackedSchedule: { intervalDays: 14, dueDate: '2026-12-14', scheduleChanged: true, intradayKind: null, retryAfterMinutes: null },
        },
        'card-u-weak': { status: 'saved', rating: 1, ackedRating: 1, ackedOperationId: 'op-2' },
        'card-u-done': { status: 'saved', rating: 3, ackedRating: 3, ackedOperationId: 'op-4' },
      },
    })

    const onJump = vi.fn()
    const onPass = vi.fn()
    const onSkipNoQ = vi.fn()
    const onOpenEndRound = vi.fn()

    render(
      <QuizPalaceLedgerRail
        telemetry={telemetry}
        activeTrack="remediation"
        mainAnswered={3}
        hasSyncRatings
        autoSync
        onAutoSyncChange={vi.fn()}
        onOpenEndRound={onOpenEndRound}
        onOpenClearAi={vi.fn()}
        onJumpToUnit={onJump}
        onPassUnit={onPass}
        onSkipNoQuestionUnit={onSkipNoQ}
      />,
    )

    // Active palace visible & expanded; cleared palace collapsed under 「已全部通关」
    expect(screen.getByText('苏联教育')).toBeTruthy()
    expect(screen.getByText('记得 · 14天后')).toBeTruthy()
    expect(screen.getByText('忘记 · 已入排期')).toBeTruthy()
    expect(screen.getByText('无题')).toBeTruthy()
    expect(screen.queryByText('美国教育')).toBeNull()
    expect(screen.getByText('已全部通关')).toBeTruthy()

    // Expand cleared palaces group
    fireEvent.click(screen.getByRole('button', { name: /已全部通关/ }))
    expect(screen.getByText('美国教育')).toBeTruthy()

    // Click unit row -> jumps to question
    fireEvent.click(screen.getByRole('button', { name: /苏联教育思想/ }))
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u-weak' }))

    // No-question unit quick actions
    fireEvent.click(screen.getByRole('button', { name: '跳过本轮' }))
    expect(onSkipNoQ).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u-noq' }))

    // Always-visible end-round button in remediation track
    fireEvent.click(screen.getByRole('button', { name: '结束本轮' }))
    expect(onOpenEndRound).toHaveBeenCalledTimes(1)
  })

  it('shows impact list in QuizRoundPassDialog and supports both write-and-next and end-without-write', async () => {
    const telemetry = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: false },
      },
      cards,
      bindingData,
      ratingSaveEntries: {
        'card-u-done': { status: 'saved', rating: 3, ackedRating: 3, ackedOperationId: 'op-4' },
      },
    })

    const impactDefault = buildRoundEndImpact(telemetry, { passWeakUnits: false })
    expect(impactDefault.writes.map((w) => [w.unit.unitId, w.rating])).toEqual([
      ['u-pass', 3],
      ['u-weak', 1],
    ])
    const impactOverride = buildRoundEndImpact(telemetry, { passWeakUnits: true })
    expect(impactOverride.writes.find((w) => w.unit.unitId === 'u-weak')?.rating).toBe(3)

    const onSyncRatings = vi.fn(async () => undefined)
    const onSettle = vi.fn()
    const onOpenChange = vi.fn()

    const { rerender } = render(
      <QuizRoundPassDialog
        open
        onOpenChange={onOpenChange}
        telemetry={telemetry}
        onSyncRatings={onSyncRatings}
        onSettleAndStartNextRound={onSettle}
      />,
    )

    // Option 1: end without modifying schedule
    fireEvent.click(screen.getByRole('button', { name: '不改排期，直接结束' }))
    await waitFor(() => expect(onSettle).toHaveBeenCalledTimes(1))
    expect(onSyncRatings).not.toHaveBeenCalled()

    // Option 2: switch weak units to 记得 and write all tested units
    rerender(
      <QuizRoundPassDialog
        open
        onOpenChange={onOpenChange}
        telemetry={telemetry}
        onSyncRatings={onSyncRatings}
        onSettleAndStartNextRound={onSettle}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /薄弱改评「记得」过关/ }))
    fireEvent.click(screen.getByRole('button', { name: /写入「记得」\(2\) 并开下一轮/ }))
    await waitFor(() => expect(onSyncRatings).toHaveBeenCalledWith([
      { cardId: 'card-u-pass', rating: 3 },
      { cardId: 'card-u-weak', rating: 3 },
    ]))
    expect(onSettle).toHaveBeenCalledTimes(2)
  })
})
