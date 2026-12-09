import { generateLocalId } from '@/shared/lib/ids'

export const BUSY_STATUS = 503

/** Delays between attempts. Total worst case is a few seconds, not a stall. */
const DEFAULT_BUSY_DELAYS_MS = [300, 900, 2_000]

export interface BusyRetryOptions {
  /** Override the backoff schedule (one entry per retry). */
  delaysMs?: number[]
  /** Called before each retry, for progress copy. */
  onRetry?: (attempt: number) => void
  /** Correlation id to reuse; one is generated when omitted. */
  requestId?: string
}

/** True when the error is the server's retryable "busy, try again" answer. */
export function isBusyResponseError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status
  return status === BUSY_STATUS
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

export async function retryWhileBusy<T>(
  attempt: (headers: Record<string, string>) => Promise<T>,
  options: BusyRetryOptions = {},
): Promise<T> {
  const delays = options.delaysMs ?? DEFAULT_BUSY_DELAYS_MS
  const requestId = options.requestId ?? generateLocalId()
  let lastError: unknown

  for (let index = 0; index <= delays.length; index += 1) {
    try {
      return await attempt({ 'X-Request-ID': requestId })
    } catch (error) {
      lastError = error
      if (!isBusyResponseError(error) || index === delays.length) throw error
      options.onRetry?.(index + 1)
      await sleep(delays[index])
    }
  }
  throw lastError
}
