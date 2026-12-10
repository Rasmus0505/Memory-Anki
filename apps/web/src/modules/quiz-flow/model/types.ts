import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { EngineCoachNote, EngineFlowPayload, EngineGoal, EngineMoment } from '@/modules/learning-engine/public'
import type { QuizRuntimeState } from '@/modules/quiz/public'

/** 一轮刷题的进度（服务器唯一真相；本地只多一层"还没送达的事件"）。 */
export interface QuizFlowProgress {
  scope_signature: string
  quiz_scope: string
  seed: number
  question_ids: number[]
  current_index: number
  completed_ids: number[]
  states: Record<string, QuizRuntimeState>
  excluded_ids: number[]
  skipped_palace_ids: number[]
  parked: { question_ids: number[]; completed_ids: number[]; states: Record<string, QuizRuntimeState> }
}

export interface QuizFlowUnit {
  unit_id: string
  palace_id: number
  anchor_uid: string
  node_uids: string[]
  title: string
  question_ids: number[]
  answered: number
  wrong: number
  rating: 1 | 2 | 3 | null
  ready: boolean
  synced_rating: number | null
}

export interface QuizFlowPalace {
  palace_id: number
  title: string
  order: number
  question_ids: number[]
  answered: number
  wrong: number
  /** 前端按 unit_ids 从 map.units 挂回来的（服务器只发一份单元，见 hydrateQuizFlowSession）。 */
  units: QuizFlowUnit[]
  unit_ids?: string[]
  sprint: boolean
  skipped: boolean
}

export interface QuizFlowChapter {
  chapter_id: number | null
  name: string
  palaces: QuizFlowPalace[]
}

export interface QuizFlowSubject {
  subject_id: number | null
  name: string
  color: string
  chapters: QuizFlowChapter[]
}

export interface QuizPoolSettings {
  range_mode: string
  include_ai: boolean
  kinds: string[]
  quiz_scope: string
  type_order: string
  nesting: string
  seed: number
  /** 最近一次答对、且不到这么多天的题这一轮不再出（0 = 关） */
  skip_recent_days?: number
}

export interface QuizFlowSettings {
  auto_schedule: boolean
  strict: boolean
  wrong_first: boolean
  batch_unit_ids: string[]
  deferred_unit_ids: string[]
  manual_ratings: Record<string, number>
  stage: 'preview' | 'main' | 'remediation'
  /** 本轮里提前结算掉的范围（章节地图右键「结算」）；这些题不再出，地图上算做完。 */
  settled_scopes?: SettledScope[]
}

export interface SettlementUnitLine {
  unit_id: string
  title: string
  rating: number | null
}

/** 一次结算（整轮或某个范围）的成绩单：确认弹窗和结算页共用。 */
export interface SettlementSummary {
  title: string
  /** 「学科」「章节」「宫殿」「单元」「勾选范围」「本轮」 */
  scope_kind?: string
  /** 范围构成：「1 个学科 · 13 座宫殿」 */
  scope_detail?: string
  questions: number
  answered: number
  correct: number
  wrong: number
  /** 错题里补漏已经补完的 */
  wrong_cleared: number
  units: number
  /** 写进排期的单元 */
  rated: SettlementUnitLine[]
  /** 做了题但没写进排期的单元数 */
  unrated_touched: number
}

export interface SettledScope {
  id: string
  title: string
  keys: string[]
  settled_at: string
  summary: SettlementSummary
}

export interface QuizFlowSession {
  round: { round_id: string; workspace: string; created_at: string; study_day: string }
  last_seq: number
  progress: QuizFlowProgress
  question_palace_ids: Record<string, number>
  kind_counts: { objective: number; subjective: number }
  ai_question_count: number
  /** 近期答对过、这一轮没再出的题数 */
  skipped_recent_count?: number
  settings: { quiz: QuizPoolSettings; flow: QuizFlowSettings }
  map: {
    subjects: QuizFlowSubject[]
    units: QuizFlowUnit[]
    roots: Record<string, string>
    question_nodes: Record<string, string[]>
  }
  questions: PalaceQuizQuestion[]
  /** 服务器当前的学习日（凌晨 3 点换日）；和 round.study_day 不同 = 这一轮是前几天开的 */
  today?: string
  /** 新宫殿冲刺：按现在的速度能否在截止日前学完 */
  sprint?: QuizFlowSprintPace | null
  /** 学习引擎：模式、今日达标、每题小标签（引擎出错时为 null，不影响刷题） */
  engine?: EngineFlowPayload | null
}

export interface QuizFlowSprintPace {
  target_date: string
  days_left: number
  total_questions: number
  learned_questions: number
  remaining_questions: number
  need_per_day: number
  recent_per_day: number
  recent_window_days: number
  projected_finish: string | null
  on_track: boolean
  /** 过了截止日：新学已结束，只复习 */
  ended?: boolean
}

export type QuizFlowEventKind =
  | 'answered'
  | 'answer_undone'
  | 'moved'
  | 'excluded'
  | 'restored'
  | 'palaces_skipped'
  | 'palaces_unskipped'
  | 'cleared'

export interface QuizFlowEvent {
  event_id: string
  kind: QuizFlowEventKind
  question_id?: number
  index?: number
  state?: QuizRuntimeState
  palace_ids?: number[]
}

export interface QuizFlowUnitRatingChange {
  unit_id: string
  title: string
  rating: number
  changed: boolean
  due_date?: string
}

export interface QuizFlowEventsResponse {
  applied: string[]
  last_seq: number
  progress: QuizFlowProgress
  unit_ratings: QuizFlowUnitRatingChange[]
  /** 客户端事件号 → 答后瞬间（涟漪 / 当场诊断 / 解锁 / 里程碑） */
  moments?: Record<string, EngineMoment>
  /** 答题后的今日达标进度 */
  engine_goal?: EngineGoal | null
  /** 刷题中的教练提醒（一轮最多一次）。 */
  coach?: EngineCoachNote | null
}

export interface QuizFlowHistoryItem {
  round_id: string
  created_at: string
  settled_at: string | null
  total: number
  answered: number
  wrong_question_ids: number[]
}
