import { request, uploadWithFormData } from '@/shared/api/http'
import type {
  EnglishAttemptFeatures,
  EnglishHardSentence,
  EnglishPracticeAttempt,
  EnglishPracticeStats,
} from '@/shared/api/contracts'

export interface RecordAttemptPayload {
  courseId: number
  sentenceIndex: number
  mode: 'shadow' | 'dictation'
  rhythm?: 'echo' | 'overlap'
  activeMs: number
  takeMs?: number
  errors?: number
  hints?: number
  features?: EnglishAttemptFeatures
  audio?: Blob | null
}

/** 一次跟读（带录音）或一句听写完成，各记一条。 */
export function recordEnglishAttemptApi(payload: RecordAttemptPayload) {
  const form = new FormData()
  form.append('mode', payload.mode)
  form.append('rhythm', payload.rhythm || 'echo')
  form.append('active_ms', String(Math.round(payload.activeMs)))
  form.append('take_ms', String(Math.round(payload.takeMs || 0)))
  form.append('errors', String(payload.errors || 0))
  form.append('hints', String(payload.hints || 0))
  form.append('features', JSON.stringify(payload.features || {}))
  if (payload.audio) {
    const type = payload.audio.type
    const extension = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm'
    form.append('audio', payload.audio, `take.${extension}`)
  }
  return uploadWithFormData<EnglishPracticeAttempt>(
    `/english/courses/${payload.courseId}/sentences/${payload.sentenceIndex}/attempts`,
    form,
    {
      resourceKey: `english-attempt:${payload.courseId}:${payload.sentenceIndex}:${Date.now()}`,
      description: payload.mode === 'shadow' ? '保存跟读录音' : '保存听写记录',
    },
  )
}

export function listEnglishAttemptsApi(courseId: number, sentenceIndex: number) {
  return request<{ attempts: EnglishPracticeAttempt[] }>(
    `/english/courses/${courseId}/sentences/${sentenceIndex}/attempts`,
  )
}

export function setEnglishHardSentenceApi(courseId: number, sentenceIndex: number, starred: boolean) {
  return request<{ courseId: number; sentenceIndex: number; starred: boolean }>(
    `/english/courses/${courseId}/sentences/${sentenceIndex}/hard`,
    {
      method: 'PUT',
      body: JSON.stringify({ starred }),
      persistence: {
        resourceKey: `english-hard:${courseId}:${sentenceIndex}`,
        coalesceKey: `english-hard:${courseId}:${sentenceIndex}`,
        description: starred ? '加入难句本' : '移出难句本',
        replayMode: 'auto',
      },
    },
  )
}

export function listEnglishHardSentencesApi() {
  return request<{ items: EnglishHardSentence[] }>('/english/hard-sentences')
}

export function updateEnglishShadowProgressApi(
  courseId: number,
  payload: { currentSentenceIndex: number; passedSentenceIndexes: number[] },
) {
  return request<{ shadowCurrentIndex: number; shadowPassedIndexes: number[] }>(
    `/english/courses/${courseId}/shadow-progress`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
      persistence: {
        resourceKey: `english-course:${courseId}:shadow-progress`,
        coalesceKey: `english-course:${courseId}:shadow-progress`,
        description: '保存跟读进度',
        replayMode: 'auto',
      },
    },
  )
}

export function getEnglishPracticeStatsApi(days = 140) {
  return request<EnglishPracticeStats>(`/english/practice-stats?days=${days}`)
}
