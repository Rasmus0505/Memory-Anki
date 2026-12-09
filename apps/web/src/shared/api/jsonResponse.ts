export function getResponseRequestId(response: Response) {
  return response.headers.get('X-Request-ID') || ''
}

export interface RequestErrorContext {
  feature?: string
  method?: string
  url?: string
  status?: number
  /** The backend's machine-readable code (`detail.code`), when it sent one. */
  code?: string
}

function formatRequestErrorMessage(message: string, requestId: string, context?: RequestErrorContext) {
  const details = [
    context?.feature ? `操作：${context.feature}` : null,
    context?.method || context?.url
      ? `请求：${context?.method?.toUpperCase() || 'HTTP'} ${context?.url || '未知接口'}`
      : null,
    context?.status != null ? `HTTP 状态：${context.status}` : null,
    requestId ? `请求 ID：${requestId}` : null,
  ].filter(Boolean)
  return details.length > 0 ? `${message}\n${details.join('\n')}` : message
}

export function buildRequestError(message: string, requestId: string, context?: RequestErrorContext) {
  const error = new Error(formatRequestErrorMessage(message, requestId, context)) as Error & {
    requestId?: string
    status?: number
    method?: string
    url?: string
    detailCode?: string
  }
  error.requestId = requestId || undefined
  error.status = context?.status
  error.method = context?.method
  error.url = context?.url
  error.detailCode = context?.code
  return error
}

export function extractResponseMessage(
  status: number,
  body: string,
  fallbackMessage = `HTTP ${status}`,
  nonJsonErrorMessage = fallbackMessage,
) {
  const normalized = body.trim()
  if (!normalized) {
    return fallbackMessage
  }
  try {
    const parsed = JSON.parse(normalized) as {
      detail?: unknown
      error?: unknown
      message?: unknown
    }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) return parsed.detail
    if (
      parsed.detail
      && typeof parsed.detail === 'object'
      && 'message' in parsed.detail
      && typeof parsed.detail.message === 'string'
      && parsed.detail.message.trim()
    ) {
      return parsed.detail.message
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message
  } catch {
    // Fall through to plain-text handling below.
  }
  if (/^\s*</.test(normalized) || /internal server error/i.test(normalized)) {
    return nonJsonErrorMessage
  }
  return normalized
}

/**
 * The backend's machine-readable error code (`detail.code`). A few rejections
 * are terminal — resending the same request can never succeed — and the caller
 * has to tell them apart from a transport failure that is worth retrying.
 */
export function extractResponseCode(body: string): string | undefined {
  const normalized = body.trim()
  if (!normalized) return undefined
  try {
    const parsed = JSON.parse(normalized) as { detail?: unknown }
    const detail = parsed.detail
    if (!detail || typeof detail !== 'object' || !('code' in detail)) return undefined
    const code = (detail as { code?: unknown }).code
    return typeof code === 'string' && code.trim() ? code : undefined
  } catch {
    return undefined
  }
}
