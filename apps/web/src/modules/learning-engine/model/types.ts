/** 学习引擎（doc/刷题流引擎设计白皮书.md）前后端契约。 */

export type EngineMode = 'shadow' | 'adaptive'

export interface EngineGoal {
  total: number
  done: number
  reached: boolean
  due_points: number | null
  new_quota: number | null
  answers: number
  correct: number
  /** 引擎预计今天应答对几题（逐题预测之和）——拿来和实际比，看“它懂不懂你” */
  expected: number
  ripple: number
  new: number
}

export interface EngineTag {
  tag: string
  label: string
  hint: string
  points: string[]
}

export interface EngineFlowPayload {
  mode: EngineMode
  goal: EngineGoal
  /** 题号 → 为什么出这道（只在接管模式下有） */
  tags: Record<string, EngineTag>
  covered: number
}

export interface EnginePointRef { point_id: string; name: string }

export interface EngineMoment {
  question_id: number
  rating: number
  evidence: string
  predicted: number
  correct: boolean | null
  ripple: (EnginePointRef & { weight: number; channel: 'cover' | 'prereq' })[]
  /** 记忆稳定性跨过 7 / 30 / 90 / 180 天 */
  milestones: (EnginePointRef & { from_days: number; to_days: number })[]
  unlocked: EnginePointRef[]
  depth_up: (EnginePointRef & { depth: number })[]
  cured: (EnginePointRef & { error_type: string })[]
  diagnosis: {
    error_type: string | null
    /** p = 这个点是病根的概率 */
    suspects: (EnginePointRef & { p: number })[]
  } | null
  retired: boolean
}

export interface GrowthDay {
  day: string
  answers: number
  correct: number
  expected: number
  ripple: number
  new: number
  points: number
  avg_seconds: number | null
  guess: number
}

export interface GrowthReport {
  days: GrowthDay[]
  totals: { answers: number; correct: number; expected: number; ripple: number; new: number; study_days: number }
  depth: { level: number; label: string; count: number }[]
  stable_points: number
  learned_points: number
  total_points: number
  cured: { name: string; error_type: string; label: string }[]
  watch: { name: string; error_type: string; label: string; weight: number }[]
  ripple_total: number
  coach?: EngineCoachNote[]
}

/** 教练的一句话：结论 + 依据（白皮书 4.3）。 */
export interface EngineCoachNote { kind: string; text: string; basis: string }

/** 「今日达标」卡。 */
export interface EngineTodayCard {
  day: string
  answers: number
  correct: number
  lines: { kind: 'memory' | 'depth' | 'cured' | 'new'; text: string }[]
  regions: { palace_id: number; title: string; points: number }[]
  coach: string
}

/** 首页周报提醒：本周 vs 上周。 */
export interface EngineWeekly {
  week: string
  answers: number
  last_answers: number
  accuracy: number | null
  last_accuracy: number | null
  milestones: number
  new_points: number
  cured: number
  avg_seconds: number | null
  last_avg_seconds: number | null
  notes: EngineCoachNote[]
}

export interface ReplayGate { value: unknown; need: unknown; ok: boolean }

export interface ReplayReport {
  ran_at: string
  attempts: number
  passed: boolean
  gates: Record<'log_loss' | 'calibration' | 'skip' | 'capture', ReplayGate>
  new: Record<string, number | null>
  old: Record<string, number | null>
  calibration: { from: number; to: number; n: number; predicted: number; actual: number }[]
  params: Record<string, number>
}

export interface EngineUsage { tokens: number; calls: number; spent_yuan: number | null; budget_yuan: number | null }

export interface EngineHealth {
  mode: EngineMode
  can_take_over: boolean
  graph: { points: number; edges: number; tree_edges: number; orphan_ratio: number; edges_per_point: number; fan_in_alerts: number; dropped: number }
  questions: { total: number; covered: number; flagged: number }
  calibration_recent: { day: string; expected: number; correct: number; answers: number }[]
  replay: ReplayReport | null
  usage_today: EngineUsage
  jobs: Record<string, number>
  answers: number
}

export interface EngineRoute { provider_id: string; key_id: string; model: string }

export interface EngineSettings {
  mode: EngineMode
  daily_budget_yuan: number | null
  price_per_mtok: number | null
  route_strong: EngineRoute | null
  route_cheap: EngineRoute | null
  coach_intervention: boolean
  science_cards: boolean
}

export type EngineJobKind = 'points' | 'edges' | 'tag' | 'generate' | 'check'

export interface EngineJob {
  job_id: string
  kind: EngineJobKind
  kind_label: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  tier: 'cheap' | 'strong'
  title: string
  scope: { palace_id?: number }
  result: Record<string, unknown>
  error: string | null
  created_at: string | null
  finished_at: string | null
}

export interface PalaceGraph {
  palace_id: number
  points: {
    id: string
    name: string
    kind: string
    node_uids: string[]
    recall: number | null
    depth: number
    stability_days: number | null
    suspicion: number
    genes: string[]
    status: PointStatus
  }[]
  edges: PointEdge[]
  external: { id: string; name: string; palace_id: number }[]
}

export interface PalaceStructure {
  palace_id: number
  title: string
  points: number
  ai_points: number
  edges: number
  questions: number
  ai_tagged: number
}

/** 「学习科学」宫殿：科普卡做成的题。 */
export interface SciencePalaceStatus { palace_id: number | null; questions: number; cards: number }

/** 地图颜色：灰雾 未学 / 初识 / 琥珀 黄金抢救期 / 红 已过期 / 常绿 稳固 / 鎏金 精通。 */
export type PointStatus = 'fog' | 'fresh' | 'amber' | 'red' | 'green' | 'gold'

export type EditableEdgeKind = 'prereq_hard' | 'prereq_soft' | 'confusable' | 'contrast' | 'causal'

export interface PointEdge { id: number; src: string; dst: string; kind: string; reason: string; source: string }
