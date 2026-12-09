import { useCallback, useSyncExternalStore } from 'react'
import {
  appendQuizAiToAnalysis,
  autoRecallPref,
  deleteQuizAiThread,
  editAndResendQuizAi,
  includeMindmapPref,
  isQuizAiForeign,
  newQuizAiThread,
  openQuizAiThread,
  refreshQuizAiQuestionThreads,
  retryQuizAi,
  sendQuizAi,
  setQuizAiCustomNote,
  setQuizAiIncludeQuestion,
  showCurrentQuestionAi,
  stopQuizAi,
  toggleQuizAiExtraPalace,
  toggleQuizAiExtraQuestion,
  useQuizAiStore,
  withdrawQuizAiMessageAt,
} from './quizAiAskStore'

/**
 * The 「AI 问」 sheet's view of the shared store: the conversation on screen,
 * its in-flight reply (if any) and the per-message actions.
 */
export function useQuizAiAsk() {
  const s = useQuizAiStore((state) => state)
  const key = s.displayKey
  const thread = key ? s.threads[key] ?? null : null
  const run = key ? s.runs[key] ?? null : null
  const includeMindmap = useSyncExternalStore(includeMindmapPref.subscribe, includeMindmapPref.read, () => false)
  const setIncludeMindmap = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    includeMindmapPref.write(typeof next === 'function' ? next(includeMindmapPref.read()) : next)
  }, [])
  const autoRecall = useSyncExternalStore(autoRecallPref.subscribe, autoRecallPref.read, () => true)
  const setAutoRecall = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    autoRecallPref.write(typeof next === 'function' ? next(autoRecallPref.read()) : next)
  }, [])
  const setIncludeQuestion = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    setQuizAiIncludeQuestion(typeof next === 'function' ? next(s.includeQuestion) : next)
  }, [s.includeQuestion])
  const foreignThread = isQuizAiForeign(s)
  const otherRuns = Object.keys(s.runs).filter((k) => k !== key).length
  return {
    target: s.target,
    thread,
    run,
    replyMeta: s.replyMeta,
    questionThreads: s.questionThreads,
    loadingThread: s.loadingThread,
    busy: run != null,
    lastError: key ? s.errors[key] ?? '' : '',
    unread: key ? s.unread[key] != null : false,
    otherRuns,
    includeQuestion: s.includeQuestion,
    setIncludeQuestion,
    includeMindmap,
    setIncludeMindmap,
    autoRecall,
    setAutoRecall,
    extraPalaces: s.extraPalaces,
    extraQuestions: s.extraQuestions,
    customNote: s.customNote,
    toggleExtraPalace: toggleQuizAiExtraPalace,
    toggleExtraQuestion: toggleQuizAiExtraQuestion,
    setCustomNote: setQuizAiCustomNote,
    foreignThread,
    appendedIds: s.appendedIds,
    canAppend: !foreignThread && s.target?.bankQuestionId != null,
    send: sendQuizAi,
    retry: retryQuizAi,
    editAndResend: editAndResendQuizAi,
    withdraw: withdrawQuizAiMessageAt,
    stop: stopQuizAi,
    newThread: newQuizAiThread,
    openThread: openQuizAiThread,
    backToCurrentQuestion: showCurrentQuestionAi,
    deleteThread: deleteQuizAiThread,
    appendToAnalysis: appendQuizAiToAnalysis,
    refreshQuestionThreads: () => refreshQuizAiQuestionThreads(),
  }
}

export type QuizAiAskModel = ReturnType<typeof useQuizAiAsk>
