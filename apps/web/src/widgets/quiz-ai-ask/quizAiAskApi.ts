import { getApiToken } from '@/shared/api/apiToken'
import { API_BASE, request } from '@/shared/api/http'
import { iterateSseBlocks } from '@/shared/api/sse'

export type QuizAiAttachmentKind =
  | 'question'
  | 'mindmap'
  | 'extra_mindmap'
  | 'extra_question'
  | 'note'
  | 'auto_recall'

export interface QuizAiAttachmentInfo {
  kind: QuizAiAttachmentKind
  label: string
  /** Same text was already sent earlier in this conversation, so it was not resent. */
  repeated: boolean
  chars: number
}

export interface QuizAiExtraContextPayload {
  auto_recall?: boolean
  palace_ids?: number[]
  question_ids?: number[]
  custom_note?: string
}

export interface QuizAiContextPickerPalace {
  id: number
  title: string
  subject: string
  chapter: string
  match_snippet: string
}

export interface QuizAiContextPickerQuestion {
  id: number
  palace_id: number | null
  palace_title: string
  subject: string
  stem: string
  wrong_before: boolean
}

export interface QuizAiContextPickerResponse {
  palaces: QuizAiContextPickerPalace[]
  questions: QuizAiContextPickerQuestion[]
  mode: 'recommended' | 'search'
}

export interface QuizAiReplyUsage {
  effort?: string
  reasoning_tokens?: number
  prompt_tokens?: number
  completion_tokens?: number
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
  /** status 'streaming' and still generating on the server: the browser can reattach. */
  live?: boolean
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
  /** 跨宫殿/跨题目/自定义笔记与智能关联 */
  extra_context?: QuizAiExtraContextPayload
  /** 这次临时选的线路 / 思考程度 / 回答风格（没选就让服务器用默认） */
  route?: { provider_id: string; key_id: string; model: string }
  effort?: 'off' | 'low' | 'medium' | 'high'
  style?: 'concise' | 'balanced' | 'detailed'
  /** 编辑重发：这条自己发的消息和它之后的消息都撤掉，用 message 重新问 */
  edit_message_id?: number
}

export interface QuizAiAskMeta {
  thread: QuizAiThreadSummary
  user_message: QuizAiMessage | null
  assistant_message_id: number
  /** Server clock (seconds) when generation started, so a reattach shows the real wait. */
  started_at?: number
}

/** connecting → (thinking) → writing; waiting_full = relay can't stream, answer comes in one piece. */
export type QuizAiStage = 'connecting' | 'thinking' | 'writing' | 'waiting_full' | 'switching'

export interface QuizAiStreamHandlers {
  signal: AbortSignal
  onMeta: (meta: QuizAiAskMeta) => void
  onDelta: (text: string) => void
  onThinking?: (text: string) => void
  onStage?: (stage: QuizAiStage) => void
}

export type QuizAiAskResult =
  | { kind: 'done'; message: QuizAiMessage | null; usage?: QuizAiReplyUsage }
  | { kind: 'error'; detail: string; message: QuizAiMessage | null }
  /** Stopped listening locally; the reply may still be generating on the server. */
  | { kind: 'aborted' }
  /** The connection dropped mid-way; the server keeps generating, so reattach. */
  | { kind: 'disconnected'; detail: string }

export function searchQuizAiContextPicker(params: {
  palaceId?: number | null
  questionId?: number | null
  q?: string
  kind?: 'all' | 'palace' | 'question'
  limit?: number
} = {}) {
  const search = new URLSearchParams()
  if (params.palaceId != null) search.set('palace_id', String(params.palaceId))
  if (params.questionId != null) search.set('question_id', String(params.questionId))
  if (params.q?.trim()) search.set('q', params.q.trim())
  if (params.kind) search.set('kind', params.kind)
  if (params.limit) search.set('limit', String(params.limit))
  return request<QuizAiContextPickerResponse>(`/quiz-ai-chat/context-picker?${search.toString()}`)
}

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

/** 撤回：这条消息和它之后的所有消息一起删掉；一条都不剩时整段对话也删掉。 */
export function withdrawQuizAiMessage(messageId: number) {
  return request<{ thread_id: string; deleted: number; thread_deleted: boolean }>(`/quiz-ai-chat/messages/${messageId}`, {
    method: 'DELETE',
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
 * The reply is generated on the server in the background: aborting this only
 * stops listening — use {@link stopQuizAiReply} to actually stop it.
 */
export async function streamQuizAiAsk(body: QuizAiAskBody, handlers: QuizAiStreamHandlers): Promise<QuizAiAskResult> {
  return openStream(`/quiz-ai-chat/ask`, { method: 'POST', body: JSON.stringify(body) }, handlers)
}

/** Listen again to a reply still generating in the background; replays what is already there. */
export function attachQuizAiReply(messageId: number, handlers: QuizAiStreamHandlers): Promise<QuizAiAskResult> {
  return openStream(`/quiz-ai-chat/replies/${messageId}/stream`, { method: 'GET' }, handlers)
}

export function stopQuizAiReply(messageId: number) {
  return request<{ stopped: boolean; message: QuizAiMessage | null }>(`/quiz-ai-chat/replies/${messageId}/stop`, {
    method: 'POST',
    persistence: false,
  })
}

export class QuizAiHttpError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function openStream(path: string, init: { method: string; body?: string }, handlers: QuizAiStreamHandlers): Promise<QuizAiAskResult> {
  const token = getApiToken()
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: init.method,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'text/event-stream',
        ...(token ? { 'X-Memory-Anki-Token': token } : {}),
      },
      body: init.body,
      signal: handlers.signal,
    })
  } catch (error) {
    if (handlers.signal.aborted) return { kind: 'aborted' }
    throw error instanceof Error ? new Error(`连不上服务器：${error.message}`) : error
  }
  if (!response.ok || !response.body) throw new QuizAiHttpError(await readErrorDetail(response), response.status)
  try {
    for await (const block of iterateSseBlocks(response.body, handlers.signal)) {
      const data = JSON.parse(block.data) as Record<string, unknown>
      if (block.event === 'meta') handlers.onMeta(data as unknown as QuizAiAskMeta)
      else if (block.event === 'delta') handlers.onDelta(String(data.text ?? ''))
      else if (block.event === 'thinking') handlers.onThinking?.(String(data.text ?? ''))
      else if (block.event === 'status') handlers.onStage?.(String(data.stage ?? '') as QuizAiStage)
      else if (block.event === 'done') return {
        kind: 'done',
        message: (data.message as QuizAiMessage | null) ?? null,
        usage: (data.usage as QuizAiReplyUsage | undefined) ?? undefined,
      }
      else if (block.event === 'error') {
        return { kind: 'error', detail: String(data.detail ?? 'AI 回答失败'), message: (data.message as QuizAiMessage | null) ?? null }
      }
    }
  } catch (error) {
    if (handlers.signal.aborted) return { kind: 'aborted' }
    return { kind: 'disconnected', detail: error instanceof Error ? error.message : '连接中断' }
  }
  if (handlers.signal.aborted) return { kind: 'aborted' }
  return { kind: 'disconnected', detail: '连接中断' }
}
