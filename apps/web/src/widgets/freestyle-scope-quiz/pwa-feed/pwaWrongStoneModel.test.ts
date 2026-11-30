import { describe, expect, it } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { RemediationRound } from '../remediation/useRemediationSession'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import { buildWrongStones, diffWrongStones } from './pwaWrongStoneModel'

function makeQuestion(id: number): PalaceQuizQuestion {
  return {
    id,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem: `Question ${id}`,
    options: [],
    answer_payload: { correct_option_ids: ['A'] },
    explanation: '',
    source_kind: 'manual',
    marked: false,
    sort_order: id,
    created_at: '2026-11-30T00:00:00Z',
    updated_at: '2026-11-30T00:00:00Z',
  } as unknown as PalaceQuizQuestion
}

function makeRemItem(id: number, derivedFromQuestionId: number, round: number): RemediationQuestionItem {
  return {
    ...makeQuestion(id),
    remediationMeta: {
      round,
      tier: `R${round}`,
      derivedFromQuestionId,
      targetNodeId: 'n1',
      unitId: `u-${derivedFromQuestionId}`,
      cardId: `c-${derivedFromQuestionId}`,
      palaceId: 1,
      trapNote: '',
      promptStrategy: 'adaptive_tiered',
      savedQuestionId: null,
    },
  }
}

describe('pwaWrongStoneModel', () => {
  it('spawns one stone per wrong main question and detects birth transition', () => {
    const questions = [makeQuestion(101), makeQuestion(102)]
    const initial = buildWrongStones({
      mainQuestions: questions,
      mainStates: { 101: { resolved: true, correct: true } },
      remediationRounds: [],
      activeRemediationItem: null,
    })
    expect(initial).toHaveLength(0)

    const afterMiss = buildWrongStones({
      mainQuestions: questions,
      mainStates: {
        101: { resolved: true, correct: true },
        102: { resolved: true, correct: false },
      },
      remediationRounds: [],
      activeRemediationItem: null,
    })
    expect(afterMiss).toHaveLength(1)
    expect(afterMiss[0]?.id).toBe(102)
    expect(afterMiss[0]?.tier).toBe(1)
    expect(afterMiss[0]?.shattered).toBe(false)

    const diff = diffWrongStones(initial, afterMiss)
    expect(diff.transitions).toEqual([
      { kind: 'birth', stoneId: 102, tier: 1, variant: afterMiss[0]!.variant },
    ])
    expect(diff.allCleared).toBe(false)
  })

  it('protrudes the active R-level target stone, hardens on R1 miss, and shatters on R2 pass', () => {
    const questions = [makeQuestion(201)]
    const mainStates: Record<number, QuizRuntimeState> = {
      201: { resolved: true, correct: false },
    }
    const r1Item = makeRemItem(-1, 201, 1)
    const r2Item = makeRemItem(-2, 201, 2)

    // Viewing R1 question: stone protrudes as target
    const inR1 = buildWrongStones({
      mainQuestions: questions,
      mainStates,
      remediationRounds: [{ roundNumber: 1, items: [r1Item], states: {}, createdAt: 1 }],
      activeRemediationItem: r1Item,
    })
    expect(inR1[0]?.isTarget).toBe(true)
    expect(inR1[0]?.tier).toBe(1)

    // Missing R1 question: stone hardens to tier 2
    const r1MissedRounds: RemediationRound[] = [
      { roundNumber: 1, items: [r1Item], states: { [-1]: { resolved: true, correct: false } }, createdAt: 1 },
    ]
    const afterR1Miss = buildWrongStones({
      mainQuestions: questions,
      mainStates,
      remediationRounds: r1MissedRounds,
      activeRemediationItem: r1Item,
    })
    expect(afterR1Miss[0]?.tier).toBe(2)
    expect(afterR1Miss[0]?.shattered).toBe(false)
    expect(diffWrongStones(inR1, afterR1Miss).transitions[0]?.kind).toBe('harden')

    // Passing R2 question: hardened stone shatters and triggers allCleared
    const r2PassedRounds: RemediationRound[] = [
      ...r1MissedRounds,
      { roundNumber: 2, items: [r2Item], states: { [-2]: { resolved: true, correct: true } }, createdAt: 2 },
    ]
    const afterR2Pass = buildWrongStones({
      mainQuestions: questions,
      mainStates,
      remediationRounds: r2PassedRounds,
      activeRemediationItem: r2Item,
    })
    expect(afterR2Pass[0]?.shattered).toBe(true)

    const shatterDiff = diffWrongStones(afterR1Miss, afterR2Pass)
    expect(shatterDiff.transitions).toEqual([
      { kind: 'shatter', stoneId: 201, tier: 2, variant: afterR1Miss[0]!.variant },
    ])
    expect(shatterDiff.allCleared).toBe(true)
  })
})
