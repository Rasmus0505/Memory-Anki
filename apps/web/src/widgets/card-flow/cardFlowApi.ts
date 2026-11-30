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
}

export interface CardRateResponse {
  outcome: { unit_id: string; rating: number; changed: boolean; due_date: string; again_in_minutes: number | null }
  queue: CardItem[]
  next_index: number | null
  previews: Record<string, RatingPreview[]>
  ladder?: Record<string, UnitLadder>
}

export function getCardSessionApi(workspace = 'primary') {
  return request<CardSession>(`/card-flow/session?workspace=${encodeURIComponent(workspace)}`)
}

export function rateCardApi(roundId: string, body: { unit_id: string; occurrence: number; rating: number; index: number }) {
  return request<CardRateResponse>(`/card-flow/rounds/${encodeURIComponent(roundId)}/rate`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}
