import type { QuizAiAskTarget } from './quizAiAskContext'
import type { QuizAiStage, QuizAiThreadDetail, QuizAiThreadSummary } from './quizAiAskApi'

export type SheetMode = 'closed' | 'peek' | 'open'
export type RunStage = QuizAiStage | 'preparing'

export interface RunState {
  messageId: number | null
  text: string
  thinking: string
  stage: RunStage
  /** Local clock (ms) the wait started — the timer the learner sees. */
  startedAt: number
  firstTokenAt: number | null
  stopping: boolean
  reconnecting: boolean
}

export interface ExtraPalaceRef {
  id: number
  title: string
}

export interface ExtraQuestionRef {
  id: number
  stem: string
}

export interface ReplyMeta {
  thinking?: string
  effort?: string
  reasoningTokens?: number
}

export interface QuizAiState {
  sheet: SheetMode
  view: 'chat' | 'history'
  /** Sheet height as a share of the viewport; remembered across sessions. */
  height: number
  target: QuizAiAskTarget | null
  /** Thread on screen: a server id, a `draft:` key while a new thread waits for its id, or null for a blank new chat. */
  displayKey: string | null
  /** Question the panel last loaded conversations for. */
  contextKey: string | null
  threads: Record<string, QuizAiThreadDetail>
  runs: Record<string, RunState>
  replyMeta: Record<number, ReplyMeta>
  errors: Record<string, string>
  unread: Record<string, true>
  questionThreads: QuizAiThreadSummary[]
  loadingThread: boolean
  includeQuestion: boolean
  extraPalaces: ExtraPalaceRef[]
  extraQuestions: ExtraQuestionRef[]
  customNote: string
  appendedIds: Record<number, true>
  hostSlot: number | null
}
