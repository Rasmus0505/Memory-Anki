/** Lightweight console-only logger shim (replaces the removed localStorage log drawer). */

export type AppLogKind = 'ai_call' | 'app_error'

export interface AppLogEntry {
  id: string
  kind: AppLogKind
  createdAt: string
  feature: string
  route: string
  stage: string
  requestSummary: string
  responseSummary: string
  errorMessage: string
  jobId: string
  requestId: string
  meta: Record<string, unknown>
}

export interface LogInput {
  feature?: string
  route?: string
  stage?: string
  requestSummary?: string
  responseSummary?: string
  errorMessage?: string
  error?: unknown
  jobId?: string
  requestId?: string
  meta?: Record<string, unknown>
}

export function cleanupExpiredAppLogs() {
  // No-op: logs are no longer persisted in localStorage.
}

export function logAppError(input: LogInput) {
  if (typeof console !== 'undefined') {
    console.error(`[${input.feature ?? 'app'}:${input.stage ?? 'error'}]`, input.errorMessage ?? input.error ?? '', input.meta ?? '')
  }
}

export function logAiCall(input: LogInput) {
  if (typeof console !== 'undefined' && input.errorMessage) {
    console.warn(`[ai:${input.feature ?? 'call'}]`, input.errorMessage)
  }
}
