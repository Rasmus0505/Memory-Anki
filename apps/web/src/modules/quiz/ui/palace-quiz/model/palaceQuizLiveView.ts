import type { QuizRuntimeState } from '@/modules/quiz/domain/quiz-entity'
import type { PalaceQuizTabKey, PalaceQuizViewMode } from '@/modules/quiz/ui/palace-quiz/model/palaceQuizPage'

export interface PalaceQuizLiveView {
  palaceId: number | null
  tab: PalaceQuizTabKey
  viewMode: PalaceQuizViewMode
  questionId: number | null
  questionIndex: number
  questionState: { questionId: number; state: QuizRuntimeState } | null
}

const TABS: PalaceQuizTabKey[] = ['practice', 'manage']

export function decodePalaceQuizLiveView(raw: unknown): PalaceQuizLiveView | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const requestedTab = record.tab === 'generate' ? 'practice' : record.tab
  const tab = TABS.includes(requestedTab as PalaceQuizTabKey) ? requestedTab as PalaceQuizTabKey : 'practice'
  const viewMode: PalaceQuizViewMode = 'single'
  const questionRaw = record.questionState && typeof record.questionState === 'object'
    ? record.questionState as Record<string, unknown>
    : null
  return {
    palaceId: typeof record.palaceId === 'number' ? record.palaceId : null,
    tab,
    viewMode,
    questionId: typeof record.questionId === 'number' ? record.questionId : null,
    questionIndex: typeof record.questionIndex === 'number' && Number.isFinite(record.questionIndex)
      ? record.questionIndex
      : 0,
    questionState: questionRaw && typeof questionRaw.questionId === 'number'
      ? {
          questionId: questionRaw.questionId,
          state: (questionRaw.state && typeof questionRaw.state === 'object' ? questionRaw.state : {}) as QuizRuntimeState,
        }
      : null,
  }
}

export function palaceQuizSameInteraction(previous: PalaceQuizLiveView, next: PalaceQuizLiveView) {
  return previous.questionId === next.questionId && previous.tab === next.tab && previous.viewMode === next.viewMode
    && JSON.stringify(previous.questionState) === JSON.stringify(next.questionState)
}
