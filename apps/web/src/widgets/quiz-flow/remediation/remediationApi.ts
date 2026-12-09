import type { AiRuntimeOptions } from '@/shared/api/contracts'
import { request } from '@/shared/api/http'
import type { RemediationCountLimit } from '@/widgets/quiz-wrong-export/remediationCountLimit'
import type { JobLike, RemediationDoc } from './remediationModel'

export interface RemediationJob extends JobLike {
  round_id: string
  title: string
  palace_id: number | null
  unit_ids: string[]
  count_limit?: RemediationCountLimit | null
  raw_text: string | null
  error: string | null
  attempts: number
  imported_count: number | null
  imported_note: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

export interface LegacyRemediationPayload {
  rounds?: { roundNumber?: number; items?: (Record<string, unknown> & { id: number; remediationMeta?: Record<string, unknown> })[]; states?: Record<string, unknown> }[]
}

const base = (roundId: string) => `/quiz-flow/rounds/${encodeURIComponent(roundId)}/remediation`

export function listRemediationJobsApi(roundId: string) {
  return request<{ items: RemediationJob[] }>(`${base(roundId)}/jobs`)
}

export function createRemediationJobsApi(
  roundId: string,
  jobs: {
    level: number
    title: string
    palace_id: number
    unit_ids: string[]
    source_question_ids: number[]
    prompt: string
    count_limit?: RemediationCountLimit | null
  }[],
  aiOptions: AiRuntimeOptions,
  effort?: string,
) {
  return request<{ items: RemediationJob[] }>(`${base(roundId)}/jobs`, {
    method: 'POST',
    body: JSON.stringify({ jobs, ai_options: aiOptions, effort }),
  })
}

export function remediationJobActionApi(jobId: string, action: 'retry' | 'cancel' | 'imported', body: Record<string, unknown> = {}) {
  return request<RemediationJob>(`/quiz-flow/remediation/jobs/${encodeURIComponent(jobId)}/${action}`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function getRemediationDocApi(roundId: string) {
  return request<{ version: number; doc: RemediationDoc | null; legacy: LegacyRemediationPayload | null }>(`${base(roundId)}/doc`)
}

export function putRemediationDocApi(roundId: string, baseVersion: number, doc: RemediationDoc) {
  return request<{ version: number }>(`${base(roundId)}/doc`, {
    method: 'PUT',
    body: JSON.stringify({ base_version: baseVersion, doc }),
  })
}
