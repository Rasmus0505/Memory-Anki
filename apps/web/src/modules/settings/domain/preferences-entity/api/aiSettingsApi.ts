import { request } from '@/shared/api/http'
import type {
  AiCallLogResponse,
  AiConnectionTestResult,
  AiModelOption,
  AiProtocol,
  AiSettings,
  AiSettingsUpdate,
} from '@/shared/api/contracts'

/** AI 设置：一组有先后顺序的中转站（刷题流的出题和「AI 问」都用它）。 */
export function getAiSettingsApi() {
  return request<AiSettings>('/settings/ai')
}

export function updateAiSettingsApi(data: AiSettingsUpdate) {
  return request<AiSettings>('/settings/ai', {
    method: 'PUT',
    body: JSON.stringify(data),
    persistence: false,
  })
}

/** 测试 / 拉模型：已保存的供应商+密钥传 id；正在编辑的可带上没保存的地址、格式、新密钥一起测。 */
export interface AiKeyDraft {
  provider_id?: string
  key_id?: string
  model?: string
  base_url?: string
  protocol?: AiProtocol
  api_key?: string
}

export function testAiSettingsApi(draft?: AiKeyDraft) {
  return request<AiConnectionTestResult>('/settings/ai/test', {
    method: 'POST',
    persistence: false,
    timeoutMs: 90_000,
    ...(draft ? { body: JSON.stringify(draft) } : {}),
  })
}

export function listAiModelsApi(draft: AiKeyDraft) {
  return request<{ items: AiModelOption[] }>('/settings/ai/models', {
    method: 'POST',
    persistence: false,
    timeoutMs: 40_000,
    body: JSON.stringify(draft),
  })
}

export function getAiCallLogsApi(params: { limit?: number; scene?: string; failedOnly?: boolean } = {}) {
  const query = new URLSearchParams()
  if (params.limit) query.set('limit', String(params.limit))
  if (params.scene) query.set('scene', params.scene)
  if (params.failedOnly) query.set('failed_only', 'true')
  const suffix = query.toString()
  return request<AiCallLogResponse>(`/settings/ai/logs${suffix ? `?${suffix}` : ''}`)
}

export function clearAiCallLogsApi() {
  return request<{ deleted: number }>('/settings/ai/logs', { method: 'DELETE', persistence: false })
}
