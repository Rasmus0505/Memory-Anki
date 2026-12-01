import { request } from '@/shared/api/http'
import type { AiConnectionTestResult, AiSettings, AiSettingsUpdate } from '@/shared/api/contracts'

/** The one AI model the app uses (刷题流). */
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

export function testAiSettingsApi() {
  return request<AiConnectionTestResult>('/settings/ai/test', {
    method: 'POST',
    persistence: false,
    timeoutMs: 90_000,
  })
}
