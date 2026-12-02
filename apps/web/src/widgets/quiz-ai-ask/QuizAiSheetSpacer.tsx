import { useQuizAiStore } from './quizAiAskStore'

/**
 * Put at the bottom of a full-height quiz layout: it keeps the folded 「AI 问」
 * bar's height free, so the bar never covers 下一题 / the answer buttons.
 * Height comes from the sheet (--qf-ai-sheet-h).
 */
export function QuizAiSheetSpacer() {
  const visible = useQuizAiStore((s) => s.sheet !== 'closed' && s.hostSlot != null)
  if (!visible) return null
  return <div aria-hidden className="shrink-0" style={{ height: 'var(--qf-ai-sheet-h, 0px)' }} />
}
