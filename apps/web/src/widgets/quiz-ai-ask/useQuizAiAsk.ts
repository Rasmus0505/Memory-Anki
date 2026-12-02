import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { definePersonalPref } from '@/shared/preferences/personalPrefs'
import {
  appendQuizAiAnswerToAnalysis,
  deleteQuizAiThreads,
  getQuizAiThread,
  listQuizAiThreads,
  streamQuizAiAsk,
  type QuizAiAttachmentPayload,
  type QuizAiMessage,
  type QuizAiThreadDetail,
  type QuizAiThreadSummary,
} from './quizAiAskApi'
import { buildQuestionAttachment, loadMindMapAttachment, type QuizAiAskTarget } from './quizAiAskContext'

const INCLUDE_MINDMAP_KEY = 'memory_anki.quiz_ai_ask.include_mindmap.v1'
const includeMindmapPref = definePersonalPref<boolean>({
  subKey: 'quiz_ai_include_mindmap',
  localKey: INCLUDE_MINDMAP_KEY,
  fallback: false,
  sanitize: (value) => value === true,
})

let tempId = -1

/**
 * One 「AI 问」 panel's state: the open conversation, the per-question history,
 * streaming, and the per-message actions.
 */
export function useQuizAiAsk({
  open,
  target,
  onQuestionUpdated,
}: {
  open: boolean
  target: QuizAiAskTarget | null
  onQuestionUpdated?: (question: PalaceQuizQuestion) => void
}) {
  const [thread, setThread] = useState<QuizAiThreadDetail | null>(null)
  const [questionThreads, setQuestionThreads] = useState<QuizAiThreadSummary[]>([])
  const [loadingThread, setLoadingThread] = useState(false)
  const [streaming, setStreaming] = useState<{ assistantKey: number; text: string } | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [lastError, setLastError] = useState('')
  const [includeQuestion, setIncludeQuestion] = useState(true)
  const includeMindmap = useSyncExternalStore(includeMindmapPref.subscribe, includeMindmapPref.read, () => false)
  const setIncludeMindmap = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    includeMindmapPref.write(typeof next === 'function' ? next(includeMindmapPref.read()) : next)
  }, [])
  const [appendedIds, setAppendedIds] = useState<Set<number>>(() => new Set())
  const abortRef = useRef<AbortController | null>(null)
  const targetRef = useRef(target)
  targetRef.current = target
  const questionId = target?.bankQuestionId ?? null
  const targetKey = target ? `${target.question.id}` : ''

  const refreshQuestionThreads = useCallback(async (qid: number | null) => {
    if (qid == null) {
      setQuestionThreads([])
      return []
    }
    try {
      const { items } = await listQuizAiThreads({ questionId: qid, limit: 20 })
      setQuestionThreads(items)
      return items
    } catch {
      return []
    }
  }, [])

  const openThread = useCallback(async (threadId: string) => {
    abortRef.current?.abort()
    setLoadingThread(true)
    setLastError('')
    try {
      setThread(await getQuizAiThread(threadId))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取对话失败')
    } finally {
      setLoadingThread(false)
    }
  }, [])

  const newThread = useCallback(() => {
    abortRef.current?.abort()
    setThread(null)
    setLastError('')
    setIncludeQuestion(true)
  }, [])

  // Each time the panel opens on a question: show that question's latest
  // conversation if it has one, so an answer asked yesterday is one tap away.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setThread(null)
    setLastError('')
    setIncludeQuestion(true)
    setAppendedIds(new Set())
    void refreshQuestionThreads(questionId).then((items) => {
      if (!cancelled && items[0]) void openThread(items[0].id)
    })
    return () => {
      cancelled = true
    }
  }, [open, targetKey, questionId, openThread, refreshQuestionThreads])

  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => {
    if (!open) abortRef.current?.abort()
  }, [open])

  /** The open thread belongs to another question (opened from 全部记录). */
  const foreignThread = thread != null && thread.question_id !== questionId

  const run = useCallback(async (body: Parameters<typeof streamQuizAiAsk>[0], optimistic: QuizAiMessage | null) => {
    const controller = new AbortController()
    abortRef.current?.abort()
    abortRef.current = controller
    const assistantKey = tempId--
    setLastError('')
    setStreaming({ assistantKey, text: '' })
    if (optimistic) {
      setThread((current) => (current
        ? { ...current, messages: [...current.messages, optimistic] }
        : {
          id: '', question_id: body.question_id ?? null, palace_id: body.palace_id ?? null,
          palace_title: body.palace_title ?? '', title: body.message ?? '', question_stem: body.question_stem ?? '',
          message_count: 1, last_reply_preview: '', created_at: null, updated_at: null, messages: [optimistic],
        }))
    } else if (body.retry) {
      setThread((current) => current && { ...current, messages: dropTrailingAssistant(current.messages) })
    }
    let partial = ''
    let threadId = body.thread_id ?? ''
    try {
      const result = await streamQuizAiAsk(body, {
        signal: controller.signal,
        onMeta: (meta) => {
          threadId = meta.thread.id
          setThread((current) => {
            const messages = (current?.messages ?? []).map((m) => (optimistic && m.id === optimistic.id && meta.user_message ? meta.user_message : m))
            return { ...meta.thread, messages }
          })
        },
        onDelta: (text) => {
          partial += text
          setStreaming({ assistantKey, text: partial })
        },
      })
      const finalMessage: QuizAiMessage | null = result.kind === 'aborted'
        ? null
        : result.message
      if (result.kind === 'error') setLastError(result.detail)
      setThread((current) => {
        if (!current) return current
        const message: QuizAiMessage = finalMessage ?? {
          id: assistantKey, thread_id: threadId, role: 'assistant', content: partial,
          attachments: [], status: result.kind === 'aborted' ? 'stopped' : 'error',
          model: '', error: result.kind === 'error' ? result.detail : '', created_at: new Date().toISOString(),
        }
        return { ...current, messages: [...current.messages, message] }
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'AI 回答失败'
      setLastError(detail)
      // Nothing reached the server: take the optimistic question back off the list.
      if (optimistic) {
        setThread((current) => {
          if (!current) return current
          const messages = current.messages.filter((m) => m.id !== optimistic.id)
          return messages.length || current.id ? { ...current, messages } : null
        })
      }
      throw error
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setStreaming(null)
      void refreshQuestionThreads(targetRef.current?.bankQuestionId ?? null)
    }
  }, [refreshQuestionThreads])

  const send = useCallback(async (text: string) => {
    const content = text.trim()
    const current = targetRef.current
    if (!content || streaming || preparing) return false
    const attachments: QuizAiAttachmentPayload[] = []
    const useContext = !foreignThread && current != null
    setPreparing(true)
    try {
      if (useContext && includeQuestion) attachments.push(buildQuestionAttachment(current))
      if (useContext && includeMindmap && current.palaceId != null) {
        attachments.push(await loadMindMapAttachment(current.palaceId))
      }
    } catch (error) {
      setPreparing(false)
      toast.error(error instanceof Error ? error.message : '读取导图失败')
      return false
    }
    setPreparing(false)
    const optimistic: QuizAiMessage = {
      id: tempId--, thread_id: thread?.id ?? '', role: 'user', content,
      attachments: attachments.map((item) => ({ kind: item.kind, label: item.label, repeated: false, chars: item.text.length })),
      status: 'done', model: '', error: '', created_at: new Date().toISOString(),
    }
    try {
      await run({
        thread_id: thread?.id || null,
        message: content,
        question_id: current?.bankQuestionId ?? null,
        palace_id: current?.palaceId ?? null,
        palace_title: current?.palaceTitle ?? '',
        question_stem: current?.question.stem ?? '',
        attachments,
      }, optimistic)
      return true
    } catch {
      return false
    }
  }, [foreignThread, includeMindmap, includeQuestion, preparing, run, streaming, thread?.id])

  const retry = useCallback(() => {
    if (!thread?.id || streaming) return
    void run({ thread_id: thread.id, retry: true }, null).catch(() => undefined)
  }, [run, streaming, thread?.id])

  const stop = useCallback(() => abortRef.current?.abort(), [])

  const deleteThread = useCallback(async (threadId: string) => {
    await deleteQuizAiThreads({ threadIds: [threadId] })
    if (thread?.id === threadId) setThread(null)
    await refreshQuestionThreads(targetRef.current?.bankQuestionId ?? null)
  }, [refreshQuestionThreads, thread?.id])

  const appendToAnalysis = useCallback(async (message: QuizAiMessage) => {
    const current = targetRef.current
    if (!current?.bankQuestionId) return
    try {
      const result = await appendQuizAiAnswerToAnalysis(current.bankQuestionId, message.content)
      setAppendedIds((ids) => new Set(ids).add(message.id))
      onQuestionUpdated?.({ ...current.question, analysis: result.analysis })
      toast.success('已追加到本题解析，下次做到这题能看到')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '追加失败')
    }
  }, [onQuestionUpdated])

  return {
    thread,
    questionThreads,
    loadingThread,
    streaming,
    preparing,
    busy: streaming != null || preparing,
    lastError,
    includeQuestion,
    setIncludeQuestion,
    includeMindmap,
    setIncludeMindmap,
    foreignThread,
    appendedIds,
    canAppend: !foreignThread && questionId != null,
    send,
    retry,
    stop,
    newThread,
    openThread,
    deleteThread,
    appendToAnalysis,
    refreshQuestionThreads: () => refreshQuestionThreads(questionId),
  }
}

function dropTrailingAssistant(messages: QuizAiMessage[]) {
  const copy = [...messages]
  while (copy.length && copy[copy.length - 1].role === 'assistant') copy.pop()
  return copy
}

export type QuizAiAskModel = ReturnType<typeof useQuizAiAsk>
