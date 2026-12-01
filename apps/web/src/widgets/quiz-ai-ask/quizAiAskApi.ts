import { getApiToken } from '@/shared/api/apiToken'
import { API_BASE, request } from '@/shared/api/http'
import { iterateSseBlocks } from '@/shared/api/sse'

export type QuizAiAttachmentKind = 'question' | 'mindmap'

export interface QuizAiAttachmentInfo {
  kind: QuizAiAttachmentKind
  label: string
  /** Same text was already sent earlier in this conversation, so it was not resent. */
  repeated: boolean
  chars: number
}

export type QuizAiMessageStatus = 'done' | 'stopped' | 'error' | 'streaming'

export interface QuizAiMessage {
  id: number
  thread_id: string
  role: 'user' | 'assistant'
  content: string
  attachments: QuizAiAttachmentInfo[]
  status: QuizAiMessageStatus
  model: string
  error: string
  created_at: string | null
}

export interface QuizAiThreadSummary {
  id: string
  question_id: number | null
  palace_id: number | null
  palace_title: string
  title: string
  question_stem: string
  message_count: number
  last_reply_preview: string
  created_at: string | null
  updated_at: string | null
}

export interface QuizAiThreadDetail extends QuizAiThreadSummary {
  messages: QuizAiMessage[]
}

export interface QuizAiAttachmentPayload {
  kind: QuizAiAttachmentKind
  label: string
  text: string
}

export interface QuizAiAskBody {
  thread_id?: string | null
  retry?: boolean
  message?: string
  question_id?: number | null
  palace_id?: number | null
  palace_title?: string
  question_stem?: string
  attachments?: QuizAiAttachmentPayload[]
}

export interface QuizAiAskMeta {
  thread: QuizAiThreadSummary
  user_message: QuizAiMessage | null
  assistant_message_id: number
}

export type QuizAiAskResult =
  | { kind: 'done'; message: QuizAiMessage | null }
  | { kind: 'error'; detail: string; message: QuizAiMessage | null }
  | { kind: 'aborted' }

export function listQuizAiThreads(params: { questionId?: number | null; q?: string; limit?: number; offset?: number } = {}) {
  const search = new URLSearchParams()
  if (params.questionId != null) search.set('question_id', String(params.questionId))
  if (params.q?.trim()) search.set('q', params.q.trim())
  search.set('limit', String(params.limit ?? 50))
  if (params.offset) search.set('offset', String(params.offset))
  return request<{ items: QuizAiThreadSummary[]; total: number }>(`/quiz-ai-chat/threads?${search.toString()}`)
}

export function getQuizAiThread(threadId: string) {
  return request<QuizAiThreadDetail>(`/quiz-ai-chat/threads/${encodeURIComponent(threadId)}`)
}

export function deleteQuizAiThreads(target: { threadIds?: string[]; questionId?: number; all?: boolean }) {
  return request<{ deleted: number }>('/quiz-ai-chat/threads/delete', {
    method: 'POST',
    body: JSON.stringify({ thread_ids: target.threadIds, question_id: target.questionId, all: target.all }),
    persistence: false,
  })
}

export function appendQuizAiAnswerToAnalysis(questionId: number, text: string) {
  return request<{ question_id: number; analysis: string }>('/quiz-ai-chat/append-analysis', {
    method: 'POST',
    body: JSON.stringify({ question_id: questionId, text }),
    persistence: false,
  })
}

async function readErrorDetail(response: Response) {
  try {
    const body = (await response.json()) as { detail?: unknown }
    if (typeof body.detail === 'string' && body.detail) return body.detail
  } catch {
    // fall through
  }
  return `AI 问答请求失败（${response.status}）`
}

/**
 * Ask (or retry) and stream the reply. Throws only for transport problems that
 * happen before the stream starts; once streaming, the outcome is returned.
 */
export async function streamQuizAiAsk(
  body: QuizAiAskBody,
  handlers: { signal: AbortSignal; onMeta: (meta: QuizAiAskMeta) => void; onDelta: (text: string) => void },
): Promise<QuizAiAskResult> {
  const token = getApiToken()
  let response: Response
  try {
    response = await fetch(`${API_BASE}/quiz-ai-chat/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(token ? { 'X-Memory-Anki-Token': token } : {}),
      },
      body: JSON.stringify(body),
      signal: handlers.signal,
    })
  } catch (error) {
    if (handlers.signal.aborted) return { kind: 'aborted' }
    throw error instanceof Error ? new Error(`连不上服务器：${error.message}`) : error
  }
  if (!response.ok || !response.body) throw new Error(await readErrorDetail(response))
  try {
    for await (const block of iterateSseBlocks(response.body, handlers.signal)) {
      const data = JSON.parse(block.data) as Record<string, unknown>
      if (block.event === 'meta') handlers.onMeta(data as unknown as QuizAiAskMeta)
      else if (block.event === 'delta') handlers.onDelta(String(data.text ?? ''))
      else if (block.event === 'done') return { kind: 'done', message: (data.message as QuizAiMessage | null) ?? null }
      else if (block.event === 'error') {
        return { kind: 'error', detail: String(data.detail ?? 'AI 回答失败'), message: (data.message as QuizAiMessage | null) ?? null }
      }
    }
  } catch (error) {
    if (handlers.signal.aborted) return { kind: 'aborted' }
    return { kind: 'error', detail: error instanceof Error ? `连接中断：${error.message}` : '连接中断', message: null }
  }
  if (handlers.signal.aborted) return { kind: 'aborted' }
  return { kind: 'error', detail: '连接中断，回答可能不完整', message: null }
}
