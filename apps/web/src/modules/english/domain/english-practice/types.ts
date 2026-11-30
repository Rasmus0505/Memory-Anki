export type EnglishPassageKind = 'cloze' | 'reading'
export type EnglishGradingMode = 'immediate' | 'submit_all'
export type EnglishPassageStatus = 'unstarted' | 'in_progress' | 'needs_remediation' | 'mastered'
export type EnglishTextMarkScope = 'word' | 'phrase' | 'sentence'
export type EnglishAiPackMode = 'both' | 'explain_only' | 'drill_only'
export type EnglishDrillStage = 'R1' | 'R2' | 'R3' | 'R4' | 'R5'
export type EnglishErrorLayer = 'L1' | 'L2' | 'L3' | 'L4' | 'L5'

export type EnglishDrillType =
  | 'span_select'
  | 'matching'
  | 'categorization'
  | 'ordering'
  | 'statement_set'
  | 'cloze_choice'
  | 'single_choice'

export const WORD_MARK_REASONS = ['不认识', '熟词僻义', '搭配不懂', '不知指代谁'] as const
export const SENTENCE_MARK_REASONS = ['看不懂意思', '拆不开结构', '长难句绕晕', '逻辑没转过来'] as const
export const QUESTION_MARK_REASONS = [
  '定位找错',
  '同义替换没认出',
  '掉进选项坑',
  '观点张冠李戴',
  '纯粗心',
] as const

export const ERROR_LAYER_LABELS: Record<'L1' | 'L2' | 'L3' | 'L4', string> = {
  L1: '词汇与同义替换',
  L2: '长难句结构',
  L3: '语篇逻辑',
  L4: '选项与定位陷阱',
}

export interface EnglishPassageOption {
  id: string
  text: string
}

export interface EnglishPassageQuestion {
  id: string
  number: number
  prompt: string
  paragraphIndex: number
  options: EnglishPassageOption[]
  answer: string
  evidenceSentence?: string
  explanation?: string
}

export interface EnglishPracticePassage {
  id: string
  year: number
  kind: EnglishPassageKind
  slot: string
  title: string
  isDemo?: boolean
  sourceLabel?: string
  paragraphs: string[]
  questions: EnglishPassageQuestion[]
}

export interface EnglishMarkAiExplanation {
  markId?: string
  contextMeaning?: string
  structureSkeleton?: string
}

export interface EnglishTextMark {
  id: string
  scope: EnglishTextMarkScope
  text: string
  paragraphIndex: number
  sentenceIndex: number
  startTokenIndex: number
  endTokenIndex: number
  sentenceText: string
  reasons: string[]
  note?: string
  archivedFromPriorRun?: boolean
  aiExplanation?: EnglishMarkAiExplanation | null
}

export interface EnglishQuestionMark {
  reasons: string[]
  note?: string
  uncertain?: boolean
  aiEvidenceSentence?: string
  aiDistractorTrap?: string
  aiSummary?: string
}

export interface EnglishRemediationDrill {
  id: string
  stage: EnglishDrillStage
  type: EnglishDrillType
  targetLayers: EnglishErrorLayer[]
  title: string
  prompt: string
  passage?: string
  payload: Record<string, unknown>
  explanation?: string
}

export interface EnglishRemediationRound {
  id: string
  roundNumber: number
  createdAt: string
  drills: EnglishRemediationDrill[]
  results: Record<string, boolean>
  passed: boolean
  skipped: boolean
}

export interface EnglishAttemptHistoryItem {
  archivedAt: string
  answeredCount: number
  correctCount: number
  wrongCount: number
  markCount: number
  elapsedMs: number
  mastered: boolean
  markedTexts?: string[]
}

export interface EnglishPassageAttempt {
  passageId: string
  gradingMode: EnglishGradingMode
  graded: boolean
  answers: Record<string, string>
  elapsedMs: number
  textMarks: EnglishTextMark[]
  questionMarks: Record<string, EnglishQuestionMark>
  remediationRounds: EnglishRemediationRound[]
  mastered: boolean
  attemptHistory: EnglishAttemptHistoryItem[]
  updatedAt: string | null
}

export interface EnglishPassageSummary {
  id: string
  year: number
  kind: EnglishPassageKind
  slot: string
  title: string
  isDemo?: boolean
  sourceLabel?: string
  questionCount: number
  answeredCount: number
  correctCount: number
  wrongCount: number
  markCount: number
  elapsedMs: number
  graded: boolean
  mastered: boolean
  status: EnglishPassageStatus
  remediationCount: number
  latestRoundPassed: boolean
  historyCount: number
  updatedAt: string | null
}

export interface EnglishYearGroup {
  year: number
  passages: EnglishPassageSummary[]
}

export interface EnglishPracticeOverviewResponse {
  schema: string
  nextPassage: EnglishPassageSummary | null
  dueReviewCount: number
  totalReviewCount: number
  yearGroups: EnglishYearGroup[]
  errorLayerStats: Record<'L1' | 'L2' | 'L3' | 'L4', number>
  totalPassages: number
  masteredPassages: number
}

export interface EnglishPassageDetailResponse {
  passage: EnglishPracticePassage
  attempt: EnglishPassageAttempt
  summary: EnglishPassageSummary
}

export interface EnglishAiPackResponse {
  schema: string
  mode: EnglishAiPackMode
  roundNumber: number
  wrongCount: number
  markCount: number
  promptText: string
  evidence: Record<string, unknown>
}

export interface EnglishAiImportResponse extends EnglishPassageDetailResponse {
  imported: {
    attachedMarkExplanations: number
    attachedQuestionExplanations: number
    drillCount: number
    roundId: string | null
  }
}

export interface EnglishReviewPoolItem {
  id: string
  sourceKey: string
  passageId: string
  year: number
  passageTitle: string
  itemType: 'word' | 'sentence' | 'trap'
  text: string
  contextSentence: string
  reasons: string[]
  note?: string
  archivedFromPriorRun?: boolean
  aiExplanation?: EnglishMarkAiExplanation | null
  dueDate: string
  intervalDays: number
  reps: number
  lapses: number
  createdAt: string
  lastRatedAt?: string
}

export interface EnglishReviewPoolResponse {
  today: string
  dueCount: number
  totalCount: number
  items: EnglishReviewPoolItem[]
}

export function formatDurationCompact(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  if (min === 0) return `${sec} 秒`
  return `${min} 分 ${String(sec).padStart(2, '0')} 秒`
}
