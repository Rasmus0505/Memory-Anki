import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FreestyleCard, FreestyleOverlayScopePalace, PalaceQuizQuestion } from '@/shared/api/contracts'
import { buildLiveTelemetry, quizMapPassedCount, resolveJumpQuestionIndex } from './unitStatusModel'
import { buildRoundEndImpact } from './roundEndImpact'
import { QuizPalaceLedgerRail } from './QuizPalaceLedgerRail'

const question = (id: number, palaceId: number) => ({ id, palace_id: palaceId } as PalaceQuizQuestion)
const card = {
  type: 'mindmap_branch', id: 'review-card', unit_id: 'review-unit', palace_id: 1,
  palace_title: '古代教育', anchor_uid: 'review-node', node_uids: ['review-node'],
  context_path: [{ uid: 'review-node', text: '教育制度' }],
} as FreestyleCard
const row = (id: number, title: string, subjectId: number, subject: string, chapter: string): FreestyleOverlayScopePalace => ({
  palace_id: id, title, subject_id: subjectId, subject_name: subject,
  chapter_id: id * 10, chapter_name: chapter,
  question_count: 1, objective: 1, subjective: 0, in_pool: true, reason: '',
})
function build(states = {}) {
  return buildLiveTelemetry({
    questions: [question(1, 1), question(2, 2), question(3, 1)], states, cards: [card],
    bindingData: {
      bindings: [{ question_id: 1, palace_id: 1, node_uid: 'review-node' }, { question_id: 3, palace_id: 1, node_uid: 'sprint-node' }],
      roots: { 1: 'root1', 2: 'root2' }, members: { 'review-unit': ['review-node'] },
    },
    scopePalaces: { scheduled_count: 2, in_pool_count: 2, question_count: 3, palaces: [
      row(1, '古代教育', 11, '中国教育史', '中国古代教育'),
      row(2, '唯物辩证法', 22, '政治', '马克思主义原理'),
    ] },
  })
}

describe('quiz map follows the playable pool', () => {
  it('includes sprint subjects without review cards and uncovered questions in a reviewed palace', () => {
    const telemetry = build()
    expect(telemetry.palaces.map((p) => p.palaceId)).toEqual([1, 2])
    expect(telemetry.palaces.find((p) => p.palaceId === 2)?.subjectName).toBe('政治')
    expect(telemetry.palaces.find((p) => p.palaceId === 1)?.chapterName).toBe('中国古代教育')
    for (const id of [1, 2, 3]) expect(telemetry.unitByQuestionId.has(id)).toBe(true)
    expect(telemetry.unitByQuestionId.get(1)?.cardId).toBe('review-card')
    expect(telemetry.unitByQuestionId.get(2)?.cardId).toBe('')
    expect(telemetry.unitByQuestionId.get(3)?.cardId).toBe('')
    expect(resolveJumpQuestionIndex(telemetry.unitByQuestionId.get(2)!, [question(1, 1), question(2, 2)], {})).toBe(1)
  })

  it('shows the same subjects in the real rail and navigates to the question-only group', () => {
    const telemetry = build()
    const onJumpToUnit = vi.fn()
    render(<QuizPalaceLedgerRail telemetry={telemetry} hasSyncRatings onOpenClearAi={vi.fn()} onJumpToUnit={onJumpToUnit} />)
    expect(screen.getByText('政治')).toBeTruthy()
    expect(screen.getByText('中国教育史')).toBeTruthy()
    expect(screen.getByText('马克思主义原理')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /唯物辩证法/ }))
    expect(onJumpToUnit).toHaveBeenCalledWith(telemetry.unitByQuestionId.get(2))
  })

  it('keeps new-palace completion honest even when review schedule tracking is enabled', () => {
    const telemetry = build({ 2: { resolved: true, correct: true } })
    const palace = telemetry.palaces.find((item) => item.palaceId === 2)!
    expect(quizMapPassedCount(palace, true)).toBe(1)
    expect(palace.syncedCount).toBe(0)
    expect(palace.scheduleCleared).toBe(false)
    expect(palace.units[0].needsSync).toBe(false)
  })

  it('opens the corresponding subject when the left-hand question changes', () => {
    const telemetry = build()
    const props = { telemetry, onOpenClearAi: vi.fn(), onJumpToUnit: vi.fn() }
    const { rerender } = render(<QuizPalaceLedgerRail {...props} activeUnitId="review-unit" />)
    fireEvent.click(screen.getByRole('button', { name: /^政治/ }))
    expect(screen.queryByText('马克思主义原理')).toBeNull()
    rerender(<QuizPalaceLedgerRail {...props} activeUnitId="quiz-palace:2" />)
    expect(screen.getByText('马克思主义原理')).toBeTruthy()
  })

  it('never turns display-only groups into schedule writes at settlement', () => {
    const telemetry = build({ 1: { resolved: true, correct: true }, 2: { resolved: true, correct: false }, 3: { resolved: true, correct: true } })
    expect(telemetry.unitByQuestionId.get(2)?.needsSync).toBe(false)
    for (const passWeakUnits of [false, true]) {
      expect(buildRoundEndImpact(telemetry, { passWeakUnits }).writes.map((w) => w.cardId)).toEqual(['review-card'])
    }
  })

  it('renders question-only palaces even while bindings are absent', () => {
    const telemetry = buildLiveTelemetry({ questions: [question(2, 2)], states: {}, cards: [], bindingData: null })
    expect(telemetry.palaces.map((p) => p.palaceId)).toEqual([2])
    expect(telemetry.unitByQuestionId.get(2)?.mainTotal).toBe(1)
  })

  it('keeps unbound questions navigable without inventing a review-unit score', () => {
    const telemetry = buildLiveTelemetry({ questions: [question(1, 1)], states: {}, cards: [card], bindingData: {
      bindings: [{ question_id: 1, palace_id: 99, node_uid: 'elsewhere' }], roots: { 1: 'root' }, members: {},
    } })
    expect(telemetry.unitByQuestionId.get(1)?.unitId).toBe('quiz-palace:1')
    expect(telemetry.unitByQuestionId.get(1)?.needsSync).toBe(false)
  })

  it('targets the latest retry card for settlement writes even when the source card precedes it', () => {
    const retryCard = {
      ...card,
      id: 'retry:round-1:review-unit:3',
      occurrence_kind: 'retry',
      retry_attempt: 3,
    } as FreestyleCard
    const telemetry = buildLiveTelemetry({
      questions: [question(1, 1)],
      states: { 1: { resolved: true, correct: false } },
      remediationItems: [{ id: 101, unitId: 'review-unit', palaceId: 1, roundNumber: 1 }],
      remediationStates: { 101: { resolved: true, correct: true } },
      cards: [card, retryCard],
      bindingData: {
        bindings: [{ question_id: 1, palace_id: 1, node_uid: 'review-node' }],
        roots: { 1: 'root1' },
        members: { 'review-unit': ['review-node'] },
      },
      roundEncounters: {
        'review-card': { selectedRating: 1, status: 'closed' },
        'retry:round-1:review-unit:3': { selectedRating: 1, status: 'closed' },
      },
    })
    const unit = telemetry.unitById.get('review-unit')!
    expect(unit.cardId).toBe('retry:round-1:review-unit:3')
    expect(unit.phase).toBe('final_passed')
    expect(unit.syncedRating).toBe(1)
    expect(unit.needsSync).toBe(true)
    expect(buildRoundEndImpact(telemetry, { passWeakUnits: false }).writes.map((w) => w.cardId)).toEqual([
      'retry:round-1:review-unit:3',
    ])
  })

  it('inherits prior synced weak rating onto a newly spawned unrated retry card without duplicating weak writes', () => {
    const retryCard = {
      ...card,
      id: 'retry:round-1:review-unit:1',
      occurrence_kind: 'retry',
      retry_attempt: 1,
    } as FreestyleCard
    const telemetry = buildLiveTelemetry({
      questions: [question(1, 1)],
      states: { 1: { resolved: true, correct: false } },
      cards: [card, retryCard],
      bindingData: {
        bindings: [{ question_id: 1, palace_id: 1, node_uid: 'review-node' }],
        roots: { 1: 'root1' },
        members: { 'review-unit': ['review-node'] },
      },
      roundEncounters: {
        'review-card': { selectedRating: 1, status: 'closed' },
      },
    })
    const unit = telemetry.unitById.get('review-unit')!
    expect(unit.cardId).toBe('retry:round-1:review-unit:1')
    expect(unit.syncState).toBe('synced')
    expect(unit.syncedRating).toBe(1)
    expect(unit.needsSync).toBe(false)
    expect(buildRoundEndImpact(telemetry, { passWeakUnits: false }).writes).toEqual([])
    expect(buildRoundEndImpact(telemetry, { passWeakUnits: true }).writes.map((w) => w.cardId)).toEqual([
      'retry:round-1:review-unit:1',
    ])
  })
})
