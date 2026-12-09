import type { ClozeCorpus } from '@/modules/english/domain/english-cloze/clozeReading'
import { API_BASE, request, uploadWithFormData } from '@/shared/api/http'
import type {
  EnglishCourseDetail,
  EnglishCourseImportResponse,
  EnglishCourseProgress,
  EnglishWorkspaceResponse,
} from '@/shared/api/contracts'

export function getEnglishWorkspaceApi() {
  return request<EnglishWorkspaceResponse>('/english')
}

export async function importEnglishCourseApi(payload: {
  videoFile: File
  englishSubtitle: File
  chineseSubtitle?: File | null
  title?: string
}) {
  const formData = new FormData()
  formData.append('video_file', payload.videoFile)
  formData.append('english_subtitle', payload.englishSubtitle)
  if (payload.chineseSubtitle) formData.append('chinese_subtitle', payload.chineseSubtitle)
  if (payload.title?.trim()) formData.append('title', payload.title.trim())
  return uploadWithFormData<EnglishCourseImportResponse>('/english/import', formData, {
    resourceKey: `english:import:${payload.videoFile.name || 'video'}:${payload.englishSubtitle.name || 'subtitle'}`,
    description: '导入英语课程',
  })
}

export function getEnglishCourseApi(courseId: number) {
  return request<EnglishCourseDetail>(`/english/courses/${courseId}`)
}

export function updateEnglishCourseProgressApi(
  courseId: number,
  payload: { currentSentenceIndex: number; completedSentenceIndexes: number[] },
) {
  return request<EnglishCourseProgress>(`/english/courses/${courseId}/progress`, {
    method: 'PUT',
    body: JSON.stringify(payload),
    persistence: {
      resourceKey: `english-course:${courseId}:progress`,
      coalesceKey: `english-course:${courseId}:progress`,
      description: '保存英语课程进度',
      replayMode: 'auto',
    },
  })
}

export function deleteEnglishCourseApi(courseId: number) {
  return request<{ ok: boolean }>(`/english/courses/${courseId}`, {
    method: 'DELETE',
    persistence: {
      resourceKey: `english-course:${courseId}:delete`,
      description: '删除英语课程',
      replayMode: 'manual',
    },
  })
}

export function buildEnglishCourseMediaUrl(courseId: number) {
  return `${API_BASE}/english/courses/${courseId}/media`
}

export function getEnglishClozeApi() {
  return request<ClozeCorpus>('/english/cloze')
}
