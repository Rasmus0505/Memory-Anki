import { request } from '@/shared/api/http'
import { invalidateSharedRequest } from '@/shared/api/inFlightRequest'
import {
  ensureStudyTextLibrary,
  forgetPalaceQuestion,
  isStudyTextLibraryPending,
  peekPalaceBindings,
  peekPalaceQuestions,
  rememberPalaceBindings,
  rememberPalaceQuestion,
} from '@/shared/study-text/studyTextLibrary'
import type {
  PalaceQuizOcrSource,
  PalaceQuizOcrSourceDraft,
  PalaceQuizQuestion,
  PalaceQuizQuestionDraft,
  PalaceShortAnswerFeedback,
  QuizNodeBindingEdge,
} from '@/shared/api/contracts'

export function getPalaceQuizQuestionsApi(palaceId: number) {
  const cached = peekPalaceQuestions(palaceId)
  if (cached) return Promise.resolve({ items: cached })
  const load = () =>
    request<{ items: PalaceQuizQuestion[] }>(`/palaces/${palaceId}/aggregated-quiz-questions`)
  if (isStudyTextLibraryPending()) {
    return ensureStudyTextLibrary()
      .then(() => {
        const items = peekPalaceQuestions(palaceId)
        return items == null ? load() : { items }
      })
      .catch(() => load())
  }
  return load()
}

export function getPalaceQuizOcrSourcesApi(palaceId: number) {
  return request<{ items: PalaceQuizOcrSource[] }>(`/palaces/${palaceId}/quiz-ocr-sources`)
}

export function createPalaceQuizQuestionApi(
  palaceId: number,
  data: PalaceQuizQuestionDraft,
) {
  return request<{ item: PalaceQuizQuestion }>(`/palaces/${palaceId}/quiz-questions`, {
    method: 'POST',
    body: JSON.stringify(data),
    persistence: {
      resourceKey: `palace:${palaceId}:quiz-question:create`,
      description: '新增宫殿题目',
      replayMode: 'manual',
    },
  }).then((saved) => {
    if (saved.item) rememberPalaceQuestion(saved.item)
    return saved
  })
}

export function batchCreatePalaceQuizQuestionsApi(
  palaceId: number,
  questions: PalaceQuizQuestionDraft[],
  ocrSources?: PalaceQuizOcrSourceDraft[],
) {
  return request<{ items: PalaceQuizQuestion[] }>(`/palaces/${palaceId}/quiz-questions/batch`, {
    method: 'POST',
    body: JSON.stringify({ questions, ocr_sources: ocrSources || [] }),
    persistence: {
      resourceKey: `palace:${palaceId}:quiz-question:batch-create`,
      description: '批量保存宫殿题目',
      replayMode: 'manual',
    },
  })
}

export function batchCreateChapterQuizQuestionsApi(
  chapterId: number,
  questions: PalaceQuizQuestionDraft[],
  saveMode: 'append' | 'overwrite' = 'append',
  options?: { palaceId?: number | null; ocrSources?: PalaceQuizOcrSourceDraft[] },
) {
  return request<{ items: PalaceQuizQuestion[] }>(`/chapters/${chapterId}/quiz-questions/batch`, {
    method: 'POST',
    body: JSON.stringify({
      questions,
      save_mode: saveMode,
      palace_id: options?.palaceId ?? null,
      ocr_sources: options?.ocrSources || [],
    }),
    persistence: {
      resourceKey: `chapter:${chapterId}:quiz-question:batch-create:${saveMode}`,
      description: '批量保存章节题目',
      replayMode: 'manual',
    },
  })
}

export function updatePalaceQuizQuestionApi(
  questionId: number,
  data: PalaceQuizQuestionDraft,
) {
  return request<{ item: PalaceQuizQuestion }>(`/palace-quiz-questions/${questionId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}`,
      coalesceKey: `palace-quiz-question:${questionId}`,
      description: '保存宫殿题目',
      replayMode: 'auto',
    },
  }).then((saved) => {
    if (saved.item) rememberPalaceQuestion(saved.item)
    return saved
  })
}

export function deletePalaceQuizQuestionApi(questionId: number) {
  return request<{ ok: boolean }>(`/palace-quiz-questions/${questionId}`, {
    method: 'DELETE',
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}:delete`,
      description: '删除宫殿题目',
      replayMode: 'manual',
    },
  }).then((saved) => {
    forgetPalaceQuestion(questionId)
    return saved
  })
}

export function batchDeletePalaceQuizQuestionsApi(questionIds: number[]) {
  return request<{ ok: boolean; deleted_count: number }>(`/palace-quiz-questions/batch-delete`, {
    method: 'POST',
    body: JSON.stringify({ question_ids: questionIds }),
    persistence: {
      resourceKey: `palace-quiz-question:batch-delete:${questionIds.join(',')}`,
      description: '批量删除宫殿题目',
      replayMode: 'manual',
    },
  })
}

export function getQuizTrashApi(limit = 50, offset = 0) {
  return request<{
    items: import('@/shared/api/contracts').QuizTrashItem[]
    total: number
    limit: number
    offset: number
  }>(`/palace-quiz-questions/trash?limit=${limit}&offset=${offset}`)
}

export function restorePalaceQuizQuestionApi(questionId: number) {
  return request<{ item: PalaceQuizQuestion }>(`/palace-quiz-questions/${questionId}/restore`, {
    method: 'POST',
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}:restore`,
      description: '从回收站恢复题目',
      replayMode: 'manual',
    },
  })
}

export function permanentDeletePalaceQuizQuestionApi(questionId: number) {
  return request<{ ok: boolean }>(`/palace-quiz-questions/${questionId}/permanent`, {
    method: 'DELETE',
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}:permanent-delete`,
      description: '永久删除题目',
      replayMode: 'manual',
    },
  })
}

export function purgeQuizTrashApi() {
  return request<{ ok: boolean; purged_count: number }>(`/palace-quiz-questions/trash/purge`, {
    method: 'POST',
    persistence: {
      resourceKey: `palace-quiz-question:trash-purge`,
      description: '清空题目回收站',
      replayMode: 'manual',
    },
  })
}

export interface QuizPracticeProgressWire {
  items: Array<{
    question_id: number
    palace_id: number | null
    state: Record<string, unknown>
    updated_at: string
  }>
  clears: {
    all: string | null
    palaces: Record<string, string>
    questions: Record<string, string>
  }
}

export function getQuizPracticeProgressApi() {
  return request<QuizPracticeProgressWire>('/quiz/practice-progress')
}

export function saveQuizPracticeProgressApi(items: QuizPracticeProgressWire['items']) {
  return request<QuizPracticeProgressWire>('/quiz/practice-progress', {
    method: 'PUT',
    body: JSON.stringify({ items }),
    persistence: {
      resourceKey: 'quiz-practice-progress',
      description: '保存做题进度',
      replayMode: 'auto',
    },
  })
}

export function clearQuizPracticeProgressApi(payload: {
  all?: boolean
  palace_ids?: number[]
  question_ids?: number[]
  cleared_at?: string
}) {
  return request<QuizPracticeProgressWire>('/quiz/practice-progress/clear', {
    method: 'POST',
    body: JSON.stringify(payload),
    persistence: {
      resourceKey: `quiz-practice-progress:clear:${payload.cleared_at || 'now'}`,
      description: '清除做题进度',
      replayMode: 'auto',
    },
  })
}

export function resetPalaceQuizQuestionAttemptsApi(questionIds: number[]) {
  return request<{ ok: boolean; reset_count: number }>(`/palace-quiz-questions/reset-attempts`, {
    method: 'POST',
    body: JSON.stringify({ question_ids: questionIds }),
    persistence: {
      resourceKey: `palace-quiz-question:reset-attempts:${questionIds.join(',')}`,
      description: '清空做题进度',
      replayMode: 'manual',
    },
  })
}

export function setPalaceQuizQuestionMarkedApi(questionId: number, marked: boolean) {
  return request<{ item: PalaceQuizQuestion }>(`/palace-quiz-questions/${questionId}/mark`, {
    method: 'POST',
    body: JSON.stringify({ marked }),
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}:mark`,
      coalesceKey: `palace-quiz-question:${questionId}:mark`,
      description: marked ? '标记题目' : '取消标记题目',
      // A storage-busy 503 used to sit in the manual queue, so the click looked
      // like a no-op. Auto-replay keeps the latest toggle and retries it.
      replayMode: 'auto',
    },
  }).then((saved) => {
    // Reopened banks may read the prepared library rather than the server.
    // Keep every cached copy in sync with the committed mark.
    if (saved.item) rememberPalaceQuestion(saved.item)
    return saved
  })
}

export function recordPalaceQuizChoiceAttemptApi(
  questionId: number,
  selectedOptionId: string | string[],
  options?: { durationMs?: number | null },
) {
  const selectedIds = Array.isArray(selectedOptionId) ? selectedOptionId : [selectedOptionId]
  const resourceKeyPart = selectedIds.join('')
  return request<{
    question: PalaceQuizQuestion
    selected_option_id: string
    selected_option_ids?: string[]
    is_correct: boolean
  }>(`/palace-quiz-questions/${questionId}/choice-attempts`, {
    method: 'POST',
    body: JSON.stringify({
      ...(Array.isArray(selectedOptionId)
        ? { selected_option_ids: selectedIds }
        : { selected_option_id: selectedOptionId }),
      ...(typeof options?.durationMs === 'number'
        ? { duration_ms: Math.max(0, Math.round(options.durationMs)) }
        : {}),
    }),
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}:attempt:${resourceKeyPart}`,
      description: '累计选择题作答统计',
      replayMode: 'manual',
    },
  }).then((response) => {
    if (response.question) rememberPalaceQuestion(response.question)
    return response
  })
}

export function recordPalaceQuizObjectiveAttemptApi(
  questionId: number,
  options: {
    isCorrect: boolean
    durationMs?: number | null
    answerPayload?: Record<string, unknown>
    scene?: string
  },
) {
  return request<{
    item: Record<string, unknown>
    question?: PalaceQuizQuestion
  }>('/palace-quiz-attempt-events', {
    method: 'POST',
    body: JSON.stringify({
      question_id: questionId,
      is_correct: options.isCorrect,
      scene: options.scene ?? 'palace_quiz',
      update_question_stats: true,
      ...(options.answerPayload ? { answer_payload: options.answerPayload } : {}),
      ...(typeof options.durationMs === 'number'
        ? { duration_ms: Math.max(0, Math.round(options.durationMs)) }
        : {}),
    }),
    persistence: {
      resourceKey: `palace-quiz-question:${questionId}:objective-attempt`,
      description: '累计客观题作答统计',
      replayMode: 'manual',
    },
  }).then((response) => {
    if (response.question) rememberPalaceQuestion(response.question)
    return response
  })
}

export function requestPalaceShortAnswerFeedbackApi(
  questionId: number,
  userAnswer: string,
  aiOptions?: import('@/shared/api/contracts').AiRuntimeOptions,
) {
  return request<PalaceShortAnswerFeedback>(
    `/palace-quiz-questions/${questionId}/short-answer-feedback`,
    {
      method: 'POST',
      body: JSON.stringify({ user_answer: userAnswer, ai_options: aiOptions }),
      persistence: {
        resourceKey: `palace-quiz-question:${questionId}:short-feedback`,
        description: '生成简答题 AI 点评',
        replayMode: 'manual',
      },
    },
  )
}

export function listPalaceQuizNodeBindingsApi(palaceId: number) {
  const cached = peekPalaceBindings(palaceId)
  if (cached) return Promise.resolve({ items: cached, item_count: cached.length })
  const load = () =>
    request<{ items: QuizNodeBindingEdge[]; item_count: number }>(
      `/palaces/${palaceId}/quiz-node-bindings`,
    )
  if (isStudyTextLibraryPending()) {
    return ensureStudyTextLibrary()
      .then(() => {
        const items = peekPalaceBindings(palaceId)
        return items == null ? load() : { items, item_count: items.length }
      })
      .catch(() => load())
  }
  return load()
}

/** Shared-cache key for `listPalaceQuizNodeBindingsApi`. Keep the two in sync. */
export function palaceQuizNodeBindingsCacheKey(palaceId: number) {
  return `palace:${palaceId}:quiz-node-bindings`
}

/** Per-复习单元 node coverage and 已学 state, read-only. Feeds the mind-map node progress colour. */
export function listPalaceUnitPassStatesApi(palaceId: number) {
  return request<{
    items: Array<{
      unit_id: string
      anchor_uid: string
      unit_kind: string
      node_uids: string[]
      passed: boolean
    }>
    item_count: number
  }>(`/review/palaces/${palaceId}/unit-pass-states`)
}

/** Shared-cache key for `listPalaceUnitPassStatesApi`. */
export function palaceUnitPassStatesCacheKey(palaceId: number) {
  return `palace:${palaceId}:unit-pass-states`
}

export function listQuestionNodeBindingsApi(questionId: number) {
  return request<{ question_id: number; items: QuizNodeBindingEdge[]; item_count: number }>(
    `/palace-quiz-questions/${questionId}/node-bindings`,
  )
}

export function searchQuizMindmapNodesApi(query: string, options?: { palaceId?: number; limit?: number }) {
  const params = new URLSearchParams()
  params.set('q', query)
  if (options?.palaceId != null) params.set('palace_id', String(options.palaceId))
  if (options?.limit != null) params.set('limit', String(options.limit))
  return request<{ query: string; items: import('@/shared/api/contracts').QuizMindmapNodeSearchHit[]; item_count: number }>(
    `/quiz-node-search?${params.toString()}`,
  )
}

export function getPalaceQuizQuestionsByIdsApi(questionIds: number[]) {
  return request<{ items: import('@/shared/api/contracts').PalaceQuizQuestion[]; item_count: number }>(
    `/palace-quiz-questions/by-ids`,
    {
      method: 'POST',
      body: JSON.stringify({ question_ids: questionIds }),
    },
  )
}

export const EXTERNAL_AI_REMEDIATION_SOURCE_KIND = 'external_ai_remediation'

export function isAiRemediationQuestion(question: { source_meta?: { source_kind?: string | null } | null } | null | undefined): boolean {
  return String(question?.source_meta?.source_kind || '').trim() === EXTERNAL_AI_REMEDIATION_SOURCE_KIND
}

export interface AiRemediationSummaryResponse {
  total_count: number
  scoped_count: number
  palace_counts: Record<string, number>
}

export function getAiRemediationSummaryApi(palaceIds?: readonly number[]) {
  const params = new URLSearchParams()
  if (palaceIds && palaceIds.length > 0) {
    params.set('palace_ids', palaceIds.join(','))
  }
  const query = params.toString()
  return request<AiRemediationSummaryResponse>(
    `/palace-quiz-questions/ai-remediation/summary${query ? `?${query}` : ''}`,
  )
}

export function clearAiRemediationQuestionsApi(payload: {
  scope: 'palaces' | 'all'
  palaceIds?: readonly number[]
}) {
  return request<{ ok: boolean; deleted_count: number; deleted_ids: number[] }>(
    '/palace-quiz-questions/ai-remediation/clear',
    {
      method: 'POST',
      body: JSON.stringify({
        scope: payload.scope,
        palace_ids: payload.palaceIds ?? [],
      }),
      persistence: {
        resourceKey: `palace-quiz-question:ai-remediation:clear:${payload.scope}`,
        description: '一键清除 AI 补漏题',
        replayMode: 'manual',
      },
    },
  ).then((res) => {
    for (const id of res.deleted_ids ?? []) {
      forgetPalaceQuestion(id)
    }
    return res
  })
}

export function mutatePalaceQuizNodeBindingsApi(
  palaceId: number,
  data: {
    add?: Array<{
      question_id: number
      node_uid: string
      reason?: string
      target_palace_id?: number
      palace_id?: number
    }>
    remove?: Array<{
      question_id: number
      node_uid: string
      target_palace_id?: number
      palace_id?: number
    }>
  },
) {
  invalidateSharedRequest(palaceQuizNodeBindingsCacheKey(palaceId))
  return request<{
    palace_id: number
    created_count: number
    updated_count: number
    removed_count: number
    items: QuizNodeBindingEdge[]
    item_count: number
  }>(`/palaces/${palaceId}/quiz-node-bindings/mutate`, {
    method: 'POST',
    body: JSON.stringify(data),
    persistence: {
      resourceKey: `palace:${palaceId}:quiz-node-bindings:mutate`,
      description: '手改题库知识点绑定',
      replayMode: 'manual',
    },
  }).then((saved) => {
    if (saved.items) rememberPalaceBindings(palaceId, saved.items)
    return saved
  })
}

export interface WrongPalaceQuizQuestionItem {
  question: PalaceQuizQuestion
  palace_id: number | null
  palace_title: string
  incorrect_count: number
  correct_count: number
  attempt_count: number
  last_wrong_at: string | null
}

export interface WrongPalaceQuizQuestionsResponse {
  total: number
  items: WrongPalaceQuizQuestionItem[]
}

export function getWrongPalaceQuizQuestionsApi(limit = 200) {
  const safeLimit = Math.max(1, Math.min(500, Math.round(limit)))
  return request<WrongPalaceQuizQuestionsResponse>(
    `/palace-quiz-questions/wrong?limit=${safeLimit}`,
  )
}
