/**
 * Variable-ratio (4-6) charge bar state for the PWA vertical quiz flow.
 * Every resolved answer charges +1 (including wrong attempts, protecting flow),
 * tracking per-slot outcome ('ok' | 'bad') so visuals and audio distinguish quality.
 * Reaching target triggers a tremor-to-burst climax before rolling the next 4-6 target.
 */

export type PwaQuizChargeSlotOutcome = 'ok' | 'bad'

export interface PwaQuizChargeState {
  current: number
  target: number
  totalBursts: number
  combo: number
  slots: PwaQuizChargeSlotOutcome[]
}

export interface PwaQuizBurstEvent {
  key: number
  target: number
  count: number
  perfect: boolean
  slots: PwaQuizChargeSlotOutcome[]
}

const STORAGE_KEY = 'memory_anki.pwa_quiz_vr_charge.v1'

export function pickChargeTarget(random = Math.random): number {
  return 4 + Math.floor(Math.min(0.999, Math.max(0, random())) * 3)
}

export function createInitialChargeState(random = Math.random): PwaQuizChargeState {
  return {
    current: 0,
    target: pickChargeTarget(random),
    totalBursts: 0,
    combo: 0,
    slots: [],
  }
}

export function isChargeAnticipating(state: Pick<PwaQuizChargeState, 'current' | 'target'>): boolean {
  return state.target > 1 && state.current === state.target - 1
}

function normalizeSlots(
  raw: unknown,
  expectedLength: number,
): PwaQuizChargeSlotOutcome[] {
  const valid = Array.isArray(raw)
    ? raw.filter((v): v is PwaQuizChargeSlotOutcome => v === 'ok' || v === 'bad')
    : []
  if (valid.length === expectedLength) return valid
  if (valid.length > expectedLength) return valid.slice(0, expectedLength)
  return [...valid, ...Array.from({ length: expectedLength - valid.length }, () => 'ok' as const)]
}

export function readStoredChargeState(): PwaQuizChargeState {
  if (typeof window === 'undefined') return createInitialChargeState()
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return createInitialChargeState()
    const parsed = JSON.parse(raw) as Partial<PwaQuizChargeState>
    const target = typeof parsed.target === 'number' && parsed.target >= 4 && parsed.target <= 6
      ? Math.round(parsed.target)
      : pickChargeTarget()
    const current = typeof parsed.current === 'number' && parsed.current >= 0 && parsed.current < target
      ? Math.round(parsed.current)
      : 0
    const totalBursts = typeof parsed.totalBursts === 'number' && parsed.totalBursts >= 0
      ? Math.round(parsed.totalBursts)
      : 0
    const combo = typeof parsed.combo === 'number' && parsed.combo >= 0
      ? Math.round(parsed.combo)
      : 0
    const slots = normalizeSlots(parsed.slots, current)
    return { current, target, totalBursts, combo, slots }
  } catch {
    return createInitialChargeState()
  }
}

export function writeStoredChargeState(state: PwaQuizChargeState): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Private browsing or quota limits must never block answering.
  }
}

export function advanceChargeState(
  state: PwaQuizChargeState,
  correct: boolean,
  random = Math.random,
): { next: PwaQuizChargeState; burst: PwaQuizBurstEvent | null; stepOutcome: PwaQuizChargeSlotOutcome } {
  const outcome: PwaQuizChargeSlotOutcome = correct ? 'ok' : 'bad'
  const prevSlots = normalizeSlots(state.slots, state.current)
  const nextSlots = [...prevSlots, outcome]
  const nextCombo = correct ? state.combo + 1 : 0
  const incremented = state.current + 1

  if (incremented >= state.target) {
    const nextTotalBursts = state.totalBursts + 1
    const perfect = nextSlots.every((slot) => slot === 'ok')
    return {
      next: {
        current: 0,
        target: pickChargeTarget(random),
        totalBursts: nextTotalBursts,
        combo: nextCombo,
        slots: [],
      },
      burst: {
        key: Date.now(),
        target: state.target,
        count: nextTotalBursts,
        perfect,
        slots: nextSlots,
      },
      stepOutcome: outcome,
    }
  }

  return {
    next: {
      current: incremented,
      target: state.target,
      totalBursts: state.totalBursts,
      combo: nextCombo,
      slots: nextSlots,
    },
    burst: null,
    stepOutcome: outcome,
  }
}
