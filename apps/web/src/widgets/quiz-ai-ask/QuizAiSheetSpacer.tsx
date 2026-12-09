import { useQuizAiStore } from './quizAiAskStore'

export function QuizAiSheetSpacer() {
  const visible = useQuizAiStore((s) => s.sheet !== 'closed' && s.hostSlot != null)
  if (!visible) return null
  return <div aria-hidden className="shrink-0" style={{ height: 'var(--qf-ai-sheet-h, 0px)' }} />
}
