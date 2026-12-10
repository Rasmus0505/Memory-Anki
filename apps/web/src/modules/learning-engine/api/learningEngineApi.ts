import { request } from '@/shared/api/http'
import type {
  EditableEdgeKind,
  EngineHealth,
  EngineJob,
  EngineJobKind,
  EngineSettings,
  EngineTodayCard,
  EngineUsage,
  EngineWeekly,
  GrowthReport,
  PalaceGraph,
  PalaceStructure,
  PointEdge,
  ReplayReport,
  SciencePalaceStatus,
} from '../model/types'

export function getEngineSettingsApi() {
  return request<{ settings: EngineSettings; can_take_over: boolean; usage_today: EngineUsage }>('/learning-engine/settings')
}

export function putEngineSettingsApi(patch: Partial<EngineSettings>) {
  return request<{ settings: EngineSettings }>('/learning-engine/settings', { method: 'PUT', body: JSON.stringify(patch) })
}

export function getGrowthApi(days = 7) {
  return request<GrowthReport>(`/learning-engine/growth?days=${days}`)
}

export function getEngineTodayApi() {
  return request<EngineTodayCard>('/learning-engine/today')
}

export function getEngineWeeklyApi() {
  return request<EngineWeekly>('/learning-engine/weekly')
}

export function getEngineHealthApi() {
  return request<EngineHealth>('/learning-engine/health')
}

export function runReplayApi(refit: boolean) {
  return request<ReplayReport>('/learning-engine/replay', { method: 'POST', body: JSON.stringify({ refit }) })
}

export function getPalaceGraphApi(palaceId: number) {
  return request<PalaceGraph>(`/learning-engine/palaces/${palaceId}/graph`)
}

export function flagQuestionApi(questionId: number, reason: string) {
  return request<{ flagged: boolean }>(`/learning-engine/questions/${questionId}/flag`, { method: 'POST', body: JSON.stringify({ reason }) })
}

export function unflagQuestionApi(questionId: number) {
  return request<{ flagged: boolean }>(`/learning-engine/questions/${questionId}/flag`, { method: 'DELETE' })
}

export function markHonestApi(roundId: string, questionId: number, honest: 'guess' | 'unknown' | null) {
  return request<{ honest: string | null }>('/learning-engine/honest', {
    method: 'POST',
    body: JSON.stringify({ round_id: roundId, question_id: questionId, honest }),
  })
}

export function listEngineJobsApi() {
  return request<{ jobs: EngineJob[]; usage_today: EngineUsage }>('/learning-engine/jobs')
}

export function createEngineJobApi(kind: EngineJobKind, palaceId: number) {
  return request<EngineJob>('/learning-engine/jobs', { method: 'POST', body: JSON.stringify({ kind, palace_id: palaceId }) })
}

export function retryEngineJobApi(jobId: string) {
  return request<EngineJob>(`/learning-engine/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST' })
}

export function cancelEngineJobApi(jobId: string) {
  return request<EngineJob>(`/learning-engine/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' })
}

export function listPalaceStructureApi() {
  return request<{ items: PalaceStructure[] }>('/learning-engine/palaces')
}

export function getSciencePalaceApi() {
  return request<SciencePalaceStatus>('/learning-engine/science')
}

export function createSciencePalaceApi() {
  return request<SciencePalaceStatus>('/learning-engine/science', { method: 'POST' })
}

export function addPointEdgeApi(edge: { src: string; dst: string; kind: EditableEdgeKind; reason: string }) {
  return request<PointEdge>('/learning-engine/edges', { method: 'POST', body: JSON.stringify(edge) })
}

export function updatePointEdgeApi(edgeId: number, patch: { kind?: EditableEdgeKind; reason?: string }) {
  return request<PointEdge>(`/learning-engine/edges/${edgeId}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export function deletePointEdgeApi(edgeId: number) {
  return request<{ deleted: boolean }>(`/learning-engine/edges/${edgeId}`, { method: 'DELETE' })
}
