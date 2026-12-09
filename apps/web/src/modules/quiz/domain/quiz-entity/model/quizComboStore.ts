export interface QuizComboSnapshot {
  /** The scope this streak belongs to (one palace bank, one round overlay). */
  key: string | null
  combo: number
  /** Bumps on every answer so the chip can replay its digit roll. */
  nonce: number
}

let snapshot: QuizComboSnapshot = { key: null, combo: 0, nonce: 0 }

/** A correct answer extends the streak; a wrong one ends it quietly. */
export function recordQuizAnswer(key: string | null, correct: boolean): QuizComboSnapshot {
  const base = snapshot.key === key ? snapshot.combo : 0
  snapshot = { key, combo: correct ? base + 1 : 0, nonce: snapshot.nonce + 1 }
  return snapshot
}