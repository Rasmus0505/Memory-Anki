import { retryWhileBusy } from '@/shared/api/busyRetry'
import { request } from '@/shared/api/http'
import { APP_EVENT_NAMES, emitAppEvent } from '@/shared/events/appEvents'
import { parseFreestyleOverview } from './freestyleOverviewParse'
import type {
  CreateFreestyleQuizAttemptPayload,
  FreestyleHistoryMode,
  FreestyleHistorySummary,
  FreestyleQueueBuildRequest,
  FreestyleQueueBuildResponse,
  FreestyleQuizAttemptRecord,
  FreestyleOverlayQuizDropPalacesRequest,
  FreestyleOverlayQuizEnsureRequest,
  FreestyleOverlayQuizProgressRequest,
  FreestyleOverlayQuizSkipPalacesRequest,
  FreestyleRoundActionRequest,
  FreestyleRoundActiveRequest,
  FreestyleRoundBatchRatingRequest,
  FreestyleRoundBatchRatingResponse,
  FreestyleRoundRatingRequest,
  ActiveFreestyleOverlayWrongQuestionsResponse,
  FreestyleRoundQuestionRatingsResponse,
  FreestyleRoundStatePayload,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'

export function buildFreestyleQueueApi(
  payload: Omit<FreestyleQueueBuildRequest, 'tz'>,
  options?: Pick<RequestInit, 'signal'>,
) {
  const body: FreestyleQueueBuildRequest = {
    ...payload,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
  return request<FreestyleQueueBuildResponse>('/freestyle/queue/build', {
    ...options,
    method: 'POST',
    body: JSON.stringify(body),
    // Queue construction is a read operation even though its API uses POST.
    persistence: false,
  })
}

export function getFreestyleOverviewApi(params: {
  date: string
  tz: string
  roundId?: string | null
}, options?: Pick<RequestInit, 'signal'>) {
  const searchParams = new URLSearchParams({ date: params.date, tz: params.tz })
  if (params.roundId) searchParams.set('round_id', params.roundId)
  return request<unknown>(`/freestyle/overview?${searchParams.toString()}`, options).then(
    parseFreestyleOverview,
  )
}

function historySearchParams(params?: {
  limit?: number
  palaceId?: number | null
  questionId?: number | null
  mode?: FreestyleHistoryMode | null
}) {
  const searchParams = new URLSearchParams()
  if (typeof params?.limit === 'number') searchParams.set('limit', String(params.limit))
  if (typeof params?.palaceId === 'number') searchParams.set('palace_id', String(params.palaceId))
  if (typeof params?.questionId === 'number') searchParams.set('question_id', String(params.questionId))
  if (params?.mode) searchParams.set('mode', params.mode)
  const suffix = searchParams.toString()
  return suffix ? `?${suffix}` : ''
}

export function createFreestyleQuestionAttemptApi(data: CreateFreestyleQuizAttemptPayload) {
  return request<{ item: FreestyleQuizAttemptRecord }>('/freestyle/question-attempts', {
    method: 'POST',
    body: JSON.stringify(data),
    persistence: {
      resourceKey: `freestyle:question-attempt:${data.question_id}:${Date.now()}`,
      description: '保存刷题流记录',
      replayMode: 'manual',
    },
  })
}

export function getFreestyleQuestionAttemptsApi(params?: {
  limit?: number
  palaceId?: number | null
  questionId?: number | null
  mode?: FreestyleHistoryMode | null
}) {
  return request<{ items: FreestyleQuizAttemptRecord[] }>(
    `/freestyle/question-attempts${historySearchParams(params)}`,
  )
}

export function getFreestyleHistorySummaryApi() {
  return request<FreestyleHistorySummary>('/freestyle/history-summary')
}

export function getFreestyleTomorrowDueApi(options?: Pick<RequestInit, 'signal'>) {
  return request<{ due_tomorrow_count: number }>('/freestyle/tomorrow-due', options)
}

export function getOrCreateFreestyleRoundApi(
  payload: FreestyleRoundActiveRequest,
  options?: Pick<RequestInit, 'signal'>,
) {
  return request<FreestyleRoundStatePayload>('/freestyle/rounds/active', {
    ...options,
    method: 'POST',
    body: JSON.stringify(payload),
    persistence: false,
  })
}

/** Read the workspace's current round. Does not create, replan, or append cards. */
export function getActiveFreestyleRoundApi(
  workspace: string,
  options?: Pick<RequestInit, 'signal'>,
) {
  const params = new URLSearchParams({ workspace })
  return request<FreestyleRoundStatePayload>(`/freestyle/rounds/active?${params.toString()}`, {
    ...options,
    persistence: false,
  })
}

export function getFreestyleRoundApi(roundId: string, options?: Pick<RequestInit, 'signal'>) {
  return request<FreestyleRoundStatePayload>(`/freestyle/rounds/${encodeURIComponent(roundId)}`, {
    ...options,
    persistence: false,
  })
}

/**
 * This round's weakest rating per question, for the 关联题目 rating badge.
 *
 * Read-only: opening a question window must not write the round. `persistence:
 * false` keeps it out of the offline replay queue for the same reason.
 */
export function getActiveFreestyleOverlayWrongQuestionsApi(
  workspace = 'primary',
  options?: Pick<RequestInit, 'signal'>,
) {
  const params = new URLSearchParams({ workspace })
  // 新核心：本轮做错的题来自刷题流进度（2026-11-30 起旧随心轮次不再更新）
  return request<ActiveFreestyleOverlayWrongQuestionsResponse>(
    `/quiz-flow/wrong-questions?${params.toString()}`,
    { ...options, persistence: false },
  )
}

export function getFreestyleRoundQuestionRatingsApi(
  roundId: string,
  options?: Pick<RequestInit, 'signal'>,
) {
  return request<FreestyleRoundQuestionRatingsResponse>(
    `/card-flow/rounds/${encodeURIComponent(roundId)}/question-ratings`,
    { ...options, persistence: false },
  )
}

export function applyFreestyleRoundActionApi(
  roundId: string,
  payload: FreestyleRoundActionRequest,
) {
  return request<FreestyleRoundStatePayload>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/actions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      persistence: {
        resourceKey: `freestyle-round-action:${payload.operation_id}`,
        description: '同步思维导图回合计划',
        replayMode: 'auto',
      },
    },
  )
}

export function startFreestyleRoundApi(payload: FreestyleRoundActiveRequest) {
  return request<FreestyleRoundStatePayload>('/freestyle/rounds/start', {
    method: 'POST',
    body: JSON.stringify(payload),
    persistence: {
      resourceKey: `freestyle-round-start:${payload.operation_id}`,
      description: '开始新的思维导图回合',
      replayMode: 'manual',
    },
  })
}

export function ensureFreestyleOverlayQuizApi(
  roundId: string,
  payload: FreestyleOverlayQuizEnsureRequest,
) {
  const body = JSON.stringify(payload)
  const url = `/freestyle/rounds/${encodeURIComponent(roundId)}/overlay-quiz/ensure`
  // Interactive open: a 503 means another write (usually the scoring glance)
  // still holds SQLite. Queueing it and throwing shows "数据正在写入中" while
  // the learner is waiting to do questions. Retry here, out of the mutation
  // queue, so a stale replay cannot rewrite the pack after they have moved on.
  return retryWhileBusy(
    (headers) => request<FreestyleRoundStatePayload>(url, {
      method: 'POST',
      body,
      headers,
      persistence: false,
    }),
    { delaysMs: [400, 900, 1_800, 3_000] },
  )
}

export function progressFreestyleOverlayQuizApi(
  roundId: string,
  payload: FreestyleOverlayQuizProgressRequest,
) {
  return request<FreestyleRoundStatePayload>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/overlay-quiz/progress`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      persistence: {
        resourceKey: `freestyle-overlay-quiz-progress:${payload.operation_id}`,
        description: '保存刷题流进度',
        replayMode: 'auto',
      },
    },
  )
}

export function setFreestyleOverlaySkippedPalacesApi(
  roundId: string,
  payload: FreestyleOverlayQuizSkipPalacesRequest,
) {
  return request<FreestyleRoundStatePayload>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/overlay-quiz/skip-palaces`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      persistence: {
        resourceKey: `freestyle-overlay-quiz-skip:${payload.operation_id}`,
        description: payload.skipped ? '从做题删除宫殿' : '恢复宫殿到做题',
        replayMode: 'auto',
      },
    },
  )
}

export function dropFreestyleOverlayQuizPalacesApi(
  roundId: string,
  payload: FreestyleOverlayQuizDropPalacesRequest,
) {
  return request<FreestyleRoundStatePayload>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/overlay-quiz/drop-palaces`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      persistence: {
        resourceKey: `freestyle-overlay-quiz-drop:${payload.operation_id}`,
        description: '清除宫殿做题进度',
        replayMode: 'auto',
      },
    },
  )
}

/**
 * Transport cap for one rating POST. The rating outbox (`model/ratingSaveStore`)
 * shows 未保存 earlier (`RATING_SAVE_TIMEOUT_MS`) but keeps listening, so a late
 * success still lands; this cap only ends a request that will never answer.
 */
export const FREESTYLE_RATING_TRANSPORT_TIMEOUT_MS = 45_000

export function rateFreestyleRoundUnitApi(
  roundId: string,
  payload: FreestyleRoundRatingRequest,
) {
  // Not queued or replayed across page loads: the rating outbox owns retries and
  // re-sends the same operation id, which the server de-duplicates.
  return request<{ item: unknown; round: FreestyleRoundStatePayload }>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/ratings`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'X-Memory-Anki-Mutation-ID': payload.operation_id },
      persistence: false,
      timeoutMs: FREESTYLE_RATING_TRANSPORT_TIMEOUT_MS,
    },
  ).then((response) => {
    emitAppEvent(APP_EVENT_NAMES.unitRated, { unitId: payload.unit_id, rating: payload.rating })
    return response
  })
}

export function rateFreestyleRoundUnitsBatchApi(
  roundId: string,
  payload: FreestyleRoundBatchRatingRequest,
) {
  const byCard = new Map(payload.items.map((item) => [item.card_id, item]))
  return retryWhileBusy(() =>
    request<FreestyleRoundBatchRatingResponse>(
      `/freestyle/rounds/${encodeURIComponent(roundId)}/ratings/batch`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        persistence: false,
        timeoutMs: 15_000,
      },
    ),
  ).then((response) => {
    for (const result of response.results ?? []) {
      if (result.status !== 'saved') continue
      const sent = byCard.get(result.card_id)
      if (sent) {
        emitAppEvent(APP_EVENT_NAMES.unitRated, { unitId: sent.unit_id, rating: sent.rating })
      }
    }
    return response
  })
}

/** A 未保存 rating shared through the server: the grade and the request that failed to save. */
export interface FreestyleRatingIntentItem {
  card_id: string
  operation_id: string
  rating: number
  failure: string
  payload: Record<string, unknown>
  updated_at: string | null
}

export interface FreestyleRatingIntentBody {
  operation_id: string
  rating: number
  failure: string
  payload: Record<string, unknown>
}

export function listFreestyleRatingIntentsApi(roundId: string) {
  return request<{ items: FreestyleRatingIntentItem[] }>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/rating-intents`,
    { persistence: false },
  )
}

export function putFreestyleRatingIntentApi(
  roundId: string,
  cardId: string,
  body: FreestyleRatingIntentBody,
) {
  return request<{ item: FreestyleRatingIntentItem }>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/rating-intents/${encodeURIComponent(cardId)}`,
    { method: 'PUT', body: JSON.stringify(body), persistence: false },
  )
}

/** Removes the intent only while it still belongs to this operation id. */
export function clearFreestyleRatingIntentApi(roundId: string, cardId: string, operationId: string) {
  return request<{ cleared: boolean }>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/rating-intents/${encodeURIComponent(cardId)}?operation_id=${encodeURIComponent(operationId)}`,
    { method: 'DELETE', persistence: false },
  )
}

export interface FreestyleRoundQuizHistoryWrongItem {
  question: PalaceQuizQuestion
  palace_id: number | null
  palace_title: string
  selected_answer_text: string
}

export interface FreestyleRoundQuizHistoryItem {
  round_id: string
  status: string
  settled_at: string
  palace_titles: string[]
  main_total: number
  main_answered: number
  wrong_items: FreestyleRoundQuizHistoryWrongItem[]
}

export function getFreestyleRoundQuizHistoryApi(limit = 30, workspace = 'primary') {
  const params = new URLSearchParams({
    limit: String(Math.max(1, Math.min(60, Math.round(limit)))),
    workspace,
  })
  return request<{ items: FreestyleRoundQuizHistoryItem[] }>(
    `/freestyle/rounds/history?${params.toString()}`,
  )
}

export interface FreestyleRemediationSessionResponse {
  round_id: string
  exists: boolean
  version: number
  payload: Record<string, unknown>
  updated_at: string | null
}

export function getFreestyleRemediationSessionApi(
  roundId: string,
  options?: Pick<RequestInit, 'signal'>,
) {
  return request<FreestyleRemediationSessionResponse>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/remediation`,
    {
      ...options,
      persistence: false,
    },
  )
}

export function saveFreestyleRemediationSessionApi(
  roundId: string,
  payload: Record<string, unknown>,
) {
  return request<FreestyleRemediationSessionResponse>(
    `/freestyle/rounds/${encodeURIComponent(roundId)}/remediation`,
    {
      method: 'PUT',
      body: JSON.stringify({ payload }),
      persistence: {
        resourceKey: `freestyle-remediation:${roundId}`,
        coalesceKey: `freestyle-remediation:${roundId}`,
        description: '同步 AI 攻坚进度',
        replayMode: 'auto',
      },
    },
  )
}

export interface FreestyleSprintPalaceEntry {
  palace_id: number
  title: string
  subject_id: number | null
  subject_name: string
  question_count: number
  attempted_count: number
  completed: boolean
}

export interface FreestyleSprintDayEntry {
  date: string
  is_today: boolean
  is_past: boolean
  total_palaces: number
  completed_palaces: number
  total_questions: number
  attempted_questions: number
  palaces: FreestyleSprintPalaceEntry[]
}

export interface FreestyleSprintDueReviewPalaceEntry {
  palace_id: number
  title: string
  subject_id: number | null
  subject_name: string
  due_unit_count: number
  question_count: number
}

export interface FreestyleSprintPlanResponse {
  target_date: string
  today: string
  days_remaining: number
  created_at: string | null
  total_palaces: number
  completed_palaces: number
  total_questions: number
  attempted_questions: number
  pace_status: 'ahead' | 'on_track' | 'behind'
  backlog_palace_ids: number[]
  today_palace_ids: number[]
  today_pending_palace_ids: number[]
  launch_palace_ids: number[]
  due_review_palaces: FreestyleSprintDueReviewPalaceEntry[]
  due_review_palace_ids: number[]
  combined_launch_palace_ids: number[]
  days: FreestyleSprintDayEntry[]
}

export function ensureFreestyleSprintPlanApi(
  params?: { date?: string; tz?: string; targetDate?: string },
  options?: Pick<RequestInit, 'signal'>,
) {
  const searchParams = new URLSearchParams()
  if (params?.date) searchParams.set('date', params.date)
  if (params?.tz) searchParams.set('tz', params.tz)
  if (params?.targetDate) searchParams.set('target_date', params.targetDate)
  const suffix = searchParams.toString()
  return request<FreestyleSprintPlanResponse>(
    `/freestyle/sprint-plan/ensure${suffix ? `?${suffix}` : ''}`,
    {
      ...options,
      method: 'POST',
      persistence: false,
    },
  )
}

export function rebalanceFreestyleSprintPlanApi(
  params?: { date?: string; tz?: string; targetDate?: string },
) {
  const searchParams = new URLSearchParams()
  if (params?.date) searchParams.set('date', params.date)
  if (params?.tz) searchParams.set('tz', params.tz)
  if (params?.targetDate) searchParams.set('target_date', params.targetDate)
  const suffix = searchParams.toString()
  return request<FreestyleSprintPlanResponse>(
    `/freestyle/sprint-plan/rebalance${suffix ? `?${suffix}` : ''}`,
    {
      method: 'POST',
      persistence: false,
    },
  )
}
