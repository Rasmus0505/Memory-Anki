import type { ClientPreferences } from '@/shared/api/contracts'
import { API_BASE, request } from '@/shared/api/http'
import { getApiToken } from '@/shared/api/apiToken'
import { iterateSseBlocks } from '@/shared/api/sse'
import {
  decodeLiveStudyEnvelope,
  decodeLiveStudyProjection,
  encodeLiveStudyCommand,
  type LiveStudyCommandInput,
  type LiveStudyCommandResponse,
  type LiveStudyEnvelope,
  type LiveStudyProjection,
} from '../model/live-study/liveStudyModel'

export interface LivePreferencesUpdatedEvent {
  items: Partial<ClientPreferences>
  preferencesRevision: number
  projection?: LiveStudyProjection
}

export async function publishLiveStudyCommand(
  input: LiveStudyCommandInput,
): Promise<LiveStudyCommandResponse> {
  const raw = await request<Record<string, unknown>>('/session/live/commands', {
    method: 'POST',
    body: JSON.stringify(encodeLiveStudyCommand(input)),
    persistence: false,
  })
  return {
    accepted: raw.accepted !== false,
    duplicate: raw.duplicate === true,
    projection: decodeLiveStudyProjection(raw.projection),
  }
}

export async function consumeLiveStudyStream(
  clientId: string,
  onEnvelope: (envelope: LiveStudyEnvelope) => void,
  signal: AbortSignal,
  onPreferencesUpdated?: (event: LivePreferencesUpdatedEvent) => void,
) {
  const apiToken = getApiToken()
  const response = await fetch(
    `${API_BASE}/session/live/stream?client_id=${encodeURIComponent(clientId)}`,
    {
      method: 'GET',
      headers: apiToken ? { 'X-Memory-Anki-Token': apiToken } : undefined,
      signal,
    },
  )
  if (!response.ok || !response.body) {
    throw new Error(`live study stream failed: ${response.status}`)
  }
  for await (const block of iterateSseBlocks(response.body, signal)) {
    if (block.event === 'preferences_updated') {
      if (!onPreferencesUpdated) continue
      try {
        const parsed = JSON.parse(block.data) as Record<string, unknown>
        const items = parsed.items && typeof parsed.items === 'object'
          ? (parsed.items as Partial<ClientPreferences>)
          : {}
        const preferencesRevision = typeof parsed.preferences_revision === 'number'
          ? parsed.preferences_revision
          : typeof parsed.preferencesRevision === 'number'
            ? parsed.preferencesRevision
            : 0
        const projection = parsed.projection && typeof parsed.projection === 'object'
          ? decodeLiveStudyProjection(parsed.projection)
          : undefined
        onPreferencesUpdated({ items, preferencesRevision, projection })
      } catch {
        // Skip a malformed event and keep the stream open.
      }
      continue
    }
    if (block.event !== 'snapshot' && block.event !== 'update') continue
    try {
      onEnvelope(decodeLiveStudyEnvelope(JSON.parse(block.data)))
    } catch {
      // Skip a malformed event and keep the stream open.
    }
  }
}
