import { request } from '@/shared/api/http'
import type { AiRuntimeOptions } from '@/shared/api/contracts'
import type {
  EnglishAiImportResponse,
  EnglishAiPackMode,
  EnglishAiPackResponse,
  EnglishGradingMode,
  EnglishPassageDetailResponse,
  EnglishPracticeOverviewResponse,
  EnglishQuestionMark,
  EnglishReviewPoolItem,
  EnglishReviewPoolResponse,
  EnglishTextMark,
} from '@/modules/english/domain/english-practice/types'

export function getEnglishPracticeOverviewApi() {
  return request<EnglishPracticeOverviewResponse>('/english/practice/overview')
}

export function getEnglishPracticePassageApi(passageId: string) {
  return request<EnglishPassageDetailResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}`,
  )
}

export function saveEnglishPracticeStateApi(
  passageId: string,
  payload: {
    gradingMode?: EnglishGradingMode
    graded?: boolean
    answers?: Record<string, string>
    elapsedMs?: number
    textMarks?: EnglishTextMark[]
    questionMarks?: Record<string, EnglishQuestionMark>
  },
) {
  return request<EnglishPassageDetailResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}/state`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function resetEnglishPracticePassageApi(passageId: string) {
  return request<EnglishPassageDetailResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}/reset`,
    {
      method: 'POST',
    },
  )
}

export function exportEnglishPracticeAiPackApi(
  passageId: string,
  payload: {
    mode?: EnglishAiPackMode
    maxDrills?: number
    onlyWrongOrMarked?: boolean
  },
) {
  return request<EnglishAiPackResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}/ai-pack`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function importEnglishPracticeAiResponseApi(passageId: string, rawText: string) {
  return request<EnglishAiImportResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}/ai-import`,
    {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    },
  )
}

export function generateEnglishPracticeAiApi(
  passageId: string,
  payload: {
    mode?: EnglishAiPackMode
    maxDrills?: number
    onlyWrongOrMarked?: boolean
    ai_options?: AiRuntimeOptions
    reasoning_effort?: 'low' | 'medium' | 'high'
    sourceRoundId?: string
    questionIds?: string[]
  },
) {
  return request<EnglishAiImportResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}/ai-generate`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      persistence: false,
      timeoutMs: 200_000,
    },
  )
}

export function updateEnglishRemediationRoundApi(
  passageId: string,
  roundId: string,
  payload: {
    results?: Record<string, boolean>
    skipped?: boolean
    markMastered?: boolean
  },
) {
  return request<EnglishPassageDetailResponse>(
    `/english/practice/passages/${encodeURIComponent(passageId)}/remediation/${encodeURIComponent(roundId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function importEnglishPracticePassagesApi(rawText: string) {
  return request<{
    importedCount: number
    importedIds: string[]
    overview: EnglishPracticeOverviewResponse
  }>('/english/practice/import', {
    method: 'POST',
    body: JSON.stringify({ rawText }),
  })
}

export function getEnglishPracticeReviewPoolApi(onlyDue = false) {
  return request<EnglishReviewPoolResponse>(
    `/english/practice/review-pool?only_due=${onlyDue ? 'true' : 'false'}`,
  )
}

export function rateEnglishPracticeReviewItemApi(
  itemId: string,
  rating: 'again' | 'good' | 'easy',
) {
  return request<{
    item: EnglishReviewPoolItem
    dueCount: number
    totalCount: number
  }>(`/english/practice/review-pool/${encodeURIComponent(itemId)}/rate`, {
    method: 'POST',
    body: JSON.stringify({ rating }),
  })
}
