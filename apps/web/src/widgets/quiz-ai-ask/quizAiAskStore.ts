import { useSyncExternalStore } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { definePersonalPref } from '@/shared/preferences/personalPrefs'
import {
  appendQuizAiAnswerToAnalysis,
  withdrawQuizAiMessage,
  attachQuizAiReply,
  deleteQuizAiThreads,
  getQuizAiThread,
  listQuizAiThreads,
  QuizAiHttpError,
  stopQuizAiReply,
  streamQuizAiAsk,
  type QuizAiAskResult,
  type QuizAiAttachmentPayload,
  type QuizAiMessage,
  type QuizAiStreamHandlers,
  type QuizAiThreadDetail,
} from './quizAiAskApi'
import type { QuizAiAskTarget } from './quizAiAskContext'
import { aiBlocksToPlainText } from './aiBlocks'
import { quizAiChoiceBody } from './quizAiChoice'
import type {
  ExtraPalaceRef,
  ExtraQuestionRef,
  QuizAiState,
  ReplyMeta,
  RunStage,
  RunState,
  SheetMode,
} from './quizAiAskTypes'

export type { ExtraPalaceRef, ExtraQuestionRef, QuizAiState, ReplyMeta, RunStage, RunState, SheetMode }

/*
 * 「AI 问」 lives outside any component: the sheet can be dragged down, closed,
 * or the learner can move on to the next question while a reply is still being
 * generated. Replies are generated on the server in the background; this store
 * only listens (and re-listens after a dropped connection). The one thing that
 * stops a reply is the 停止 button.
 */

interface TargetSlot {
  target: QuizAiAskTarget | null
  onQuestionUpdated?: (question: PalaceQuizQuestion) => void
  order: number
}

const INCLUDE_MINDMAP_KEY = 'memory_anki.quiz_ai_ask.include_mindmap.v1'
export const includeMindmapPref = definePersonalPref<boolean>({
  subKey: 'quiz_ai_include_mindmap',
  localKey: INCLUDE_MINDMAP_KEY,
  fallback: false,
  sanitize: (value) => value === true,
})

const AUTO_RECALL_KEY = 'memory_anki.quiz_ai_ask.auto_recall.v1'
export const autoRecallPref = definePersonalPref<boolean>({
  subKey: 'quiz_ai_auto_recall',
  localKey: AUTO_RECALL_KEY,
  fallback: true,
  sanitize: (value) => value !== false,
})

const HEIGHT_KEY = 'memory_anki.quiz_ai_ask.sheet_height.v1'
export const SHEET_MIN = 0.28
export const SHEET_MAX = 0.94
const SHEET_DEFAULT = 0.6

function readHeight() {
  try {
    const value = Number(window.localStorage.getItem(HEIGHT_KEY))
    return value >= SHEET_MIN && value <= SHEET_MAX ? value : SHEET_DEFAULT
  } catch {
    return SHEET_DEFAULT
  }
}

const RECONNECT_DELAYS = [600, 1500, 3000, 6000, 10000]

let tempId = -1
let slotSeq = 0
const slots = new Map<number, TargetSlot>()
const controllers = new Map<string, AbortController>()
const listeners = new Set<() => void>()

function initialState(): QuizAiState {
  return {
    sheet: 'closed',
    view: 'chat',
    height: typeof window === 'undefined' ? SHEET_DEFAULT : readHeight(),
    target: null,
    displayKey: null,
    contextKey: null,
    threads: {},
    runs: {},
    replyMeta: {},
    errors: {},
    unread: {},
    questionThreads: [],
    loadingThread: false,
    includeQuestion: true,
    extraPalaces: [],
    extraQuestions: [],
    customNote: '',
    appendedIds: {},
    hostSlot: null,
  }
}

let state: QuizAiState = initialState()

function setState(patch: Partial<QuizAiState> | ((current: QuizAiState) => Partial<QuizAiState>)) {
  const next = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...next }
  listeners.forEach((listener) => listener())
}

function without<T>(record: Record<string, T>, key: string) {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

function rekey<T>(record: Record<string, T>, from: string, to: string) {
  if (!(from in record) || from === to) return record
  const copy = { ...record, [to]: record[from] }
  delete copy[from]
  return copy
}

function patchRun(key: string, patch: Partial<RunState>) {
  setState((s) => (s.runs[key] ? { runs: { ...s.runs, [key]: { ...s.runs[key], ...patch } } } : {}))
}

function patchThread(key: string, update: (thread: QuizAiThreadDetail) => QuizAiThreadDetail) {
  setState((s) => (s.threads[key] ? { threads: { ...s.threads, [key]: update(s.threads[key]) } } : {}))
}

function upsertMessage(messages: QuizAiMessage[], message: QuizAiMessage) {
  const index = messages.findIndex((m) => m.id === message.id)
  if (index < 0) return [...messages, message]
  const copy = [...messages]
  copy[index] = message
  return copy
}

function dropTrailingAssistant(messages: QuizAiMessage[]) {
  const copy = [...messages]
  while (copy.length && copy[copy.length - 1].role === 'assistant') copy.pop()
  return copy
}

function targetKeyOf(target: QuizAiAskTarget | null) {
  return target ? String(target.question.id) : null
}

function currentSlot(): TargetSlot | undefined {
  let best: TargetSlot | undefined
  for (const slot of slots.values()) if (!best || slot.order > best.order) best = slot
  return best
}

function isSeen(s: QuizAiState, key: string) {
  return s.sheet === 'open' && s.view === 'chat' && s.displayKey === key && typeof document !== 'undefined' && !document.hidden
}

/** Displayed conversation is busy or has an answer the learner has not looked at. */
function displayPinned(s: QuizAiState) {
  return s.displayKey != null && (s.runs[s.displayKey] != null || s.unread[s.displayKey] != null)
}

// ─── conversations ──────────────────────────────────────────────────────────

async function refreshQuestionThreads(qid: number | null = state.target?.bankQuestionId ?? null) {
  if (qid == null) {
    setState({ questionThreads: [] })
    return []
  }
  try {
    const { items } = await listQuizAiThreads({ questionId: qid, limit: 20 })
    if ((state.target?.bankQuestionId ?? null) === qid) setState({ questionThreads: items })
    return items
  } catch {
    return []
  }
}

async function openThread(threadId: string) {
  setState((s) => ({ displayKey: threadId, view: 'chat', unread: s.sheet === 'open' ? without(s.unread, threadId) : s.unread }))
  if (state.runs[threadId]) return // already live in this tab
  setState({ loadingThread: !state.threads[threadId] })
  try {
    const thread = await getQuizAiThread(threadId)
    setState((s) => ({ threads: { ...s.threads, [threadId]: thread } }))
    const last = thread.messages[thread.messages.length - 1]
    if (last?.role === 'assistant' && last.status === 'streaming' && last.live && !state.runs[threadId]) {
      startRun(threadId, last.id, Date.now())
      void follow(threadId, last.id)
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '读取对话失败')
  } finally {
    setState({ loadingThread: false })
  }
}

/** Show this question's latest conversation (or a blank new one). */
async function loadForTarget() {
  const target = state.target
  const key = targetKeyOf(target)
  setState({
    contextKey: key,
    displayKey: null,
    includeQuestion: true,
    extraPalaces: [],
    extraQuestions: [],
    customNote: '',
    view: 'chat',
  })
  const items = await refreshQuestionThreads(target?.bankQuestionId ?? null)
  // Still on the same question and the learner did not start something else meanwhile.
  if (state.contextKey === key && state.displayKey == null && items[0]) await openThread(items[0].id)
}

// ─── replies ────────────────────────────────────────────────────────────────

function startRun(key: string, messageId: number | null, startedAt: number, stage: RunStage = 'connecting') {
  setState((s) => ({
    runs: {
      ...s.runs,
      [key]: { messageId, text: '', thinking: '', stage, startedAt, firstTokenAt: null, stopping: false, reconnecting: false },
    },
    errors: without(s.errors, key),
  }))
}

function handlersFor(ref: { key: string }, controller: AbortController, onMeta?: QuizAiStreamHandlers['onMeta']): QuizAiStreamHandlers {
  return {
    signal: controller.signal,
    onMeta: (meta) => {
      onMeta?.(meta)
      patchRun(ref.key, { messageId: meta.assistant_message_id, text: '', thinking: '' })
      if (state.runs[ref.key]?.stopping) void stopQuizAiReply(meta.assistant_message_id).catch(() => undefined)
    },
    onDelta: (text) => {
      const run = state.runs[ref.key]
      if (run) patchRun(ref.key, { text: run.text + text, stage: 'writing', firstTokenAt: run.firstTokenAt ?? Date.now(), reconnecting: false })
    },
    onThinking: (text) => {
      const run = state.runs[ref.key]
      if (run) patchRun(ref.key, { thinking: run.thinking + text, stage: 'thinking', reconnecting: false })
    },
    onStage: (stage) => patchRun(ref.key, { stage, reconnecting: false }),
  }
}

/** Apply a finished reply: write the message in, clear the run, tell the learner. */
function settle(ref: { key: string }, result: Exclude<QuizAiAskResult, { kind: 'disconnected' }>, fallbackId: number) {
  const key = ref.key
  const run = state.runs[key]
  controllers.delete(key)
  if (result.kind === 'aborted') {
    setState((s) => ({ runs: without(s.runs, key) }))
    return
  }
  const message: QuizAiMessage = result.message ?? {
    id: run?.messageId ?? fallbackId, thread_id: key, role: 'assistant', content: run?.text ?? '',
    attachments: [], status: result.kind === 'error' ? 'error' : 'done', model: '',
    error: result.kind === 'error' ? result.detail : '', created_at: new Date().toISOString(),
  }
  patchThread(key, (thread) => ({ ...thread, messages: upsertMessage(thread.messages, message) }))
  const thinkingText = run?.thinking?.trim() || ''
  const usage = result.kind === 'done' ? result.usage : undefined
  const metaPatch: ReplyMeta | null = (thinkingText || usage?.effort || usage?.reasoning_tokens)
    ? {
      ...(thinkingText ? { thinking: thinkingText } : {}),
      ...(usage?.effort ? { effort: usage.effort } : {}),
      ...(usage?.reasoning_tokens ? { reasoningTokens: usage.reasoning_tokens } : {}),
    }
    : null
  setState((s) => {
    const seen = isSeen(s, key)
    return {
      runs: without(s.runs, key),
      replyMeta: metaPatch ? { ...s.replyMeta, [message.id]: metaPatch } : s.replyMeta,
      errors: result.kind === 'error' ? { ...s.errors, [key]: result.detail } : without(s.errors, key),
      unread: seen || message.status === 'stopped' ? s.unread : { ...s.unread, [key]: true },
      // Finished while the sheet was closed: bring back the small bar so it is one swipe away.
      sheet: s.sheet === 'closed' && message.status !== 'stopped' ? 'peek' : s.sheet,
    }
  })
  if (message.status !== 'stopped' && state.displayKey !== key) {
    const thread = state.threads[key]
    toast(result.kind === 'error' ? '有一条 AI 回答失败了' : '另一道题的 AI 回答好了', {
      description: thread?.question_stem || thread?.title || undefined,
      action: { label: '查看', onClick: () => { void openThread(key); openSheet({ follow: false }) } },
    })
  }
  void refreshQuestionThreads()
}

/** Keep listening until the server says the reply is finished; reattach after drops. */
async function follow(key: string, messageId: number, first?: Promise<QuizAiAskResult>, refIn?: { key: string }) {
  const ref = refIn ?? { key }
  let attempt = 0
  let pending = first
  for (;;) {
    let result: QuizAiAskResult
    try {
      if (!pending) {
        const controller = new AbortController()
        controllers.set(ref.key, controller)
        // Replay starts from scratch, so drop what we had before listening again.
        patchRun(ref.key, { text: '', thinking: '' })
        pending = attachQuizAiReply(messageId, handlersFor(ref, controller))
      }
      result = await pending
    } catch (error) {
      if (error instanceof QuizAiHttpError && error.status === 404) {
        // Finished while we were away: the saved conversation has the outcome.
        controllers.delete(ref.key)
        setState((s) => ({ runs: without(s.runs, ref.key) }))
        await openThread(ref.key).catch(() => undefined)
        return
      }
      result = { kind: 'disconnected', detail: error instanceof Error ? error.message : '连接中断' }
    }
    pending = undefined
    if (result.kind !== 'disconnected') {
      settle(ref, result, messageId)
      return
    }
    if (attempt >= RECONNECT_DELAYS.length) {
      controllers.delete(ref.key)
      setState((s) => ({
        runs: without(s.runs, ref.key),
        errors: { ...s.errors, [ref.key]: `和服务器的连接断了（${result.detail}）。回答仍可能在后台生成，稍后重新打开这段对话查看。` },
      }))
      return
    }
    patchRun(ref.key, { reconnecting: true })
    await new Promise((resolve) => window.setTimeout(resolve, RECONNECT_DELAYS[attempt++]))
    if (!state.runs[ref.key]) return
  }
}

async function run(body: Parameters<typeof streamQuizAiAsk>[0], key: string, optimistic: QuizAiMessage | null) {
  const ref = { key }
  const controller = new AbortController()
  controllers.set(key, controller)
  startRun(key, null, Date.now(), 'connecting')
  if (optimistic) {
    setState((s) => {
      const current = s.threads[key]
      const thread: QuizAiThreadDetail = current
        ? { ...current, messages: [...current.messages, optimistic] }
        : {
          id: '', question_id: body.question_id ?? null, palace_id: body.palace_id ?? null,
          palace_title: body.palace_title ?? '', title: body.message ?? '', question_stem: body.question_stem ?? '',
          message_count: 1, last_reply_preview: '', created_at: null, updated_at: null, messages: [optimistic],
        }
      return { threads: { ...s.threads, [key]: thread } }
    })
  } else if (body.retry) {
    patchThread(key, (thread) => ({ ...thread, messages: dropTrailingAssistant(thread.messages) }))
  }
  const onMeta: QuizAiStreamHandlers['onMeta'] = (meta) => {
    const realKey = meta.thread.id
    setState((s) => {
      const current = s.threads[ref.key]
      const messages = (current?.messages ?? []).map((m) => (optimistic && m.id === optimistic.id && meta.user_message ? meta.user_message : m))
      const threads = rekey(s.threads, ref.key, realKey)
      return {
        threads: { ...threads, [realKey]: { ...meta.thread, messages } },
        runs: rekey(s.runs, ref.key, realKey),
        errors: rekey(s.errors, ref.key, realKey),
        displayKey: s.displayKey === ref.key ? realKey : s.displayKey,
      }
    })
    const c = controllers.get(ref.key)
    if (c) {
      controllers.delete(ref.key)
      controllers.set(realKey, c)
    }
    ref.key = realKey
  }
  let first: Promise<QuizAiAskResult>
  try {
    first = streamQuizAiAsk(body, handlersFor(ref, controller, onMeta))
    const result = await first
    if (result.kind !== 'disconnected' || state.runs[ref.key]?.messageId == null) {
      if (result.kind === 'disconnected') {
        settle(ref, { kind: 'error', detail: `连接中断：${result.detail}`, message: null }, tempId--)
      } else {
        settle(ref, result, tempId--)
      }
      return true
    }
    await follow(ref.key, state.runs[ref.key]!.messageId!, undefined, ref)
    return true
  } catch (error) {
    // Nothing started on the server: take the optimistic question back off the list.
    controllers.delete(ref.key)
    const detail = error instanceof Error ? error.message : 'AI 回答失败'
    setState((s) => {
      const current = s.threads[ref.key]
      let threads = s.threads
      if (optimistic && current) {
        const messages = current.messages.filter((m) => m.id !== optimistic.id)
        threads = messages.length || current.id ? { ...s.threads, [ref.key]: { ...current, messages } } : without(s.threads, ref.key)
      }
      return { runs: without(s.runs, ref.key), errors: { ...s.errors, [ref.key]: detail }, threads }
    })
    return false
  }
}

// ─── public actions ─────────────────────────────────────────────────────────

function foreignOf(s: QuizAiState) {
  const thread = s.displayKey ? s.threads[s.displayKey] : null
  return thread != null && thread.id !== '' && thread.question_id !== (s.target?.bankQuestionId ?? null)
}

export async function sendQuizAi(text: string): Promise<boolean> {
  const content = text.trim()
  const target = state.target
  const existingKey = state.displayKey
  if (!content || (existingKey && state.runs[existingKey])) return false
  const key = existingKey ?? `draft:${tempId--}`
  const foreign = foreignOf(state)
  const useContext = !foreign && target != null
  const attachments: QuizAiAttachmentPayload[] = []
  setState((s) => ({ displayKey: key, contextKey: s.contextKey ?? targetKeyOf(target) }))
  startRun(key, null, Date.now(), 'preparing')
  try {
    // Loaded on first send so the 「AI 问」 button stays light on every quiz page.
    const context = await import('./quizAiAskContext')
    if (useContext && state.includeQuestion) attachments.push(context.buildQuestionAttachment(target))
    if (useContext && includeMindmapPref.read() && target.palaceId != null) {
      attachments.push(await context.loadMindMapAttachment(target.palaceId))
    }
  } catch (error) {
    setState((s) => ({ runs: without(s.runs, key) }))
    toast.error(error instanceof Error ? error.message : '读取导图失败')
    return false
  }
  const thread = state.threads[key]
  const optimistic: QuizAiMessage = {
    id: tempId--, thread_id: thread?.id ?? '', role: 'user', content,
    attachments: attachments.map((item) => ({ kind: item.kind, label: item.label, repeated: false, chars: item.text.length })),
    status: 'done', model: '', error: '', created_at: new Date().toISOString(),
  }
  const autoRecall = useContext && autoRecallPref.read()
  const extraPalaceIds = useContext ? state.extraPalaces.map((p) => p.id) : []
  const extraQuestionIds = useContext ? state.extraQuestions.map((q) => q.id) : []
  const customNote = useContext ? state.customNote.trim() : ''
  const hasExtraContext = autoRecall || extraPalaceIds.length > 0 || extraQuestionIds.length > 0 || customNote.length > 0
  return run({
    thread_id: thread?.id || null,
    message: content,
    question_id: target?.bankQuestionId ?? null,
    palace_id: target?.palaceId ?? null,
    palace_title: target?.palaceTitle ?? '',
    question_stem: target?.question.stem ?? '',
    attachments,
    ...(hasExtraContext
      ? {
        extra_context: {
          auto_recall: autoRecall,
          ...(extraPalaceIds.length ? { palace_ids: extraPalaceIds } : {}),
          ...(extraQuestionIds.length ? { question_ids: extraQuestionIds } : {}),
          ...(customNote ? { custom_note: customNote } : {}),
        },
      }
      : {}),
    ...quizAiChoiceBody(),
  }, key, optimistic)
}

/** 编辑自己发过的一条消息并重发：它和它之后的内容都撤掉，用新内容重新问（沿用原来的题目/导图背景）。 */
export async function editAndResendQuizAi(messageId: number, text: string): Promise<boolean> {
  const content = text.trim()
  const key = state.displayKey
  const thread = key ? state.threads[key] : null
  if (!content || !key || !thread?.id || state.runs[key]) return false
  const index = thread.messages.findIndex((m) => m.id === messageId && m.role === 'user')
  if (index < 0) return false
  const original = thread.messages[index]
  const optimistic: QuizAiMessage = { ...original, id: tempId--, content, status: 'done', error: '', created_at: new Date().toISOString() }
  patchThread(key, (current) => ({ ...current, messages: current.messages.slice(0, index) }))
  return run({
    thread_id: thread.id, message: content, edit_message_id: messageId, ...quizAiChoiceBody(),
  }, key, optimistic)
}

/** 撤回：这条消息和它之后的消息都删掉（服务器上也删）。 */
export async function withdrawQuizAiMessageAt(messageId: number): Promise<boolean> {
  const key = state.displayKey
  const thread = key ? state.threads[key] : null
  if (!key || !thread?.id || state.runs[key]) return false
  try {
    const result = await withdrawQuizAiMessage(messageId)
    if (result.thread_deleted) {
      forgetThreads([thread.id])
    } else {
      patchThread(key, (current) => {
        const index = current.messages.findIndex((m) => m.id === messageId)
        return index < 0 ? current : { ...current, messages: current.messages.slice(0, index) }
      })
    }
    await refreshQuestionThreads()
    return true
  } catch (error) {
    toast.error(error instanceof Error ? `撤回失败：${error.message}` : '撤回失败')
    return false
  }
}

export function retryQuizAi() {
  const key = state.displayKey
  const thread = key ? state.threads[key] : null
  if (!key || !thread?.id || state.runs[key]) return
  void run({ thread_id: thread.id, retry: true, ...quizAiChoiceBody() }, key, null)
}

/** The only way a reply stops: the server saves what was generated so far. */
export async function stopQuizAi() {
  const key = state.displayKey
  const current = key ? state.runs[key] : null
  if (!key || !current) return
  patchRun(key, { stopping: true })
  if (current.messageId == null) return // stopped as soon as the server hands us its id
  try {
    const result = await stopQuizAiReply(current.messageId)
    if (!result.stopped && state.runs[key]) {
      // Already over on the server: the saved thread has the outcome.
      controllers.get(key)?.abort()
      controllers.delete(key)
      setState((s) => ({ runs: without(s.runs, key) }))
      await openThread(key)
    }
  } catch (error) {
    patchRun(key, { stopping: false })
    toast.error(error instanceof Error ? `停止失败：${error.message}` : '停止失败')
  }
}

export function newQuizAiThread() {
  setState((s) => ({
    displayKey: null,
    contextKey: targetKeyOf(s.target),
    includeQuestion: true,
    errors: without(s.errors, ''),
    view: 'chat',
  }))
}

export async function deleteQuizAiThread(threadId: string) {
  await deleteQuizAiThreads({ threadIds: [threadId] })
  forgetThreads([threadId])
  await refreshQuestionThreads()
}

export function forgetThreads(ids: string[] | 'all') {
  const drop = (key: string) => ids === 'all' || ids.includes(key)
  for (const [key, controller] of controllers) if (drop(key)) { controller.abort(); controllers.delete(key) }
  setState((s) => {
    const keep = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([key]) => !drop(key)))
    return {
      threads: keep(s.threads), runs: keep(s.runs), errors: keep(s.errors), unread: keep(s.unread),
      displayKey: s.displayKey && drop(s.displayKey) ? null : s.displayKey,
    }
  })
}

export async function appendQuizAiToAnalysis(message: QuizAiMessage) {
  const target = state.target
  if (!target?.bankQuestionId) return
  try {
    const result = await appendQuizAiAnswerToAnalysis(target.bankQuestionId, aiBlocksToPlainText(message.content))
    setState((s) => ({ appendedIds: { ...s.appendedIds, [message.id]: true } }))
    currentSlot()?.onQuestionUpdated?.({ ...target.question, analysis: result.analysis })
    toast.success('已追加到本题解析，下次做到这题能看到')
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '追加失败')
  }
}

export function setQuizAiIncludeQuestion(next: boolean) {
  setState({ includeQuestion: next })
}

export function toggleQuizAiExtraPalace(item: ExtraPalaceRef) {
  setState((s) => {
    const exists = s.extraPalaces.some((p) => p.id === item.id)
    if (exists) return { extraPalaces: s.extraPalaces.filter((p) => p.id !== item.id) }
    if (s.extraPalaces.length >= 5) {
      toast.info('一次最多附加 5 座其他宫殿导图')
      return {}
    }
    return { extraPalaces: [...s.extraPalaces, item] }
  })
}

export function toggleQuizAiExtraQuestion(item: ExtraQuestionRef) {
  setState((s) => {
    const exists = s.extraQuestions.some((q) => q.id === item.id)
    if (exists) return { extraQuestions: s.extraQuestions.filter((q) => q.id !== item.id) }
    if (s.extraQuestions.length >= 6) {
      toast.info('一次最多附加 6 道参考题')
      return {}
    }
    return { extraQuestions: [...s.extraQuestions, item] }
  })
}

export function setQuizAiCustomNote(value: string) {
  setState({ customNote: value.slice(0, 8000) })
}

export function setQuizAiView(view: 'chat' | 'history') {
  setState({ view })
}

export { openThread as openQuizAiThread, loadForTarget as showCurrentQuestionAi, refreshQuestionThreads as refreshQuizAiQuestionThreads }

// ─── sheet ──────────────────────────────────────────────────────────────────

/**
 * Raise the sheet. On a new question it shows that question's conversations,
 * unless the one on screen is still answering or has an unread answer.
 */
export function openSheet({ follow = true }: { follow?: boolean } = {}) {
  const key = targetKeyOf(state.target)
  setState((s) => ({ sheet: 'open', unread: s.displayKey ? without(s.unread, s.displayKey) : s.unread }))
  if (follow && key && state.contextKey !== key && !displayPinned(state)) void loadForTarget()
}

export function peekSheet() {
  setState({ sheet: 'peek', view: 'chat' })
}

export function closeSheet() {
  setState({ sheet: 'closed', view: 'chat' })
}

export function setSheetHeight(height: number) {
  const value = Math.min(SHEET_MAX, Math.max(SHEET_MIN, height))
  setState({ height: value })
  try {
    window.localStorage.setItem(HEIGHT_KEY, String(Math.round(value * 1000) / 1000))
  } catch {
    // private mode: keep it for this session only
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    // Coming back to the app with the sheet open on a finished answer counts as reading it.
    if (!document.hidden && state.displayKey && isSeen(state, state.displayKey) && state.unread[state.displayKey]) {
      setState((s) => ({ unread: without(s.unread, s.displayKey!) }))
    }
  })
}

// ─── target slots (every 「AI 问」 button publishes the question it is next to) ──

export function registerQuizAiSlot(): number {
  const id = ++slotSeq
  slots.set(id, { target: null, order: id })
  setState((s) => ({ hostSlot: s.hostSlot ?? id }))
  return id
}

export function unregisterQuizAiSlot(id: number) {
  slots.delete(id)
  const next = slots.size ? Math.min(...slots.keys()) : null
  setState({ hostSlot: next, target: currentSlot()?.target ?? null })
}

export function publishQuizAiTarget(id: number, target: QuizAiAskTarget | null, onQuestionUpdated?: (question: PalaceQuizQuestion) => void) {
  const slot = slots.get(id)
  if (!slot) return
  slot.target = target
  slot.onQuestionUpdated = onQuestionUpdated
  slot.order = ++slotSeq
  const before = targetKeyOf(state.target)
  setState({ target })
  const after = targetKeyOf(target)
  // Moved to another question with the sheet up: follow along, unless the
  // conversation on screen is still answering or holds an unread answer.
  if (after && after !== before && state.sheet !== 'closed' && state.contextKey !== after && !displayPinned(state)) {
    void loadForTarget()
  }
}

// ─── React binding ──────────────────────────────────────────────────────────

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useQuizAiStore<T>(select: (s: QuizAiState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state))
}

export function getQuizAiState() {
  return state
}

/** Test helper: forget everything between tests. */
export function resetQuizAiStore() {
  for (const controller of controllers.values()) controller.abort()
  controllers.clear()
  slots.clear()
  state = initialState()
  listeners.forEach((listener) => listener())
}

export function isQuizAiForeign(s: QuizAiState) {
  return foreignOf(s)
}
