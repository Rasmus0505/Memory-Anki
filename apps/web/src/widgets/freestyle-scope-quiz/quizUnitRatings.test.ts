import { describe, expect, it } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'
import { summarizeQuizUnitRatings } from './quizUnitRatings'

const card = { id: 'card-a', type: 'mindmap_branch', unit_id: 'unit-a', palace_id: 1, node_uids: ['a'], context_path: [{ uid: 'a', text: '单元 A' }], anchor_uid: 'a' } as FreestyleCard
const questions = [1, 2, 3, 4].map((id) => ({ id, palace_id: 1 }) as PalaceQuizQuestion)
const bindings: QuizNodeBindingEdge[] = questions.map((question) => ({ question_id: question.id, palace_id: 1, node_uid: 'a' }))
const input = { cards: [card], questions, bindings, rootUids: { 1: 'root' } }

describe('quiz unit ratings', () => {
  it('excludes unanswered and unbound units', () => {
    expect(summarizeQuizUnitRatings({ ...input, states: {} })).toEqual([])
    expect(summarizeQuizUnitRatings({ ...input, bindings: [], states: { 1: { resolved: true, correct: true } } })).toEqual([])
  })
  it('recommends remembered only for a fully correct pool', () => {
    const states = Object.fromEntries(questions.map((question) => [question.id, { resolved: true, correct: true }]))
    expect(summarizeQuizUnitRatings({ ...input, states })[0]).toMatchObject({ answered: 4, total: 4, wrong: 0, rating: 3, selected: true })
  })
  it('leaves incomplete error-free units unchecked', () => {
    expect(summarizeQuizUnitRatings({ ...input, states: { 1: { resolved: true, correct: true }, 2: { resolved: true, correct: true } } })[0]).toMatchObject({ answered: 2, total: 4, selected: false })
  })
  it('switches a light mistake from hard to forgotten in strict mode', () => {
    const states = { 1: { resolved: true, correct: false }, 2: { resolved: true, correct: true }, 3: { resolved: true, correct: true } }
    expect(summarizeQuizUnitRatings({ ...input, states })[0]?.rating).toBe(2)
    expect(summarizeQuizUnitRatings({ ...input, states, strict: true })[0]?.rating).toBe(1)
  })
  it('forgets severe mistakes and small pools with a mistake', () => {
    const states = { 1: { resolved: true, correct: false }, 2: { resolved: true, correct: false } }
    expect(summarizeQuizUnitRatings({ ...input, states })[0]?.rating).toBe(1)
    expect(summarizeQuizUnitRatings({ ...input, questions: questions.slice(0, 2), states: { 1: { resolved: true, correct: false } } })[0]?.rating).toBe(1)
  })
  it('does not leak across palaces, duplicates or retry cards', () => {
    const states = { 1: { resolved: true, correct: false } }
    const other = { ...card, id: 'other', unit_id: 'unit-other', palace_id: 2 } as FreestyleCard
    expect(summarizeQuizUnitRatings({ ...input, cards: [card, card, other], bindings: [...bindings, bindings[0]], states })).toHaveLength(1)
  })
  it('assigns root-only bindings to all round units of that palace', () => {
    const other = { ...card, id: 'other', unit_id: 'unit-other', node_uids: ['b'] } as FreestyleCard
    expect(summarizeQuizUnitRatings({ ...input, cards: [card, other], bindings: [{ question_id: 1, palace_id: 1, node_uid: 'root' }], states: { 1: { resolved: true, correct: false } } })).toHaveLength(2)
  })
  it('prefers the latest retry card over an earlier source card for the same unit', () => {
    const retryCard = {
      ...card,
      id: 'retry:round-1:unit-a:2',
      occurrence_kind: 'retry',
      retry_attempt: 2,
    } as FreestyleCard
    const newerRetryCard = {
      ...card,
      id: 'retry:round-1:unit-a:3',
      occurrence_kind: 'retry',
      retry_attempt: 3,
    } as FreestyleCard
    const states = Object.fromEntries(questions.map((question) => [question.id, { resolved: true, correct: true }]))
    expect(summarizeQuizUnitRatings({ ...input, cards: [card, retryCard], states })[0]?.cardId).toBe(retryCard.id)
    expect(summarizeQuizUnitRatings({ ...input, cards: [retryCard, card], states })[0]?.cardId).toBe(retryCard.id)
    expect(summarizeQuizUnitRatings({ ...input, cards: [card, retryCard, newerRetryCard], states })[0]?.cardId).toBe(newerRetryCard.id)
  })
  it('does not treat subjective submissions without a verdict or skips as correct', () => {
    expect(summarizeQuizUnitRatings({ ...input, states: { 1: { resolved: true }, 2: { skipped: true } } })).toEqual([])
  })
})
