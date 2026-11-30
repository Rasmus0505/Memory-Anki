import { request } from '@/shared/api/http'

export interface CardUnit {
  unit_id: string
  palace_id: number
  palace_title: string
  subject_name: string
  anchor_uid: string
  node_uids: string[]
  title: string
  stage_index?: number
  interval_days?: number
  due_date?: string | null
  due?: boolean
  is_new?: boolean
}

export type UnitLadder = Pick<CardUnit, 'stage_index' | 'interval_days' | 'due_date' | 'due'>

export interface CardItem {
  unit_id: string
  occurrence: number
  kind: 'source' | 'step' | 'retry'
  status: 'unrated' | 'rated' | 'waiting' | 'due'
  rating: number | null
  available_at: string | null
}

export interface RatingPreview {
  rating: number
  label: string
  due_date: string
  days: number
  again_in_minutes: number | null
  again_kind: 'step' | 'retry' | null
}

export interface CardSession {
  round: { round_id: string; workspace: string }
  units: Record<string, CardUnit>
  queue: CardItem[]
  open_index: number
  previews: Record<string, RatingPreview[]>
  focus?: CardFocus | null
  /** 「提前复习」时加进来的张数 */
  added?: number
}

export interface CardRateResponse {
  outcome: { unit_id: string; rating: number; changed: boolean; due_date: string; again_in_minutes: number | null }
  queue: CardItem[]
  next_index: number | null
  previews: Record<string, RatingPreview[]>
  ladder?: Record<string, UnitLadder>
}

export interface CardFocus {
  palace_ids: number[]
  titles: string[]
  /** 这些宫殿里还没到期、不在本轮的卡 */
  outside_count: number
}

export interface CardFocusRequest {
  palaceIds?: number[]
  chapterId?: number | null
}

export function getCardSessionApi(focus: CardFocusRequest = {}, workspace = 'primary') {
  const params = new URLSearchParams({ workspace })
  if (focus.palaceIds?.length) params.set('palace_ids', focus.palaceIds.join(','))
  if (focus.chapterId) params.set('chapter_id', String(focus.chapterId))
  return request<CardSession>(`/card-flow/session?${params.toString()}`)
}

export function addCardsEarlyApi(roundId: string, palaceIds: number[], workspace = 'primary') {
  return request<CardSession>(`/card-flow/rounds/${encodeURIComponent(roundId)}/early`, {
    method: 'POST',
    body: JSON.stringify({ palace_ids: palaceIds, workspace }),
  })
}

export function rateCardApi(roundId: string, body: { unit_id: string; occurrence: number; rating: number; index: number }) {
  return request<CardRateResponse>(`/card-flow/rounds/${encodeURIComponent(roundId)}/rate`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export interface CardRoundSummary {
  round_id: string
  counts: {
    palaces: number
    units: number
    new: number
    review: number
    done: number
    remaining: number
    remaining_palaces: number
    remaining_units: number
    waiting: number
    passed: number
    forgot: number
    cleared_palaces: number
    /** 今天新宫冲刺自动加进来的张数 */
    sprint: number
  }
  next_waiting_at: string | null
  by_subject: Array<{ name: string; done: number; total: number }>
}

export interface CardOverview {
  round: CardRoundSummary
  today: { due_count: number; due_palace_count: number; overdue_count: number; new_unit_count: number; new_palace_count: number }
  yesterday: {
    date: string
    learned_units: number
    learned_palace_count: number
    weak_units: Array<{ unit_id: string; name: string; palace_name: string; again_ratio: number }>
  }
  milestones?: { groups?: Array<{ date: string; days_left: number; items: Array<{ id: string | number; title: string; category?: string | null }> }> } | null
}

export function getCardOverviewApi(workspace = 'primary') {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return request<CardOverview>(`/card-flow/overview?workspace=${encodeURIComponent(workspace)}&tz=${encodeURIComponent(tz)}`)
}
